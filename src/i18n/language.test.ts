import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveLanguage } from './language';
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
