import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import MagicString from 'magic-string';
import type { Plugin } from 'vite';

// Translate authored UI literals and templates only. Data from a project, chat
// or tool never passes through a DOM text scanner. Preserve IDs, keys and
// command payloads.
const UI_JSX_PROPS = new Set([
  'about',
  'actionLabel',
  'allowLabel',
  'alt',
  'aria-label',
  'ariaLabel',
  'asks',
  'backLabel',
  'cancelLabel',
  'children',
  'confirmLabel',
  'description',
  'detail',
  'empty',
  'emptyText',
  'enterHint',
  'fallback',
  'footerRight',
  'heading',
  'hint',
  'inputAriaLabel',
  'label',
  'lead',
  'legend',
  'message',
  'note',
  'noun',
  'placeholder',
  'removeTitle',
  'sendLabel',
  'sub',
  'submitLabel',
  'subtitle',
  'text',
  'tip',
  'title',
  'tooltip',
  'verb',
  'viewAllLabel',
  'viewLabel',
]);

const UI_OBJECT_PROPS = new Set([
  'label',
  'title',
  'description',
  'hint',
  'subtitle',
  'sub',
  'placeholder',
  'tooltip',
  'emptyText',
  'emptyTitle',
  'emptyDescription',
  'confirmLabel',
  'cancelLabel',
  'text',
  'message',
  'heading',
  'actionLabel',
  'backLabel',
  'detail',
  'summary',
  'caption',
  'note',
  'helper',
  'warning',
  'disabledReason',
  'body',
  'reason',
]);

const UI_VAR_NAME =
  /(?:Label|Title|Placeholder|Tooltip|Message|Description|Hint|Heading|Summary|Subtitle|Caption|Notice|Empty|^label|^title|^description|^message|^hint|^tooltip|^placeholder)$/;

const UI_PARAM_NAME =
  /^(?:label|title|description|placeholder|hint|subtitle|sub|tooltip|emptyText|empty|confirmLabel|cancelLabel|allowLabel|actionLabel|backLabel|sendLabel|submitLabel|heading|message|detail|fallback|removeTitle|viewAllLabel|viewLabel|ariaLabel|inputAriaLabel|enterHint|footerRight)$/;

const TOAST_CALL = /(?:^|\.)(?:toast\.(?:success|error|info)|pushToast|setStandingToast)$/;

const COMPONENT_NAME = /^[A-Z][a-z]/;

export interface CatalogData {
  messages: Record<string, string>;
  templates: Record<string, string>;
}

function loadDefaultCatalog(): CatalogData {
  const dir = fileURLToPath(new URL('../src/i18n/zh-CN/', import.meta.url));
  const readJson = (name: string): Record<string, string> =>
    JSON.parse(readFileSync(`${dir}${name}`, 'utf8')) as Record<string, string>;
  return {
    messages: {
      ...readJson('core.json'),
      ...readJson('components.json'),
      ...readJson('features.json'),
    },
    templates: readJson('templates.json'),
  };
}

interface ComponentSlot {
  kind: 'block' | 'expr';
  start: number;
  end: number;
}

function componentSlotOf(node: ts.Node, source: ts.SourceFile): ComponentSlot | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) {
    if (!node.body) return undefined;
    const isNamedComponent = Boolean(node.name && COMPONENT_NAME.test(node.name.text));
    const isDefaultAnonymous =
      ts.isFunctionDeclaration(node) &&
      !node.name &&
      Boolean(node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword));
    const isWrapped =
      ts.isCallExpression(node.parent) &&
      /(?:^|\.)(?:memo|forwardRef)$/.test(node.parent.expression.getText(source));
    if (isNamedComponent || isDefaultAnonymous || isWrapped) {
      return { kind: 'block', start: node.body.getStart(source) + 1, end: node.body.end };
    }
    return undefined;
  }

  if (ts.isArrowFunction(node)) {
    const isNamed =
      ts.isVariableDeclaration(node.parent) &&
      COMPONENT_NAME.test(node.parent.name.getText(source));
    const isWrapped =
      ts.isCallExpression(node.parent) &&
      /(?:^|\.)(?:memo|forwardRef)$/.test(node.parent.expression.getText(source));
    if (!isNamed && !isWrapped) return undefined;
    if (ts.isBlock(node.body)) {
      return { kind: 'block', start: node.body.getStart(source) + 1, end: node.body.end };
    }
    return { kind: 'expr', start: node.body.getStart(source), end: node.body.end };
  }

  return undefined;
}

function templateSkeleton(node: ts.TemplateExpression): string {
  let out = node.head.text;
  node.templateSpans.forEach((span, index) => {
    out += `{${String(index)}}${span.literal.text}`;
  });
  return out;
}

function unwrapContext(node: ts.Node): { origParent: ts.Node; parent: ts.Node; direct: boolean } {
  let parent = node.parent;
  let child: ts.Node = node;
  while (
    (ts.isConditionalExpression(parent) && parent.condition !== child) ||
    ts.isParenthesizedExpression(parent) ||
    (ts.isBinaryExpression(parent) &&
      parent.right === child &&
      (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        parent.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken))
  ) {
    child = parent;
    parent = parent.parent;
  }
  const origParent = parent;
  const direct = ts.isJsxText(node) || ts.isJsxAttribute(parent);
  if (ts.isJsxExpression(parent)) parent = parent.parent;
  return { origParent, parent, direct };
}

function isToastCallPosition(node: ts.Node, source: ts.SourceFile): boolean {
  const { origParent } = unwrapContext(node);
  return ts.isCallExpression(origParent) && TOAST_CALL.test(origParent.expression.getText(source));
}

function isVisiblePosition(node: ts.Node, source: ts.SourceFile): {
  visible: boolean;
  direct: boolean;
  isToast: boolean;
} {
  if (ts.isJsxText(node)) return { visible: true, direct: true, isToast: false };
  const { origParent, parent, direct } = unwrapContext(node);
  if (ts.isJsxElement(parent) || ts.isJsxFragment(parent)) {
    return { visible: true, direct, isToast: false };
  }
  if (ts.isJsxAttribute(parent) && UI_JSX_PROPS.has(parent.name.getText(source))) {
    return { visible: true, direct, isToast: false };
  }
  if (ts.isPropertyAssignment(origParent)) {
    const prop = origParent.name.getText(source).replace(/^['"]|['"]$/g, '');
    if (UI_OBJECT_PROPS.has(prop)) return { visible: true, direct: false, isToast: false };
  }
  if (ts.isVariableDeclaration(origParent)) {
    if (UI_VAR_NAME.test(origParent.name.getText(source)))
      return { visible: true, direct: false, isToast: false };
  }
  if (
    (ts.isBindingElement(origParent) || ts.isParameter(origParent)) &&
    origParent.initializer === node &&
    UI_PARAM_NAME.test(origParent.name.getText(source))
  ) {
    return { visible: true, direct: false, isToast: false };
  }
  if (isToastCallPosition(node, source)) {
    return { visible: true, direct: false, isToast: true };
  }
  return { visible: false, direct: false, isToast: false };
}

export function transformUiSource(
  code: string,
  id: string,
  catalog: CatalogData,
  importPath = '@droidex/i18n',
): { code: string; map: string } | null {
  const source = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = new MagicString(code);
  const subscriptions = new Map<number, ComponentSlot>();
  let usedText = false;
  let usedTemplate = false;

  function subscribe(slot: ComponentSlot) {
    subscriptions.set(slot.start, slot);
  }

  function visit(node: ts.Node, component: ComponentSlot | undefined, inClass: boolean) {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      ts.forEachChild(node, (n) => visit(n, undefined, true));
      return;
    }

    // Only capture the outermost React component so hooks are never inserted
    // into nested helpers or conditional callbacks.
    let activeComponent = component;
    if (!inClass && !activeComponent) {
      const slot = componentSlotOf(node, source);
      if (slot) activeComponent = slot;
    }

    // If a component explicitly calls translate / translateTemplate / isChinese,
    // subscribe it to language updates even if it has no transformed literals.
    if (activeComponent && ts.isCallExpression(node)) {
      const callee = node.expression.getText(source);
      if (
        callee === 'translate' ||
        callee === 'translateTemplate' ||
        callee === 'isChinese'
      ) {
        subscribe(activeComponent);
      }
    }

    if (
      ts.isJsxText(node) ||
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node)
    ) {
      const raw = node.text;
      const text = ts.isJsxText(node) ? raw.trim().replace(/\s+/g, ' ') : raw;
      if (Object.prototype.hasOwnProperty.call(catalog.messages, text)) {
        const { visible, direct, isToast } = isVisiblePosition(node, source);
        if (visible && (activeComponent || isToast)) {
          const start = ts.isJsxText(node)
            ? node.getFullStart() + raw.length - raw.trimStart().length
            : node.getStart(source);
          const end = ts.isJsxText(node)
            ? node.end - (raw.length - raw.trimEnd().length)
            : node.end;
          const call = `__uiText(${JSON.stringify(text)})`;
          out.overwrite(start, end, direct ? `{${call}}` : call);
          usedText = true;
          if (activeComponent) subscribe(activeComponent);
          return;
        }
      }
    }

    if (ts.isTemplateExpression(node)) {
      const skeleton = templateSkeleton(node);
      if (Object.prototype.hasOwnProperty.call(catalog.templates, skeleton)) {
        const { visible, isToast } = isVisiblePosition(node, source);
        if (visible && (activeComponent || isToast)) {
          const spans = node.templateSpans;
          out.overwrite(
            node.getStart(source),
            spans[0].expression.getStart(source),
            `__uiTemplate(${JSON.stringify(skeleton)}, [`,
          );
          for (let i = 0; i < spans.length - 1; i++) {
            out.overwrite(spans[i].expression.end, spans[i + 1].expression.getStart(source), ', ');
          }
          out.overwrite(spans[spans.length - 1].expression.end, node.end, '])');
          usedTemplate = true;
          if (activeComponent) subscribe(activeComponent);
          // Still visit inner expressions so nested conditionals can also be localized.
          for (const span of spans) visit(span.expression, activeComponent, inClass);
          return;
        }
      }
    }

    ts.forEachChild(node, (n) => visit(n, activeComponent, inClass));
  }

  visit(source, undefined, false);
  if (!usedText && !usedTemplate && subscriptions.size === 0) return null;

  let usedObserve = false;
  for (const slot of subscriptions.values()) {
    if (slot.kind === 'block') {
      if (/\buseLanguage\s*\(\s*\)/.test(code.slice(slot.start, Math.min(slot.start + 120, slot.end)))) {
        continue;
      }
      out.appendLeft(slot.start, '\n__observeLanguage();\n');
      usedObserve = true;
    } else {
      out.prependLeft(slot.start, '{\n__observeLanguage();\nreturn (');
      out.appendRight(slot.end, ');\n}');
      usedObserve = true;
    }
  }

  const imports: string[] = [];
  if (usedText) imports.push('translate as __uiText');
  if (usedTemplate) imports.push('translateTemplate as __uiTemplate');
  if (usedObserve) imports.push('useLanguage as __observeLanguage');
  if (imports.length === 0) return null;

  out.prepend(`import { ${imports.join(', ')} } from ${JSON.stringify(importPath)};\n`);
  return {
    code: out.toString(),
    map: out.generateMap({ hires: true, source: id, includeContent: true }).toString(),
  };
}

export function localizeUI(options?: { importPath?: string }): Plugin {
  const importPath = options?.importPath ?? '@droidex/i18n';
  let catalog: CatalogData | null = null;
  return {
    name: 'droidex-local-ui',
    enforce: 'pre',
    buildStart() {
      catalog = loadDefaultCatalog();
    },
    transform(code, id) {
      const cleanId = id.split('?')[0];
      if (
        !cleanId.endsWith('.tsx') ||
        (!cleanId.includes('/src/') && !cleanId.includes('/remote-web/src/')) ||
        cleanId.includes('/node_modules/')
      ) {
        return;
      }
      catalog ??= loadDefaultCatalog();
      return transformUiSource(code, cleanId, catalog, importPath) ?? undefined;
    },
  };
}
