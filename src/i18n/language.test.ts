import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ensureLanguageReady,
  resolveLanguage,
  setLanguage,
  translate,
  translateTemplate,
} from './language';
import { searchSettings } from '../lib/settingsSearch';

test('explicit language overrides system language', () => {
  assert.equal(resolveLanguage('en', 'zh-CN'), 'en');
  assert.equal(resolveLanguage('zh-CN', 'en-US'), 'zh-CN');
});
test('system mode uses Simplified Chinese for Chinese locales and English otherwise', () => {
  assert.equal(resolveLanguage('system', 'zh-Hans-CN'), 'zh-CN');
  assert.equal(resolveLanguage('system', 'zh'), 'zh-CN');
  assert.equal(resolveLanguage('system', 'fr-FR'), 'en');
});
test('language setting is discoverable in either language without translating routing keys', () => {
  for (const query of ['语言', '中文', 'language', 'English']) {
    assert.deepEqual(searchSettings(query)[0]?.best, {
      tab: 'Appearance',
      label: 'Interface language',
    });
  }
});
test('lazy Chinese catalog loads on demand and formats templates', async () => {
  setLanguage('zh-CN');
  await ensureLanguageReady();
  assert.equal(translate('Appearance'), '外观');
  assert.equal(translateTemplate('Unknown {0} and {1}', ['A', 2]), 'Unknown A and 2');
  setLanguage('en');
  assert.equal(translate('Appearance'), 'Appearance');
});
