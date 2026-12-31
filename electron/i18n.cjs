// Lightweight Electron main-process UI language state. Defaults to English so
// headless tests remain deterministic; updated by the renderer over IPC.
let currentLanguage = 'en';
const listeners = new Set();

function normalizeUiLanguage(value) {
  return value === 'zh-CN' ? 'zh-CN' : 'en';
}

function getUiLanguage() {
  return currentLanguage;
}

function isZh() {
  return currentLanguage === 'zh-CN';
}

function setUiLanguage(value) {
  const next = normalizeUiLanguage(value);
  if (next === currentLanguage) return currentLanguage;
  currentLanguage = next;
  for (const listener of listeners) listener(currentLanguage);
  return currentLanguage;
}

function onUiLanguageChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function pick(en, zh) {
  return isZh() ? zh : en;
}

module.exports = {
  getUiLanguage,
  isZh,
  setUiLanguage,
  onUiLanguageChange,
  pick,
};
