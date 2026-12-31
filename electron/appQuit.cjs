// Quitting stops every agent, keeps Bot's reminders from the user and drops
// document edits that could not be saved, so it asks first about each, and the
// app exits only after the sidecar has written its history and released its
// locks. Leaving that to the orphaned sidecar loses both when the OS ends it.
const { isZh, pick } = require('./i18n.cjs');
const IDLE_RECHECK_MS = 30_000;

function installAppQuit({
  app,
  dialog,
  platform,
  sidecar,
  getMainWindow,
  openMainWindow,
  keepsSidecarWithoutWindows,
  isRestartConfirmed,
  hideWindows,
  saveDocuments,
  closeSimulators,
  closeServices,
  logError,
}) {
  let quitting = null;
  let isReadyToExit = false;
  let idleRecheck = null;

  app.on('before-quit', (event) => {
    clearTimeout(idleRecheck);
    // The window can hold edits that a sidecar no longer running never saved.
    if (!isSidecarRunning() && (isReadyToExit || !getMainWindow())) {
      closeServices();
      void sidecar.stop();
      return;
    }
    event.preventDefault();
    quitting ??= quitAfterSidecarStops().finally(() => {
      quitting = null;
    });
  });

  // macOS keeps the app open without windows, so agents still working keep
  // their sidecar until they finish or the user quits.
  app.on('window-all-closed', () => {
    // electron-updater closes the windows itself before it quits the app.
    if (isRestartConfirmed()) return;
    if (platform !== 'darwin') {
      app.quit();
      return;
    }
    clearTimeout(idleRecheck);
    void goOnWithoutWindows();
  });

  // Any sidecar process, even one starting or still stopping, may hold history and locks.
  function isSidecarRunning() {
    return sidecar.snapshot().processAlive || sidecar.isStopping();
  }

  async function quitAfterSidecarStops() {
    // A restart confirmed while this question was open still has to quit.
    if (!isRestartConfirmed() && !(await confirmQuit()) && !isRestartConfirmed()) {
      await openMainWindow();
      return;
    }
    hideWindows();
    // The sidecar keeps the Library, so what was typed since the question goes to it first.
    await saveDocuments();
    // A Dock click in the meantime opens a window that starts a new sidecar.
    do {
      await sidecar.stop();
      // One that is still starting can only be shut down once it has.
      await closeSimulators();
    } while (sidecar.snapshot().lifecycle !== 'stopped');
    isReadyToExit = true;
    app.quit();
  }

  // Nothing tells the user of a reminder without a window either.
  async function goOnWithoutWindows() {
    const { reminders } = await workLeft();
    const isAsked = reminders && !getMainWindow();
    if (isAsked && !(await confirmClosing({ working: 0, reminders }, 'Close'))) {
      await openMainWindow();
      return;
    }
    await stopSidecarWhenIdle(isAsked);
  }

  function needsSidecar() {
    return keepsSidecarWithoutWindows() || Boolean(getMainWindow());
  }

  async function stopSidecarWhenIdle(hasAsked) {
    if (needsSidecar()) return;
    // A quit need not wait for a report wake: the report survives it. Idling out does.
    const { working, wakesDue, reminders } = await workLeft();
    if (needsSidecar()) return;
    if (working !== 0 || wakesDue !== 0) {
      clearTimeout(idleRecheck);
      idleRecheck = setTimeout(() => void stopSidecarWhenIdle(hasAsked), IDLE_RECHECK_MS);
      idleRecheck.unref?.();
      return;
    }
    // Set after the last window closed, by a turn that was still going.
    if (reminders && !hasAsked) {
      await goOnWithoutWindows();
      return;
    }
    await sidecar.stop();
  }

  // `working` is null when the sidecar cannot answer yet, which counts as possibly working.
  async function workLeft() {
    try {
      return await sidecar.workLeft();
    } catch (error) {
      logError('Could not ask the sidecar what it still has to do', error);
      return { working: null };
    }
  }

  async function confirmQuit() {
    const left = isSidecarRunning() ? await workLeft() : { working: 0 };
    const isIdle = left.working === 0 && !left.reminders;
    return (isIdle || (await confirmClosing(left, 'Quit'))) && confirmUnsaved('Quit');
  }

  // Reminders need no question here: the app is back before they could be missed.
  async function confirmRestart() {
    const { working } = await workLeft();
    const isIdle = working === 0;
    return (isIdle || (await confirmClosing({ working }, 'Restart'))) && confirmUnsaved('Restart');
  }

  // Saves while the window still shows: a hidden one saves too slowly to wait for.
  async function confirmUnsaved(close) {
    const titles = await saveDocuments();
    if (titles.length === 0) return true;
    const closeZh = close === 'Restart' ? '重启' : close === 'Close' ? '关闭' : '退出';
    const [names, changes] =
      titles.length === 1
        ? [`“${titles[0]}” has`, 'it']
        : [`${titles.length} documents have`, 'them'];
    return ask({
      message: isZh()
        ? titles.length === 1
          ? `“${titles[0]}”有未保存的更改`
          : `${titles.length} 份文档有未保存的更改`
        : `${names} unsaved changes`,
      detail: [
        isZh()
          ? `${app.getName()} 无法保存这些更改。如果现在${closeZh}，这些更改将会丢失。`
          : `${app.getName()} could not save ${changes}. If you ${close.toLowerCase()} now, those changes are lost.`,
        titles.length > 1 && titles.join('\n'),
      ],
      button: isZh() ? `仍然${closeZh}` : `${close} Anyway`,
    });
  }

  async function confirmClosing({ working, reminders }, close) {
    const closeZh = close === 'Restart' ? '重启' : close === 'Close' ? '关闭' : '退出';
    const agents =
      working !== 0 &&
      (close === 'Restart'
        ? pick(
            'Restarting stops them mid-task. Their progress so far is saved, and you can continue them afterwards.',
            '重启会中断当前任务。已有进度会保留，重启后可以继续。',
          )
        : pick(
            `Quitting stops them mid-task. Their progress so far is saved, and you can continue them when you open ${app.getName()} again.`,
            `退出会中断当前任务。已有进度会保留，重新打开 ${app.getName()} 后可以继续。`,
          ));
    return ask({
      message: working === 0 ? remindersMessage(reminders) : workingMessage(working),
      detail: [agents, reminders && remindersDetail(reminders, app.getName())],
      button: isZh() ? closeZh : close,
    });
  }

  async function ask({ message, detail, button }) {
    const options = {
      type: 'warning',
      message,
      detail: detail.filter(Boolean).join('\n\n'),
      buttons: [pick('Cancel', '取消'), button],
      defaultId: 0,
      cancelId: 0,
    };
    const window = getMainWindow();
    const { response } = window
      ? await dialog.showMessageBox(window, options)
      : await dialog.showMessageBox(options);
    return response === 1;
  }

  return { confirmRestart };
}

function workingMessage(working) {
  if (working === null) return pick('Agents may still be working', '可能有智能体仍在运行');
  if (working === 1) return pick('An agent is still working', '仍有 1 个智能体正在运行');
  return pick(`${working} agents are still working`, `仍有 ${working} 个智能体正在运行`);
}

function remindersMessage({ from, count }) {
  return isZh()
    ? `${from} 还有 ${count} 条提醒待触发`
    : `${from} still has ${count === 1 ? 'a reminder' : `${count} reminders`} for you`;
}

function remindersDetail({ from, next }, appName) {
  const at = new Date(next);
  const locale = isZh() ? 'zh-CN' : undefined;
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const isToday = at.toDateString() === new Date().toDateString();
  if (isZh()) {
    const day = isToday
      ? '今天'
      : at.toLocaleDateString('zh-CN', { weekday: 'long', day: 'numeric', month: 'long' });
    return `${from} 的下一条提醒将在${day} ${time} 触发。如果届时 ${appName} 已关闭，将在下次打开 ${appName} 时再提醒。`;
  }
  const day = isToday
    ? 'today'
    : `on ${at.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}`;
  return `${from}’s next reminder is ${day} at ${time}. If ${appName} is closed then, it waits until you open ${appName} again.`;
}

module.exports = { installAppQuit };
