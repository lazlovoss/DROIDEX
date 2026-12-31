// The two native menus under the menu bar items.
const { isZh, pick } = require('./i18n.cjs');
const MAX_TITLE_CHARS = 44;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** The chats the menu lists, checked. */
function menuBarChats(payload) {
  if (!Array.isArray(payload)) throw new Error('Menu bar chats must be an array.');
  return payload.map((chat) => {
    if (
      typeof chat?.appSessionId !== 'string' ||
      !chat.appSessionId ||
      typeof chat.title !== 'string' ||
      (chat.project !== null && typeof chat.project !== 'string') ||
      !Number.isFinite(chat.updatedAt)
    ) {
      throw new Error('A menu bar chat is invalid.');
    }
    const { appSessionId, title, project, updatedAt } = chat;
    return { appSessionId, title, project, updatedAt };
  });
}

function shortAge(updatedAt, now) {
  const age = now - updatedAt;
  if (age < MINUTE_MS) return pick('now', '刚刚');
  if (age < HOUR_MS) {
    const m = Math.floor(age / MINUTE_MS);
    return isZh() ? `${m} 分钟` : `${m}m`;
  }
  if (age < DAY_MS) {
    const h = Math.floor(age / HOUR_MS);
    return isZh() ? `${h} 小时` : `${h}h`;
  }
  const d = Math.floor(age / DAY_MS);
  return isZh() ? `${d} 天` : `${d}d`;
}

// A lone & marks the next letter as a shortcut and does not show.
function menuLabel(text) {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  const label =
    chars.length > MAX_TITLE_CHARS
      ? `${chars
          .slice(0, MAX_TITLE_CHARS - 1)
          .join('')
          .trimEnd()}…`
      : chars.join('');
  return label.replaceAll('&', '&&');
}

function chatItems(chats, now, openChat) {
  if (chats.length === 0)
    return [{ label: pick('No recent chats', '暂无最近对话'), enabled: false }];
  return [...Map.groupBy(chats, (chat) => chat.project)].flatMap(([project, grouped]) => [
    {
      type: 'header',
      label: project === null ? pick('Chats', '对话') : menuLabel(project),
      enabled: false,
    },
    ...grouped.map((chat) => ({
      label: menuLabel(chat.title) || pick('Untitled chat', '未命名对话'),
      badge: { type: 'none', content: shortAge(chat.updatedAt, now) },
      click: () => openChat(chat.appSessionId),
    })),
  ]);
}

function appMenuTemplate({ chats, now, newChat, openChat, openApp, quit }) {
  return [
    { label: pick('New Chat', '新建对话'), click: newChat },
    { type: 'separator' },
    ...chatItems(chats, now, openChat),
    { type: 'separator' },
    { label: pick('Open DROIDEX', '打开 DROIDEX'), click: openApp },
    { label: pick('Quit DROIDEX', '退出 DROIDEX'), click: quit },
  ];
}

function botMenuTemplate({ botSize, openInApp, setBotSize, remove }) {
  const sizeItem = (label, size) => ({
    label,
    type: 'radio',
    checked: botSize === size,
    click: () => setBotSize(size),
  });
  return [
    { label: pick('Open in DROIDEX', '在 DROIDEX 中打开'), click: openInApp },
    { type: 'separator' },
    {
      label: pick('Appearance', '外观'),
      submenu: [
        sizeItem(pick('Compact', '紧凑'), 'compact'),
        sizeItem(pick('Expanded', '展开'), 'expanded'),
      ],
    },
    { type: 'separator' },
    { label: pick('Remove from Menu Bar', '从菜单栏移除'), click: remove },
  ];
}

module.exports = { appMenuTemplate, botMenuTemplate, menuBarChats };
