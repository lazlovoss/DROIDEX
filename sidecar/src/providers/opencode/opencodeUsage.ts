import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openCodeDataRoots } from '../../usage/OpenCodeIngest.js';
import { dateMs, numberValue, objectValue, stringValue } from '../../values.js';
import type { ReportedMeter, UsageReading } from '../session.js';
import { windowUsage } from '../usageLimit.js';

const USAGE_URL = 'https://opencode.ai/inference/go/v1/usage';

// The Go allowance is split over three windows of the same monthly allowance.
const GO_WINDOWS = [
  ['rolling', 'five_hour'],
  ['weekly', 'weekly'],
  ['monthly', 'monthly'],
] as const;

interface Credential {
  token: string;
  orgID?: string;
}

function credentialOf(value: unknown): Credential | undefined {
  const entry = objectValue(value);
  if (!entry) return undefined;
  let token: string | undefined;
  if (entry.type === 'oauth') token = stringValue(entry.access);
  else if (entry.type === 'key' || entry.type === 'api') token = stringValue(entry.key);
  if (!token) return undefined;
  const orgID = stringValue(objectValue(entry.metadata)?.orgID);
  return { token, ...(orgID ? { orgID } : {}) };
}

// OpenCode 2 keeps credentials in its database; older versions kept them in auth.json.
// The active entry is the account its own usage view reads.
function databaseCredential(root: string): Credential | undefined {
  const path = join(root, 'opencode.db');
  if (!existsSync(path)) return undefined;
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    database.exec('PRAGMA busy_timeout = 100; PRAGMA query_only = ON');
    const row = database
      .prepare(
        "SELECT value FROM credential WHERE integration_id = 'opencode' ORDER BY active DESC, time_updated DESC LIMIT 1",
      )
      .get() as { value?: unknown } | undefined;
    return typeof row?.value === 'string' ? credentialOf(JSON.parse(row.value)) : undefined;
  } finally {
    database.close();
  }
}

function fileCredential(root: string): Credential | undefined {
  const path = join(root, 'auth.json');
  if (!existsSync(path)) return undefined;
  const auth = objectValue(JSON.parse(readFileSync(path, 'utf8')));
  return credentialOf(auth?.opencode);
}

function openCodeCredential(): Credential | undefined {
  const roots = openCodeDataRoots();
  for (const root of roots) {
    try {
      const credential = databaseCredential(root);
      if (credential) return credential;
    } catch {
      // An unreadable database leaves the older file and environment as sources.
    }
  }
  for (const root of roots) {
    try {
      const credential = fileCredential(root);
      if (credential) return credential;
    } catch {
      // A malformed file is no credential.
    }
  }
  const key = process.env.OPENCODE_API_KEY?.trim();
  return key ? { token: key } : undefined;
}

/** The OpenCode Go allowance from the key the OpenCode CLI already uses. */
export async function readOpenCodeUsage(signal: AbortSignal): Promise<UsageReading> {
  const credential = openCodeCredential();
  if (!credential) return { meters: [], unavailable: 'no_plan_limits' };
  const response = await fetch(USAGE_URL, {
    headers: {
      Authorization: `Bearer ${credential.token}`,
      Accept: 'application/json',
      ...(credential.orgID ? { 'x-opencode-org-id': credential.orgID } : {}),
    },
    signal,
  });
  // A key without a Go subscription has no allowance to report.
  if (response.status === 403) return { meters: [], unavailable: 'no_plan_limits' };
  if (!response.ok) throw new Error(`OpenCode answered HTTP ${String(response.status)}.`);
  const usage = objectValue(objectValue(await response.json())?.usage);
  const meters = GO_WINDOWS.flatMap(([key, window]): ReportedMeter[] => {
    const entry = objectValue(usage?.[key]);
    const percent = numberValue(entry?.percent);
    if (!entry || percent === undefined) return [];
    const usedPercent = entry.status === 'rate-limited' ? Math.max(100, percent) : percent;
    return [
      {
        id: `go_${key}`,
        window,
        ...windowUsage(usedPercent, dateMs(stringValue(entry.resetsAt)) || undefined),
      },
    ];
  });
  if (meters.length === 0) throw new Error('OpenCode did not report its usage.');
  return { meters };
}
