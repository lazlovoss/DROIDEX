import { useSyncExternalStore } from 'react';
import { getLocalStorage } from '../lib/localStorage';
import messages from './zh-CN.json';

export type Language = 'system' | 'en' | 'zh-CN';
const key = 'droidex.ui.language';
const catalog: Readonly<Record<string, string>> = messages;
const listeners = new Set<() => void>();

export function resolveLanguage(value: Language, system: string) {
  if (value !== 'system') return value;
  return /^zh(?:-|$)/i.test(system) ? 'zh-CN' : 'en';
}

function readLanguage(): Language {
  let value;
  try {
    value = getLocalStorage()?.getItem(key);
  } catch {
    return 'system';
  }
  return value === 'en' || value === 'zh-CN' ? value : 'system';
}

function systemLanguage() {
  return typeof navigator === 'undefined' ? 'en' : navigator.language;
}

let preference = readLanguage();
const snapshot = () => preference + ':' + resolveLanguage(preference, systemLanguage());
function notify() {
  document.documentElement.lang = resolveLanguage(preference, navigator.language);
  for (const listener of listeners) listener();
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  notify();
  window.addEventListener('languagechange', notify);
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) {
      preference = readLanguage();
      notify();
    }
  });
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLanguage() {
  useSyncExternalStore(subscribe, snapshot, snapshot);
  return preference;
}

export function setLanguage(value: Language) {
  preference = value;
  try {
    getLocalStorage()?.setItem(key, value);
  } catch {
    // The current window can still switch when storage is unavailable.
  }
  notify();
}

export function isChinese() {
  return resolveLanguage(preference, systemLanguage()) === 'zh-CN';
}

export function translate(text: string) {
  return isChinese() && Object.prototype.hasOwnProperty.call(catalog, text) ? catalog[text] : text;
}
