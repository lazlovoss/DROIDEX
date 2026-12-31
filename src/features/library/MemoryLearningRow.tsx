import type { LibrarySnapshot, MemoryLearningRun, MemoryLearningState } from '@droidex/protocol';
import { SettingRow } from '../../components/settingsKit';
import { Switch } from '../../components/Switch';
import { toast } from '../../lib/toast';
import { isChinese, translate, translateTemplate } from '../../i18n/language';
import { configureMemoryLearning } from './libraryClient';
import { formatRelativeTime } from './libraryFormat';

const WHAT_IT_DOES =
  'Once your agents are quiet, the model below reads what you typed by hand and keeps the lasting rules and repository facts you stated. You can undo every change, and it asks before touching anything you wrote.';

const NEEDS: Record<NonNullable<MemoryLearningState['needs']>, string> = {
  model: 'Pick a Claude Code or Codex model below to turn this on.',
  harness: 'Only Claude Code and Codex can do this without leaving a chat behind. Pick one below.',
};

function whatChanged(run: MemoryLearningRun): string {
  if (run.error) return translateTemplate('could not learn: {0}', [run.error]);
  const changes = [
    [run.added, 'added'],
    [run.corrected, 'corrected'],
    [run.suggested, 'waiting for your yes'],
  ] as const;
  const made = changes.filter(([count]) => count > 0);
  const sep = isChinese() ? '、' : ', ';
  return (
    made.map(([count, what]) => `${String(count)} ${translate(what)}`).join(sep) ||
    translate('nothing to learn')
  );
}

function progress({ lastRun, today, runsPerDay }: MemoryLearningState): string {
  const used = translateTemplate('Today: {0} of {1} runs, {2} tokens.', [
    String(today.runs),
    String(runsPerDay),
    today.tokens.toLocaleString(),
  ]);
  if (!lastRun) return `${translate('Not run yet.')} ${used}`;
  const rel = formatRelativeTime(lastRun.at);
  const last = translateTemplate('Last run {0}, {1} tokens', [
    isChinese() ? rel : rel.toLowerCase(),
    lastRun.tokens.toLocaleString(),
  ]);
  return `${last}: ${whatChanged(lastRun)}. ${used}`;
}

/** Memory upkeep's switch for learning from finished chats, and what the last pass did. */
export function MemoryLearningRow({
  learning,
  onSnapshot,
}: {
  learning: MemoryLearningState;
  onSnapshot: (snapshot: LibrarySnapshot) => void;
}) {
  const { enabled, needs } = learning;
  return (
    <SettingRow
      label="Learn from finished chats"
      description={
        <>
          <p>{translate(WHAT_IT_DOES)}</p>
          {(needs !== undefined || enabled) && (
            <p className="mt-1 tabular-nums">
              {needs ? translate(NEEDS[needs]) : progress(learning)}
            </p>
          )}
        </>
      }
    >
      <Switch
        label="Learn from finished chats"
        checked={enabled}
        disabled={needs !== undefined && !enabled}
        onChange={(next) => {
          configureMemoryLearning(next)
            .then(onSnapshot)
            .catch((cause: unknown) => {
              toast.error(cause instanceof Error ? cause.message : 'Could not save the setting.');
            });
        }}
      />
    </SettingRow>
  );
}
