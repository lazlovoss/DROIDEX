import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { wrapDroidInvocation } from './Environment.js';
import { reasoningValue } from './modelCatalog.js';
import type { ModelInfo, ReasoningEffort } from '@droidex/protocol';
import { childEnv } from './childEnv.js';

const execFileAsync = promisify(execFile);
const HELP_TIMEOUT_MS = 15_000;
const CUSTOM_MODEL_PROBE_TIMEOUT_MS = 1500;
const CUSTOM_MODEL_PROBE_MAX_BYTES = 2 * 1024 * 1024;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

type Section = 'available' | 'custom' | 'details' | null;

interface CustomModelSettings {
  model?: string;
  baseModelId?: string;
  baseUrl?: string;
  apiKey?: string;
  supportedReasoningEfforts?: ReasoningEffort[];
  defaultReasoningEffort?: ReasoningEffort;
  reasoningEffort?: ReasoningEffort;
}

interface ReasoningMetadata {
  supportedReasoningEfforts: ReasoningEffort[];
  defaultReasoningEffort?: ReasoningEffort;
}

interface PendingProbe {
  remoteId: string;
  defaultEffort?: ReasoningEffort;
}

interface CustomModelProbeGroup {
  apiKey?: string;
  targets: Map<string, PendingProbe>;
}

export async function readDroidCliModelCatalog(
  droidPath: string,
  signal?: AbortSignal,
): Promise<ModelInfo[]> {
  // Route a Windows .cmd/.bat shim through cmd.exe; execFile can't run it directly.
  const { execPath, execArgs } = wrapDroidInvocation(droidPath, ['exec', '--help']);
  const { stdout } = await execFileAsync(execPath, execArgs, {
    maxBuffer: 1024 * 1024,
    timeout: HELP_TIMEOUT_MS,
    signal,
    env: childEnv(),
  });
  return enrichCustomModelReasoning(parseDroidExecHelp(stdout), signal);
}

function parseDroidExecHelp(help: string): ModelInfo[] {
  const models = new Map<string, ModelInfo>();
  const idsByDisplayName = new Map<string, string[]>();
  let section: Section = null;

  for (const line of help.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === 'Available Models:') {
      section = 'available';
      continue;
    }
    if (trimmed === 'Custom Models:') {
      section = 'custom';
      continue;
    }
    if (trimmed === 'Model details:') {
      section = 'details';
      continue;
    }
    if (trimmed === 'Authentication:') break;
    if (!trimmed) continue;

    if (section === 'available' || section === 'custom') {
      const parsed = parseModelLine(line, section === 'custom');
      if (!parsed) continue;
      models.set(parsed.id, parsed);
      const names = idsByDisplayName.get(parsed.displayName) ?? [];
      names.push(parsed.id);
      idsByDisplayName.set(parsed.displayName, names);
      continue;
    }

    if (section === 'details') {
      const detail = parseDetailLine(trimmed);
      if (!detail) continue;
      const ids = idsByDisplayName.get(detail.displayName) ?? [];
      for (const id of ids) {
        const model = models.get(id);
        if (!model) continue;
        models.set(id, {
          ...model,
          supportedReasoningEfforts: detail.supportedReasoningEfforts,
          defaultReasoningEffort: detail.defaultReasoningEffort,
        });
      }
    }
  }

  return [...models.values()];
}

function parseModelLine(line: string, isCustom: boolean): ModelInfo | null {
  const match = /^\s{2,}(\S+)\s{2,}(.+?)\s*$/.exec(line);
  if (!match) return null;
  const id = match[1];
  const isDefault = /\s+\(default\)$/.test(match[2]);
  const displayName = stripDefaultSuffix(match[2]);
  return {
    id,
    displayName,
    provider: providerFor(id, displayName, isCustom),
    isCustom,
    isDefault,
  };
}

function parseDetailLine(
  line: string,
): Pick<ModelInfo, 'displayName' | 'supportedReasoningEfforts' | 'defaultReasoningEffort'> | null {
  const match =
    /^-\s+(.+?):\s+supports reasoning:\s+(\w+);\s+supported:\s+\[([^\]]*)\];\s+default:\s+(\S+)/.exec(
      line,
    );
  if (!match) return null;
  const displayName = match[1].trim();
  // A model without reasoning still lists "[none]; default: none", which is no
  // level to choose or show.
  if (match[2] === 'No') return { displayName, supportedReasoningEfforts: [] };
  return {
    displayName,
    supportedReasoningEfforts: match[3]
      .split(',')
      .map((value) => reasoningValue(value.trim()))
      .filter((value): value is ReasoningEffort => Boolean(value)),
    defaultReasoningEffort: reasoningValue(match[4]),
  };
}

function stripDefaultSuffix(value: string): string {
  return value.replace(/\s+\(default\)$/, '').trim();
}

function providerFor(id: string, displayName: string, isCustom: boolean): string {
  const hay = `${id} ${displayName}`.toLowerCase();
  if (isCustom) return 'custom';
  if (
    hay.includes('claude') ||
    hay.includes('opus') ||
    hay.includes('sonnet') ||
    hay.includes('haiku')
  )
    return 'anthropic';
  if (hay.includes('gpt') || hay.includes('codex')) return 'openai';
  if (hay.includes('gemini')) return 'google';
  if (hay.includes('grok')) return 'xai';
  return 'factory';
}

async function enrichCustomModelReasoning(
  models: ModelInfo[],
  signal?: AbortSignal,
): Promise<ModelInfo[]> {
  const baseById = new Map(
    models.filter((model) => !model.isCustom).map((model) => [model.id, model]),
  );
  const settings = readCustomModelSettings();
  const probes = new Map<string, CustomModelProbeGroup>();
  const baseFallbacks = new Map<string, ModelInfo>();
  const enriched = models.map((model) =>
    planCustomModelReasoning(model, settings.get(model.id), baseById, probes, baseFallbacks),
  );
  if (probes.size === 0) return enriched.map((model) => baseFallbacks.get(model.id) ?? model);

  const probed = new Map<string, ReasoningMetadata>();
  await Promise.all(
    [...probes.entries()].map(async ([url, group]) => {
      const rows = await fetchModelRows(url, group.apiKey, signal);
      if (!rows) return;
      for (const [modelId, target] of group.targets) {
        const row = rows.get(target.remoteId) ?? rows.get(modelId);
        if (!row) continue;
        const supported = reasoningLevelsFromRemote(row);
        if (supported.length === 0) continue;
        const defaultReasoningEffort = pickDefaultEffort(
          target.defaultEffort,
          remoteDefaultEffort(row),
          supported,
        );
        probed.set(modelId, {
          supportedReasoningEfforts: supported,
          ...(defaultReasoningEffort ? { defaultReasoningEffort } : {}),
        });
      }
    }),
  );
  return enriched.map((model) => {
    const reasoning = probed.get(model.id);
    if (reasoning) return { ...model, ...reasoning };
    return baseFallbacks.get(model.id) ?? model;
  });
}

function planCustomModelReasoning(
  model: ModelInfo,
  entry: CustomModelSettings | undefined,
  baseById: Map<string, ModelInfo>,
  probes: Map<string, CustomModelProbeGroup>,
  baseFallbacks: Map<string, ModelInfo>,
): ModelInfo {
  if (!model.isCustom || model.supportedReasoningEfforts?.length || !entry) return model;
  if (entry.supportedReasoningEfforts !== undefined) {
    return withReasoning(model, entry.supportedReasoningEfforts, entry) ?? model;
  }
  const baseResolved = baseReasoningFor(model, entry, baseById);
  const probeUrl = localModelsUrl(entry.baseUrl);
  if (!probeUrl || !entry.model) return baseResolved ?? model;
  if (baseResolved) baseFallbacks.set(model.id, baseResolved);
  const group = probeGroupFor(probes, probeUrl, entry.apiKey);
  const defaultEffort = entry.defaultReasoningEffort ?? entry.reasoningEffort;
  group.targets.set(model.id, {
    remoteId: entry.model,
    ...(defaultEffort ? { defaultEffort } : {}),
  });
  return model;
}

function baseReasoningFor(
  model: ModelInfo,
  entry: CustomModelSettings,
  baseById: Map<string, ModelInfo>,
): ModelInfo | undefined {
  const base = baseById.get(entry.baseModelId ?? entry.model ?? '');
  return base
    ? withReasoning(model, base.supportedReasoningEfforts, entry, base.defaultReasoningEffort)
    : undefined;
}

function probeGroupFor(
  probes: Map<string, CustomModelProbeGroup>,
  url: string,
  apiKey: string | undefined,
): CustomModelProbeGroup {
  let group = probes.get(url);
  if (!group) {
    group = { targets: new Map() };
    probes.set(url, group);
  }
  if (!group.apiKey && apiKey) group.apiKey = apiKey;
  return group;
}

function withReasoning(
  model: ModelInfo,
  supported: readonly ReasoningEffort[] | undefined,
  entry: CustomModelSettings,
  fallbackDefault?: ReasoningEffort,
): ModelInfo | undefined {
  if (!supported?.length) return undefined;
  const defaultReasoningEffort = pickDefaultEffort(
    entry.defaultReasoningEffort ?? entry.reasoningEffort,
    fallbackDefault,
    supported,
  );
  return {
    ...model,
    supportedReasoningEfforts: [...supported],
    ...(defaultReasoningEffort ? { defaultReasoningEffort } : {}),
  };
}

function pickDefaultEffort(
  preferred: ReasoningEffort | undefined,
  fallback: ReasoningEffort | undefined,
  supported: readonly ReasoningEffort[],
): ReasoningEffort | undefined {
  if (preferred && supported.includes(preferred)) return preferred;
  if (fallback && supported.includes(fallback)) return fallback;
  return undefined;
}

function normalizeEfforts(values: readonly unknown[]): ReasoningEffort[] {
  const efforts: ReasoningEffort[] = [];
  for (const value of values) {
    const effort = reasoningValue(typeof value === 'string' ? value.trim() : value);
    if (effort && !efforts.includes(effort)) efforts.push(effort);
  }
  return efforts;
}

function localModelsUrl(baseUrl: string | undefined): string | undefined {
  if (!baseUrl) return undefined;
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) return undefined;
    url.search = '';
    url.hash = '';
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/models`;
    return url.href;
  } catch {
    return undefined;
  }
}

async function fetchModelRows(
  url: string,
  apiKey: string | undefined,
  signal?: AbortSignal,
): Promise<Map<string, Record<string, unknown>> | undefined> {
  const timeout = AbortSignal.timeout(CUSTOM_MODEL_PROBE_TIMEOUT_MS);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    const response = await fetch(url, { headers, signal: requestSignal });
    if (!response.ok) return undefined;
    return modelRowsFromBody(await response.text());
  } catch {
    return undefined;
  }
}

function modelRowsFromBody(text: string): Map<string, Record<string, unknown>> | undefined {
  if (Buffer.byteLength(text) > CUSTOM_MODEL_PROBE_MAX_BYTES) return undefined;
  const body: unknown = JSON.parse(text);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const data = (body as Record<string, unknown>).data;
  if (!Array.isArray(data)) return undefined;
  const rows = new Map<string, Record<string, unknown>>();
  for (const item of data) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id : remoteModelId(record);
    if (id) rows.set(id, record);
  }
  return rows;
}

function remoteModelId(record: Record<string, unknown>): string | undefined {
  return typeof record.model === 'string' ? record.model : undefined;
}

function reasoningLevelsFromRemote(row: Record<string, unknown>): ReasoningEffort[] {
  let recorded: unknown[] = [];
  if (Array.isArray(row.supported_reasoning_levels)) {
    recorded = row.supported_reasoning_levels;
  } else if (Array.isArray(row.reasoning_levels)) {
    recorded = row.reasoning_levels;
  }
  const levels = recorded.map((item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? (item as Record<string, unknown>).effort
      : item,
  );
  return normalizeEfforts(levels);
}

function remoteDefaultEffort(row: Record<string, unknown>): ReasoningEffort | undefined {
  return reasoningValue(row.default_reasoning_effort ?? row.defaultReasoningEffort);
}

function readCustomModelSettings(): Map<string, CustomModelSettings> {
  const map = new Map<string, CustomModelSettings>();
  try {
    const path = join(homedir(), '.factory', 'settings.json');
    if (!existsSync(path)) return map;
    const settings = JSON.parse(readFileSync(path, 'utf8')) as { customModels?: unknown[] };
    if (!Array.isArray(settings.customModels)) return map;
    for (const item of settings.customModels) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      if (typeof record.id !== 'string' || !record.id) continue;
      map.set(record.id, customModelSettingsFrom(record));
    }
  } catch {
    return map;
  }
  return map;
}

function customModelSettingsFrom(record: Record<string, unknown>): CustomModelSettings {
  const settings: CustomModelSettings = {};
  if (typeof record.model === 'string') settings.model = record.model;
  if (typeof record.baseModelId === 'string') settings.baseModelId = record.baseModelId;
  if (typeof record.baseUrl === 'string') settings.baseUrl = record.baseUrl;
  if (typeof record.apiKey === 'string' && record.apiKey) settings.apiKey = record.apiKey;
  if (Array.isArray(record.supportedReasoningEfforts)) {
    settings.supportedReasoningEfforts = normalizeEfforts(record.supportedReasoningEfforts);
  }
  const defaultReasoningEffort = reasoningValue(record.defaultReasoningEffort);
  if (defaultReasoningEffort) settings.defaultReasoningEffort = defaultReasoningEffort;
  const reasoningEffort = reasoningValue(record.reasoningEffort);
  if (reasoningEffort) settings.reasoningEffort = reasoningEffort;
  return settings;
}
