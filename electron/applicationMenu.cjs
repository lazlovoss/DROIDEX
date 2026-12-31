const { pick } = require('./i18n.cjs');

const HELP_URL = 'https://github.com/droidex-anas/DROIDEX#readme';
const LATEST_RELEASE_URL = 'https://github.com/droidex-anas/DROIDEX/releases/latest';
const PRIVACY_SECURITY_PANE = '/System/Library/PreferencePanes/Security.prefPane';

function createApplicationMenuTemplate(options) {
  const isMac = options.platform === 'darwin';
  // Cmd/Ctrl+W closes the renderer's active tab, so the window takes the
  // browser's close-window chord instead.
  const closeWindowItem = { role: 'close', accelerator: 'CmdOrCtrl+Shift+W' };
  const reloadItem = () => ({
    label: pick(`Reload ${options.appName}`, `重新加载 ${options.appName}`),
    accelerator: 'CmdOrCtrl+R',
    click: () => options.reload(false),
  });
  const forceReloadItem = () => ({
    label: pick(`Force Reload ${options.appName}`, `强制重新加载 ${options.appName}`),
    accelerator: 'CmdOrCtrl+Alt+R',
    click: () => options.reload(true),
  });
  const viewItems = [
    reloadItem(),
    forceReloadItem(),
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ];
  if (!options.isPackaged) {
    viewItems.push({ type: 'separator' }, { role: 'toggleDevTools' });
  }

  return [
    ...(isMac
      ? [
          {
            label: options.appName,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              {
                label: pick('Check for Updates…', '检查更新…'),
                click: () => options.checkForUpdates(),
              },
              {
                label: pick('Privacy & Security Settings…', '隐私与安全性设置…'),
                click: () => options.openPath(PRIVACY_SECURITY_PANE),
              },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: pick('File', '文件'),
      submenu: [isMac ? closeWindowItem : { role: 'quit' }],
    },
    {
      label: pick('Edit', '编辑'),
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac ? [{ role: 'pasteAndMatchStyle' }] : []),
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    { label: pick('View', '视图'), submenu: viewItems },
    {
      label: pick('Window', '窗口'),
      submenu: isMac
        ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
        : [{ role: 'minimize' }, closeWindowItem],
    },
    {
      role: 'help',
      label: pick('Help', '帮助'),
      submenu: [
        {
          label: pick(`${options.appName} Help`, `${options.appName} 帮助`),
          click: () => options.openExternal(HELP_URL),
        },
        {
          label: pick('View Latest Release', '查看最新版本'),
          click: () => options.openExternal(LATEST_RELEASE_URL),
        },
      ],
    },
  ];
}

function installApplicationMenu(options) {
  const template = createApplicationMenuTemplate({
    appName: options.appName,
    platform: options.platform || process.platform,
    isPackaged: options.app.isPackaged,
    reload: options.reload,
    checkForUpdates: () =>
      void options.appUpdater.checkFromMenu().catch((error) => options.logError(error.message)),
    openPath: (target) =>
      void options.shell
        .openPath(target)
        .then((error) => {
          if (error) options.logError(`Could not open ${target}: ${error}`);
        })
        .catch((error) => options.logError(error.message)),
    openExternal: (url) =>
      void options.shell.openExternal(url).catch((error) => options.logError(error.message)),
  });
  options.Menu.setApplicationMenu(options.Menu.buildFromTemplate(template));
}

module.exports = { installApplicationMenu };
