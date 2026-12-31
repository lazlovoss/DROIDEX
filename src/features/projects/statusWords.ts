import type { ProjectTaskView, ProjectWorkerView } from '@droidex/protocol';
import type { GlyphStatus } from '../../components/ActivityStatusGlyph';
import { translate, translateTemplate } from '../../i18n/language';
import { PROVIDER_LABELS } from '../providers/providerIdentity';
import { shownTaskState } from './taskGroups';

/** What the user is waited on for, as the Needs you items ask it. */
export type Waited = 'approval' | 'question' | 'decision';

/** Where a task or a worker stands, in one sentence the panel and the chat both say. */
export interface StatusWords {
  text: string;
  /** Warning only while it waits on the user. */
  tone: 'muted' | 'warning';
  /** An agent is at work, so the words shimmer. */
  live: boolean;
  /** The sidebar's mark for the same state. */
  glyph: GlyphStatus;
}

const WAITED: Record<Waited, string> = {
  approval: 'Waiting for your approval',
  question: 'Asked you a question',
  decision: 'Waiting for your decision',
};
const WAITED_GLYPH: Record<Waited, GlyphStatus> = {
  approval: 'approval',
  question: 'input',
  decision: 'input',
};

const QUEUED = 'Queued for a free slot';

const quiet = (text: string, glyph: GlyphStatus): StatusWords => ({
  text,
  tone: 'muted',
  live: false,
  glyph,
});
const waiting = (text: string, glyph: GlyphStatus = 'input'): StatusWords => ({
  text,
  tone: 'warning',
  live: false,
  glyph,
});
const working = (text: string): StatusWords => ({
  text,
  tone: 'muted',
  live: true,
  glyph: 'working',
});

/** A task whose answer from the user is on its way, as its card in the lead's chat says too. */
export const SENDING = working('Sending…');
/** A failure the user has answered, which stays open until the lead settles it. */
export const SENT = quiet('Sent to the lead', 'interrupted');

/** What goes on around a task now, which its state alone does not tell. */
interface TaskActivity {
  /** Its worker with a turn in flight. */
  runner: ProjectWorkerView | undefined;
  /** What that worker does now, in the sidebar's words ("Running npm test"). */
  activity?: string;
  /** The lead has a turn in flight. */
  leadRunning: boolean;
  pullRequestOpen?: boolean;
}

/**
 * A task's sentence: what waits on the user first, then what its workers do,
 * then what a task whose workers finished waits for.
 */
export function taskStatus(
  task: ProjectTaskView,
  waited: Waited | undefined,
  { runner, activity, leadRunning, pullRequestOpen }: TaskActivity,
): StatusWords {
  if (waited) return waiting(translate(WAITED[waited]), WAITED_GLYPH[waited]);
  const state = shownTaskState(task);
  switch (state) {
    case 'done':
      return quiet(task.resolvedSummary ?? translate('Done'), 'settled');
    case 'working': {
      const worker = runner ?? task.workers.findLast(({ state }) => state === 'working');
      if (runner) {
        const current = activity ?? translate('Working');
        return working(
          worker
            ? translateTemplate('{0} on {1}', [current, PROVIDER_LABELS[worker.harness]])
            : current,
        );
      }
      return quiet(
        worker
          ? translateTemplate('Idle on {0}', [PROVIDER_LABELS[worker.harness]])
          : translate('Idle'),
        'interrupted',
      );
    }
    case 'queued':
      return quiet(translate(QUEUED), 'queued');
    case 'checking':
      if (leadRunning) return working(translate('The lead is checking the result'));
      return quiet(
        translate(pullRequestOpen ? 'Waiting on its pull request' : 'Waiting for the lead'),
        'interrupted',
      );
    case 'planned':
      return quiet(translate('Not started yet'), 'ready');
    case 'waiting on you':
      return waiting(translate('Waiting for you'));
    case 'paused':
      return quiet(stuckReport(task) ?? translate('Paused'), 'interrupted');
  }
}

// The worker view names the harness beside it, so a working worker's words need not.
export function workerStatus(worker: ProjectWorkerView, running: boolean): StatusWords {
  switch (worker.state) {
    case 'working':
      return running ? working(translate('Working')) : quiet(translate('Idle'), 'interrupted');
    case 'waiting on you':
      return waiting(translate('Waiting for you'));
    case 'queued':
      return quiet(translate(QUEUED), 'queued');
    case 'paused':
      return quiet(translate('Paused'), 'interrupted');
    case 'done':
      return quiet(translate('Done'), 'settled');
    case 'stopped':
      return quiet(translate('Stopped'), 'interrupted');
  }
}

/** What held a paused task, when its latest report says it was blocked. */
function stuckReport(task: ProjectTaskView): string | undefined {
  const latest = task.workers.reduce<ProjectWorkerView | undefined>(
    (found, worker) =>
      worker.lastReport && (worker.reportedAt ?? 0) >= (found?.reportedAt ?? 0) ? worker : found,
    undefined,
  );
  // The worker's own words, as it wrote them.
  const words = latest?.lastReport ?? '';
  return /^(?:Blocked|Needs input)\b/.test(words) ? words : undefined;
}
