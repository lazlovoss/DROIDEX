import { formatRelativeTime } from '../../lib/time';
import { WINDOW_NAMES } from '../../lib/usageLimit';
import { isChinese, translate, translateTemplate } from '../../i18n/language';
import type { UsageExtra, UsageMeter } from '@droidex/protocol';
import type { UsagePace } from './usagePace';

const MINUTE_MS = 60_000;

// "5-hour", "Weekly · Opus".
export function meterLabel(meter: Pick<UsageMeter, 'window' | 'durationMs' | 'model'>): string {
  const name = windowName(meter);
  return meter.model ? `${name} · ${meter.model}` : name;
}

// The meter as a limit in a sentence: "5-hour", "weekly Opus".
export function limitName(meter: UsageMeter): string {
  const name = windowName(meter);
  return [isChinese() ? name : name.toLowerCase(), meter.model].filter(Boolean).join(' ');
}

// A window outside the named ones goes by its length.
function windowName({ window, durationMs }: Pick<UsageMeter, 'window' | 'durationMs'>): string {
  if (window) return translate(WINDOW_NAMES[window]);
  if (durationMs === undefined) return translate('Usage');
  const hours = Math.round(durationMs / (60 * MINUTE_MS));
  return hours < 48
    ? translateTemplate('{0}-hour', [String(hours)])
    : translateTemplate('{0}-day', [String(Math.round(hours / 24))]);
}

// "1h 40m", "3d 4h", "40m", never under a minute.
export function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (isChinese()) {
    if (days > 0) return hours ? `${String(days)} 天 ${String(hours)} 小时` : `${String(days)} 天`;
    if (hours > 0)
      return rest ? `${String(hours)} 小时 ${String(rest)} 分钟` : `${String(hours)} 小时`;
    return `${String(rest)} 分钟`;
  }
  if (days > 0) return hours ? `${String(days)}d ${String(hours)}h` : `${String(days)}d`;
  if (hours > 0) return rest ? `${String(hours)}h ${String(rest)}m` : `${String(hours)}h`;
  return `${String(rest)}m`;
}

export function paceLabel(pace: UsagePace): string {
  if (pace.kind === 'reached') return translate('Limit reached');
  if (pace.kind === 'lasts') return translate('Lasts until reset');
  return translateTemplate('Runs out in {0}', [formatDuration(pace.inMs)]);
}

function usedLabel(usedPercent: number): string {
  return translateTemplate('{0}% used', [String(Math.round(usedPercent))]);
}

export function extraLabel(extra: UsageExtra): string | undefined {
  if (extra.kind === 'limit_resets') {
    if (extra.available === 0) return undefined;
    return translateTemplate(
      extra.available === 1 ? '{0} limit reset left' : '{0} limit resets left',
      [String(extra.available)],
    );
  }
  if (extra.kind === 'extra_usage')
    return extra.usedPercent === undefined
      ? translate('Extra usage on')
      : translateTemplate('Extra usage on · {0} this month', [usedLabel(extra.usedPercent)]);
  return translateTemplate('{0} of extra usage left', [`$${(extra.cents / 100).toFixed(2)}`]);
}

// "Updated just now", "Updated 2m ago".
export function updatedLabel(updatedAt: number, now: number): string {
  const ago = formatRelativeTime(updatedAt, now);
  return ago === 'now' || ago === '刚刚'
    ? translate('Updated just now')
    : translateTemplate('Updated {0} ago', [ago]);
}
