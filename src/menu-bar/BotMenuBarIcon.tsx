import { useEffect, useRef } from 'react';
import type { BotMood } from '@droidex/protocol';
import { BotGlyph } from '../components/bots/BotGlyph';
import { useBotStatus } from '../components/bots/botStatus';
import { MOOD_LABEL } from '../components/bots/moodLabels';
import { isChinese, translate, translateTemplate } from '../i18n/language';
import type { MenuBarApi } from '../lib/desktopContract';
import { botIcon } from './botIcon';

/** Keeps the bot's item in the menu bar as the bot is now: its face, its name and how it is doing. */
export function BotMenuBarIcon({ panel }: { panel: Pick<MenuBarApi['panel'], 'setBot'> }) {
  const { loaded, name, look, mood, unread } = useBotStatus();
  const drawing = useRef<HTMLSpanElement>(null);
  const marked = unread > 0 || mood === 'needs_you';
  const status = statusText(mood, unread);
  useEffect(() => {
    const glyph = drawing.current?.querySelector('svg');
    if (!loaded || !glyph) return;
    let isLatest = true;
    botIcon(glyph, marked)
      .then((icon) => (isLatest ? panel.setBot({ name, status, icon }) : undefined))
      .catch((error: unknown) => {
        console.error('[menu-bar] The bot’s icon was not drawn', error);
      });
    return () => {
      isLatest = false;
    };
  }, [panel, loaded, name, look, status, marked]);
  return (
    <span ref={drawing} aria-hidden="true" className="invisible absolute">
      <BotGlyph look={look} />
    </span>
  );
}

/** Such as "Working, 2 new messages". */
function statusText(mood: BotMood, unread: number): string {
  const raw = MOOD_LABEL[mood];
  const doing = isChinese() ? translate(raw) : raw.charAt(0).toUpperCase() + raw.slice(1);
  if (unread === 0) return doing;
  return isChinese()
    ? `${doing}，${String(unread)} 条新消息`
    : translateTemplate(unread === 1 ? '{0}, 1 new message' : '{0}, {1} new messages', [
        doing,
        String(unread),
      ]);
}
