import { useSyncExternalStore } from 'react';
import { getLocalStorage } from '../lib/localStorage';

export type Language = 'system' | 'en' | 'zh-CN';
export type ResolvedLanguage = 'en' | 'zh-CN';

const key = 'droidex.ui.language';
const listeners = new Set<() => void>();

let catalog: Readonly<Record<string, string>> = {};
let templateCatalog: Readonly<Record<string, string>> = {};
let catalogLoaded = false;
let catalogLoading: Promise<void> | null = null;
let lastSyncedDesktopLanguage: ResolvedLanguage | null = null;

export function resolveLanguage(value: Language, system: string): ResolvedLanguage {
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

function currentResolved(): ResolvedLanguage {
  return resolveLanguage(preference, systemLanguage());
}

const snapshot = () => `${preference}:${currentResolved()}:${catalogLoaded ? '1' : '0'}`;

function syncDesktopLanguage(resolved: ResolvedLanguage) {
  if (typeof window === 'undefined' || lastSyncedDesktopLanguage === resolved) return;
  const setUiLanguage = window.droidex?.setUiLanguage;
  if (!setUiLanguage) return;
  lastSyncedDesktopLanguage = resolved;
  void setUiLanguage(resolved).catch(() => {
    lastSyncedDesktopLanguage = null;
  });
}

function notify() {
  const resolved = currentResolved();
  if (typeof document !== 'undefined') {
    document.documentElement.lang = resolved;
  }
  syncDesktopLanguage(resolved);
  for (const listener of listeners) listener();
}

export function loadChineseCatalog(): Promise<void> {
  if (catalogLoaded) return Promise.resolve();
  catalogLoading ??= import('./zh-CN/index')
    .then((mod) => {
      catalog = mod.messages;
      templateCatalog = mod.templates;
      catalogLoaded = true;
      notify();
    })
    .catch(() => {
      catalogLoading = null;
    });
  return catalogLoading;
}

export async function ensureLanguageReady(): Promise<void> {
  const resolved = currentResolved();
  syncDesktopLanguage(resolved);
  if (resolved === 'zh-CN') {
    await loadChineseCatalog();
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  notify();
  if (currentResolved() === 'zh-CN') {
    void loadChineseCatalog();
  }
  window.addEventListener('languagechange', () => {
    if (currentResolved() === 'zh-CN') void loadChineseCatalog();
    notify();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) {
      preference = readLanguage();
      if (currentResolved() === 'zh-CN') void loadChineseCatalog();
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

export function useLanguage(): Language {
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
  if (currentResolved() === 'zh-CN') {
    void loadChineseCatalog();
  }
  notify();
}

export function isChinese() {
  return currentResolved() === 'zh-CN';
}

export function translate(text: string): string {
  return isChinese() && Object.prototype.hasOwnProperty.call(catalog, text) ? catalog[text] : text;
}

function formatTemplateValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  return '';
}

export function translateTemplate(template: string, values: readonly unknown[]): string {
  const pattern =
    isChinese() && Object.prototype.hasOwnProperty.call(templateCatalog, template)
      ? templateCatalog[template]
      : template;
  return pattern.replace(/\{(\d+)\}/g, (_, index: string) =>
    formatTemplateValue(values[Number(index)]),
  );
}
