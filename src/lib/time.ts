import { isChinese } from '../i18n/language';

// Compact, social-style relative timestamp ("now", "23m", "1h", "3d", "2w").
// Used in the sidebar to show how long ago a session last had model activity.
export function formatRelativeTime(ts: number, now: number = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffMs = now - ts;
  const sec = Math.floor(diffMs / 1000);
  const zh = isChinese();
  if (sec < 60) return zh ? '刚刚' : 'now';
  const min = Math.floor(sec / 60);
  if (min < 60) return zh ? `${String(min)} 分钟` : `${String(min)}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return zh ? `${String(hr)} 小时` : `${String(hr)}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return zh ? `${String(day)} 天` : `${String(day)}d`;
  const wk = Math.floor(day / 7);
  if (wk < 5) return zh ? `${String(wk)} 周` : `${String(wk)}w`;
  const mo = Math.floor(day / 30);
  if (mo < 12) return zh ? `${String(mo)} 个月` : `${String(mo)}mo`;
  const yr = Math.max(1, Math.floor(day / 365));
  return zh ? `${String(yr)} 年` : `${String(yr)}y`;
}

export function isJustNowRelative(relative: string): boolean {
  return relative === 'now' || relative === '刚刚';
}
