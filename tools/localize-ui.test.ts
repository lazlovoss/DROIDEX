import assert from 'node:assert/strict';
import test from 'node:test';
import { transformUiSource, type CatalogData } from './localize-ui';

const catalog: CatalogData = {
  messages: {
    Save: '保存',
    Cancel: '取消',
    Memory: '记忆',
    'Quick memory': '快速记忆',
    'Installed skill': '已安装技能',
    'Could not save.': '无法保存。',
    'Close dialog': '关闭对话框',
  },
  templates: {
    'Starts once they have added {0} ({1} so far).':
      '当智能体新增 {0} 条后自动启动（目前已新增 {1} 条）。',
    'Remove {0}': '移除 {0}',
  },
};

test('transforms JSX text, attributes, defaults, templates, and toast calls inside components', () => {
  const input = `
import { memo } from 'react';
export function Example({ backLabel = 'Memory', ok, count, name }: any) {
  const onClick = () => toast.success(ok ? 'Installed skill' : 'Could not save.');
  return (
    <div aria-label="Close dialog" title={\`Remove \${name}\`}>
      <span>Quick memory</span>
      <p>{\`Starts once they have added \${count} (\${count} so far).\`}</p>
      <button onClick={onClick}>{ok ? 'Save' : 'Cancel'}</button>
    </div>
  );
}
export const Concise = memo(() => <span>Quick memory</span>);
const NOT_A_COMPONENT = () => 'Save';
`;
  const result = transformUiSource(input, '/repo/src/Example.tsx', catalog);
  assert.ok(result);
  assert.match(result.code, /__uiText\("Memory"\)/);
  assert.match(result.code, /__uiText\("Installed skill"\)/);
  assert.match(result.code, /__uiText\("Could not save\."\)/);
  assert.match(result.code, /aria-label=\{__uiText\("Close dialog"\)\}/);
  assert.match(result.code, /__uiTemplate\("Remove \{0\}", \[name\]\)/);
  assert.match(
    result.code,
    /__uiTemplate\("Starts once they have added \{0\} \(\{1\} so far\)\.", \[count, count\]\)/,
  );
  assert.match(result.code, /<span>\{__uiText\("Quick memory"\)\}<\/span>/);
  assert.match(result.code, /const Concise = memo\(\(\) => \{\n__observeLanguage\(\);\nreturn \(/);
  // ALL_CAPS helper is not treated as a React component.
  assert.match(result.code, /const NOT_A_COMPONENT = \(\) => 'Save';/);
});

test('subscribes components that explicitly call translate without duplicating useLanguage', () => {
  const input = `
export function Explicit() {
  return <div>{translate('Save')}</div>;
}
export function AlreadySubscribed() {
  useLanguage();
  return <div>Save</div>;
}
`;
  const result = transformUiSource(input, '/repo/src/Explicit.tsx', catalog);
  assert.ok(result);
  const observeCalls = result.code.match(/__observeLanguage\(\);/g) ?? [];
  assert.equal(observeCalls.length, 1);
});
