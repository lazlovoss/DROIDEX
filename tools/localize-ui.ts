import ts from 'typescript';
import MagicString from 'magic-string';
import type { Plugin } from 'vite';
import messages from '../src/i18n/zh-CN.json';

// Translate authored UI literals only. Data from a project, chat or tool never
// passes through a DOM text scanner. Preserve IDs, keys and command payloads.
const props = new Set([
  'label',
  'title',
  'description',
  'placeholder',
  'aria-label',
  'enterHint',
  'footerRight',
  'inputAriaLabel',
  'alt',
  'hint',
  'subtitle',
  'sub',
  'tooltip',
  'emptyText',
  'confirmLabel',
  'cancelLabel',
  'children',
  'text',
  'message',
  'heading',
  'actionLabel',
  'backLabel',
  'detail',
]);
export function localizeUI(): Plugin {
  return {
    name: 'droidex-local-ui',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.tsx') || !id.includes('/src/') || id.includes('/node_modules/')) return;
      const source = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const out = new MagicString(code);
      const subscriptions = new Set<number>();
      function visit(node: ts.Node, component?: number) {
        if (
          (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
          node.body &&
          /^[A-Z]/.test(node.name?.text ?? '')
        ) {
          component = node.body.getStart(source) + 1;
        }
        if (
          ts.isArrowFunction(node) &&
          ts.isBlock(node.body) &&
          ts.isVariableDeclaration(node.parent) &&
          /^[A-Z]/.test(node.parent.name.getText(source))
        ) {
          component = node.body.getStart(source) + 1;
        }
        if (component && (ts.isJsxText(node) || ts.isStringLiteral(node))) {
          const raw = node.text;
          const text = ts.isJsxText(node) ? raw.trim().replace(/\s+/g, ' ') : raw;
          if (!Object.prototype.hasOwnProperty.call(messages, text)) return;
          let parent = node.parent;
          let child: ts.Node = node;
          while (
            (ts.isConditionalExpression(parent) && parent.condition !== child) ||
            ts.isParenthesizedExpression(parent) ||
            (ts.isBinaryExpression(parent) &&
              parent.right === child &&
              [
                ts.SyntaxKind.QuestionQuestionToken,
                ts.SyntaxKind.BarBarToken,
                ts.SyntaxKind.AmpersandAmpersandToken,
              ].includes(parent.operatorToken.kind))
          ) {
            child = parent;
            parent = parent.parent;
          }
          const direct = ts.isJsxText(node) || ts.isJsxAttribute(parent);
          if (ts.isJsxExpression(parent)) parent = parent.parent;
          const visible =
            ts.isJsxElement(parent) ||
            ts.isJsxFragment(parent) ||
            (ts.isJsxAttribute(parent) && props.has(parent.name.getText(source))) ||
            (ts.isPropertyAssignment(parent) &&
              ['label', 'title', 'description', 'hint'].includes(parent.name.getText(source))) ||
            (ts.isVariableDeclaration(parent) &&
              /(?:Label|Title|Placeholder|Tooltip|^label|^title|^description)$/.test(
                parent.name.getText(source),
              ));
          if (!visible) return;
          const start = ts.isJsxText(node)
            ? node.getFullStart() + raw.length - raw.trimStart().length
            : node.getStart(source);
          const end = ts.isJsxText(node)
            ? node.end - (raw.length - raw.trimEnd().length)
            : node.end;
          const call = '__uiText(' + JSON.stringify(text) + ')';
          out.overwrite(start, end, direct ? '{' + call + '}' : call);
          subscriptions.add(component);
          return;
        }
        ts.forEachChild(node, (n) => visit(n, component));
      }
      visit(source);
      if (!subscriptions.size) return;
      for (const offset of subscriptions) {
        if (/^\s*useLanguage\(\);/.test(code.slice(offset, offset + 48))) continue;
        out.appendLeft(offset, '\n__observeLanguage();\n');
      }
      out.prepend(
        "import { translate as __uiText, useLanguage as __observeLanguage } from '/src/i18n/language.ts';\n",
      );
      return {
        code: out.toString(),
        map: out.generateMap({ hires: true, source: id, includeContent: true }).toString(),
      };
    },
  };
}
