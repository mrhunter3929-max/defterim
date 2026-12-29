import {
  RangeSetBuilder,
  StateField,
  type EditorState,
  type Extension,
  type SelectionRange,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { findFencedCodeRanges, findMathSpans, renderLatex, type MathSpan } from './latexEngine';
import { renderMarkdownWithLatex } from './markdownRenderer';

interface MathAnalysis {
  spans: MathSpan[];
  fenceRanges: Array<{ from: number; to: number }>;
  tableRanges: Array<{ from: number; to: number; markdown: string }>;
}

const mathAnalysisField = StateField.define<MathAnalysis>({
  create(state) {
    const text = state.doc.toString();
    const fenceRanges = findFencedCodeRanges(text);
    return {
      spans: findMathSpans(text),
      fenceRanges,
      tableRanges: findMarkdownTableRanges(state.doc, fenceRanges),
    };
  },
  update(value, tr) {
    if (!tr.docChanged) {
      return value;
    }
    const text = tr.newDoc.toString();
    const fenceRanges = findFencedCodeRanges(text);
    return {
      spans: findMathSpans(text),
      fenceRanges,
      tableRanges: findMarkdownTableRanges(tr.newDoc, fenceRanges),
    };
  },
});

function selectionTouchesRange(
  ranges: readonly SelectionRange[],
  from: number,
  to: number,
): boolean {
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (r.from <= to && r.to >= from) {
      return true;
    }
  }
  return false;
}

class LatexWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly displayMode: boolean,
    readonly editPos: number,
    readonly isBlockWidget: boolean,
  ) {
    super();
  }

  eq(other: LatexWidget): boolean {
    return (
      other.source === this.source &&
      other.displayMode === this.displayMode &&
      other.isBlockWidget === this.isBlockWidget
    );
  }

  updateDOM(dom: HTMLElement): boolean {
    dom.dataset.editPos = String(this.editPos);
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement(this.isBlockWidget ? 'div' : 'span');
    el.className = this.isBlockWidget
      ? 'defterim-latex-block-widget'
      : this.displayMode
        ? 'defterim-latex-block-widget defterim-latex-singleline-block'
        : 'defterim-latex-inline-widget';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '-1');
    el.title = 'Formülü düzenlemek için tıklayın';
    el.dataset.editPos = String(this.editPos);

    const rendered = renderLatex(this.source, this.displayMode);
    if (rendered.error) {
      el.classList.add('has-error');
    }
    if (rendered.html) {
      el.innerHTML = rendered.html;
    } else {
      const errSpan = document.createElement('span');
      errSpan.className = 'defterim-latex-error';
      errSpan.textContent = this.source;
      el.appendChild(errSpan);
    }

    el.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const targetPos = Number(el.dataset.editPos ?? this.editPos);
      const clampedPos = Math.max(0, Math.min(targetPos, view.state.doc.length));
      view.focus();
      view.dispatch({
        selection: { anchor: clampedPos },
        scrollIntoView: true,
      });
    });

    return el;
  }

  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click';
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly bracketFrom: number,
  ) {
    super();
  }

  eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked;
  }

  updateDOM(dom: HTMLElement): boolean {
    dom.dataset.bracketFrom = String(this.bracketFrom);
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('span');
    wrapper.className = 'cm-defterim-checkbox-wrap';
    wrapper.dataset.bracketFrom = String(this.bracketFrom);

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'cm-defterim-checkbox';
    input.checked = this.checked;
    input.setAttribute('aria-label', this.checked ? 'Tamamlandı' : 'Tamamlanmadı');

    input.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const from = Number(wrapper.dataset.bracketFrom ?? this.bracketFrom);
      const to = from + 3;
      if (from >= 0 && to <= view.state.doc.length) {
        const current = view.state.doc.sliceString(from, to);
        const nextText = current === '[x]' || current === '[X]' ? '[ ]' : '[x]';
        view.dispatch({
          changes: { from, to, insert: nextText },
        });
      }
    });

    wrapper.appendChild(input);
    return wrapper;
  }

  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click';
  }
}

class BulletWidget extends WidgetType {
  constructor(readonly depth: number) {
    super();
  }

  eq(other: BulletWidget): boolean {
    return other.depth === this.depth;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = `cm-defterim-bullet cm-defterim-bullet-d${this.depth}`;
    span.textContent = this.depth === 0 ? '•' : this.depth === 1 ? '◦' : '▪';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

class OrderedNumberWidget extends WidgetType {
  constructor(readonly label: string) {
    super();
  }

  eq(other: OrderedNumberWidget): boolean {
    return other.label === this.label;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-defterim-ordered-num';
    span.textContent = this.label;
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

class HrWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-defterim-hr-widget';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

class CodeFenceHeaderWidget extends WidgetType {
  constructor(readonly lang: string) {
    super();
  }

  eq(other: CodeFenceHeaderWidget): boolean {
    return other.lang === this.lang;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-defterim-code-lang-badge';
    span.textContent = this.lang || 'kod';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

class CodeFenceFooterWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-defterim-code-close-mark';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

export function openDiagramLightbox(codeText: string, lang = ''): void {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('.defterim-diagram-lightbox').forEach((node) => node.remove());

  const overlay = document.createElement('div');
  overlay.className = 'defterim-diagram-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', lang ? `${lang} tam ekran` : 'Grafik tam ekran');

  const header = document.createElement('div');
  header.className = 'defterim-diagram-lightbox-header';

  const title = document.createElement('span');
  title.className = 'defterim-diagram-lightbox-title';
  title.textContent = lang ? lang.toUpperCase() : 'GRAFİK / KOD';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'defterim-diagram-lightbox-close';
  closeBtn.textContent = '✕ Kapat';

  header.appendChild(title);
  header.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'defterim-diagram-lightbox-body';

  const pre = document.createElement('pre');
  pre.className = 'defterim-diagram-lightbox-pre';
  const code = document.createElement('code');
  code.textContent = codeText;
  pre.appendChild(code);
  body.appendChild(pre);

  overlay.appendChild(header);
  overlay.appendChild(body);

  const cleanup = () => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cleanup();
    }
  };

  closeBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    cleanup();
  });

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay || event.target === body) {
      cleanup();
    }
  });

  window.addEventListener('keydown', onKeyDown);
  document.body.appendChild(overlay);
}

class CodeBlockWidget extends WidgetType {
  constructor(
    readonly codeText: string,
    readonly lang: string,
    readonly editPos: number,
  ) {
    super();
  }

  eq(other: CodeBlockWidget): boolean {
    return other.codeText === this.codeText && other.lang === this.lang;
  }

  updateDOM(dom: HTMLElement): boolean {
    dom.dataset.editPos = String(this.editPos);
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'defterim-live-codeblock-widget';
    wrapper.dataset.editPos = String(this.editPos);

    const header = document.createElement('div');
    header.className = 'defterim-live-codeblock-header';

    const label = document.createElement('span');
    label.className = 'cm-defterim-codeblock-lang';
    label.textContent = this.lang ? this.lang.toUpperCase() : 'KOD';

    const actions = document.createElement('div');
    actions.className = 'defterim-codeblock-actions';

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'defterim-codeblock-action-btn';
    expandBtn.textContent = '⤢ Büyüt';
    expandBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openDiagramLightbox(this.codeText, this.lang);
    });

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'defterim-codeblock-action-btn';
    editBtn.textContent = 'Düzenle';
    editBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const targetPos = Number(wrapper.dataset.editPos ?? this.editPos);
      const clampedPos = Math.max(0, Math.min(targetPos, view.state.doc.length));
      view.focus();
      view.dispatch({
        selection: { anchor: clampedPos },
        scrollIntoView: true,
      });
    });

    actions.appendChild(expandBtn);
    actions.appendChild(editBtn);
    header.appendChild(label);
    header.appendChild(actions);

    const pre = document.createElement('pre');
    pre.className = 'defterim-live-codeblock-pre';
    const code = document.createElement('code');
    code.textContent = this.codeText;
    pre.appendChild(code);

    let startX = 0;
    let startY = 0;
    pre.addEventListener('pointerdown', (event) => {
      startX = event.clientX;
      startY = event.clientY;
    });
    pre.addEventListener('click', (event) => {
      const dx = Math.abs(event.clientX - startX);
      const dy = Math.abs(event.clientY - startY);
      if (dx >= 8 || dy >= 8) return;
      const targetPos = Number(wrapper.dataset.editPos ?? this.editPos);
      const clampedPos = Math.max(0, Math.min(targetPos, view.state.doc.length));
      view.focus();
      view.dispatch({
        selection: { anchor: clampedPos },
        scrollIntoView: true,
      });
    });

    wrapper.appendChild(header);
    wrapper.appendChild(pre);
    return wrapper;
  }

  ignoreEvent(event: Event): boolean {
    return (
      event.type === 'pointerdown' ||
      event.type === 'pointermove' ||
      event.type === 'pointerup' ||
      event.type === 'touchstart' ||
      event.type === 'touchmove' ||
      event.type === 'touchend' ||
      event.type === 'mousedown' ||
      event.type === 'click' ||
      event.type === 'scroll'
    );
  }
}

class TableWidget extends WidgetType {
  constructor(
    readonly markdown: string,
    readonly editPos: number,
  ) {
    super();
  }

  eq(other: TableWidget): boolean {
    return other.markdown === this.markdown;
  }

  updateDOM(dom: HTMLElement): boolean {
    dom.dataset.editPos = String(this.editPos);
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('div');
    el.className = 'defterim-live-table-widget note-prose';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '-1');
    el.title = 'Tabloyu düzenlemek için tıklayın';
    el.dataset.editPos = String(this.editPos);
    el.innerHTML = renderMarkdownWithLatex(this.markdown);

    let startX = 0;
    let startY = 0;
    el.addEventListener('pointerdown', (event) => {
      startX = event.clientX;
      startY = event.clientY;
    });
    el.addEventListener('click', (event) => {
      const dx = Math.abs(event.clientX - startX);
      const dy = Math.abs(event.clientY - startY);
      if (dx >= 8 || dy >= 8) return;
      const targetPos = Number(el.dataset.editPos ?? this.editPos);
      const clampedPos = Math.max(0, Math.min(targetPos, view.state.doc.length));
      view.focus();
      view.dispatch({
        selection: { anchor: clampedPos },
        scrollIntoView: true,
      });
    });

    return el;
  }

  ignoreEvent(event: Event): boolean {
    return (
      event.type === 'pointerdown' ||
      event.type === 'pointermove' ||
      event.type === 'pointerup' ||
      event.type === 'touchstart' ||
      event.type === 'touchmove' ||
      event.type === 'touchend' ||
      event.type === 'mousedown' ||
      event.type === 'click' ||
      event.type === 'scroll'
    );
  }
}

const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;

function findMarkdownTableRanges(
  doc: EditorState['doc'],
  fenceRanges: Array<{ from: number; to: number }>,
): Array<{ from: number; to: number; markdown: string }> {
  const results: Array<{ from: number; to: number; markdown: string }> = [];
  let lineNo = 1;

  while (lineNo < doc.lines) {
    const headerLine = doc.line(lineNo);
    if (
      isInsideRanges(headerLine.from, fenceRanges) ||
      !headerLine.text.includes('|') ||
      headerLine.text.trim().length === 0
    ) {
      lineNo += 1;
      continue;
    }

    const sepLine = doc.line(lineNo + 1);
    if (
      isInsideRanges(sepLine.from, fenceRanges) ||
      !TABLE_SEPARATOR_RE.test(sepLine.text)
    ) {
      lineNo += 1;
      continue;
    }

    let endLineNo = lineNo + 1;
    while (endLineNo < doc.lines) {
      const nextLine = doc.line(endLineNo + 1);
      if (
        isInsideRanges(nextLine.from, fenceRanges) ||
        nextLine.text.trim().length === 0 ||
        !nextLine.text.includes('|')
      ) {
        break;
      }
      endLineNo += 1;
    }

    const from = headerLine.from;
    const to = doc.line(endLineNo).to;
    results.push({
      from,
      to,
      markdown: doc.sliceString(from, to),
    });

    lineNo = endLineNo + 1;
  }

  return results;
}

function buildMultilineTableDecorations(state: EditorState): DecorationSet {
  const { tableRanges: tables } = state.field(mathAnalysisField);
  const builder = new RangeSetBuilder<Decoration>();
  const selRanges = state.selection.ranges;

  for (let i = 0; i < tables.length; i++) {
    const table = tables[i];
    if (selectionTouchesRange(selRanges, table.from, table.to)) {
      continue;
    }
    builder.add(
      table.from,
      table.to,
      Decoration.replace({
        widget: new TableWidget(table.markdown, table.from),
        block: true,
      }),
    );
  }

  return builder.finish();
}

const multilineTableField = StateField.define<DecorationSet>({
  create(state) {
    return buildMultilineTableDecorations(state);
  },
  update(decorations, tr) {
    if (!tr.docChanged && !tr.selection) {
      return decorations;
    }
    return buildMultilineTableDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});

function buildMultilineCodeBlockDecorations(state: EditorState): DecorationSet {
  const { fenceRanges } = state.field(mathAnalysisField);
  const builder = new RangeSetBuilder<Decoration>();
  const selRanges = state.selection.ranges;

  for (let i = 0; i < fenceRanges.length; i++) {
    const fence = fenceRanges[i];
    if (selectionTouchesRange(selRanges, fence.from, fence.to)) {
      continue;
    }

    const openLine = state.doc.lineAt(fence.from);
    const closeLine = state.doc.lineAt(Math.max(fence.from, fence.to - 1));
    const isClosed =
      closeLine.number > openLine.number &&
      /^\s*(?:>\s*)*(?:`{3,}|~{3,})\s*$/.test(closeLine.text);

    const openMatch = openLine.text.match(/^\s*(?:>\s*)*(?:`{3,}|~{3,})(.*)$/);
    const lang = openMatch ? openMatch[1].trim() : '';

    const firstInnerLineNo = openLine.number + 1;
    const lastInnerLineNo = isClosed ? closeLine.number - 1 : closeLine.number;
    const innerLines: string[] = [];
    for (let ln = firstInnerLineNo; ln <= lastInnerLineNo; ln++) {
      if (ln <= state.doc.lines) {
        innerLines.push(state.doc.line(ln).text);
      }
    }
    const innerText = innerLines.join('\n');
    const editPos =
      openLine.number < state.doc.lines
        ? state.doc.line(openLine.number + 1).from
        : openLine.from;

    builder.add(
      fence.from,
      fence.to,
      Decoration.replace({
        widget: new CodeBlockWidget(innerText, lang, editPos),
        block: true,
      }),
    );
  }

  return builder.finish();
}

const multilineCodeBlockField = StateField.define<DecorationSet>({
  create(state) {
    return buildMultilineCodeBlockDecorations(state);
  },
  update(decorations, tr) {
    if (!tr.docChanged && !tr.selection) {
      return decorations;
    }
    return buildMultilineCodeBlockDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});

function buildMultilineBlockDecorations(state: EditorState): DecorationSet {
  const { spans } = state.field(mathAnalysisField);
  const builder = new RangeSetBuilder<Decoration>();
  const selRanges = state.selection.ranges;

  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (!span.displayMode) continue;

    const startLine = state.doc.lineAt(span.from).number;
    const endLine = state.doc.lineAt(span.to).number;
    if (startLine === endLine) continue;

    if (selectionTouchesRange(selRanges, span.from, span.to)) {
      continue;
    }

    builder.add(
      span.from,
      span.to,
      Decoration.replace({
        widget: new LatexWidget(span.source, true, span.contentFrom, true),
        block: true,
      }),
    );
  }

  return builder.finish();
}

/**
 * CodeMirror 6 requires multi-line Decoration.replace({ block: true }) to live
 * inside a StateField (never a ViewPlugin).
 */
const multilineBlockMathField = StateField.define<DecorationSet>({
  create(state) {
    return buildMultilineBlockDecorations(state);
  },
  update(decorations, tr) {
    if (!tr.docChanged && !tr.selection) {
      return decorations;
    }
    return buildMultilineBlockDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});

interface DecoItem {
  from: number;
  to: number;
  deco: Decoration;
  isReplace?: boolean;
}

function isInsideRanges(
  pos: number,
  ranges: Array<{ from: number; to: number }>,
): boolean {
  for (let i = 0; i < ranges.length; i++) {
    if (pos >= ranges[i].from && pos < ranges[i].to) {
      return true;
    }
  }
  return false;
}

function overlapsProtected(
  from: number,
  to: number,
  protectedRanges: Array<{ from: number; to: number }>,
): boolean {
  for (let i = 0; i < protectedRanges.length; i++) {
    const r = protectedRanges[i];
    if (from < r.to && to > r.from) {
      return true;
    }
  }
  return false;
}

function addInlineSyntaxDecorations(
  lineText: string,
  lineFrom: number,
  selRanges: readonly SelectionRange[],
  protectedRanges: Array<{ from: number; to: number }>,
  items: DecoItem[],
): void {
  // 1. Inline code spans (`...`, ``...``, ```...```, CommonMark backtick matching)
  const codeSpans: Array<{ from: number; to: number }> = [];
  let scanIdx = 0;
  while (scanIdx < lineText.length) {
    if (lineText.charCodeAt(scanIdx) !== 96) {
      scanIdx += 1;
      continue;
    }
    // Check if escaped by odd number of preceding backslashes
    let backslashes = 0;
    for (let b = scanIdx - 1; b >= 0 && lineText.charCodeAt(b) === 92; b--) {
      backslashes += 1;
    }
    if (backslashes % 2 === 1) {
      scanIdx += 1;
      continue;
    }

    let tickCount = 0;
    while (scanIdx + tickCount < lineText.length && lineText.charCodeAt(scanIdx + tickCount) === 96) {
      tickCount += 1;
    }

    // Search forward on the same line for an exact-length closing backtick run
    let closeStart = -1;
    let searchIdx = scanIdx + tickCount;
    while (searchIdx < lineText.length) {
      if (lineText.charCodeAt(searchIdx) === 96) {
        let runLen = 0;
        while (searchIdx + runLen < lineText.length && lineText.charCodeAt(searchIdx + runLen) === 96) {
          runLen += 1;
        }
        if (runLen === tickCount) {
          closeStart = searchIdx;
          break;
        }
        searchIdx += runLen;
      } else {
        searchIdx += 1;
      }
    }

    if (closeStart === -1) {
      scanIdx += tickCount;
      continue;
    }

    const absFrom = lineFrom + scanIdx;
    const absTo = lineFrom + closeStart + tickCount;
    if (!overlapsProtected(absFrom, absTo, protectedRanges)) {
      codeSpans.push({ from: absFrom, to: absTo });

      const active = selectionTouchesRange(selRanges, absFrom, absTo);
      items.push({
        from: absFrom,
        to: absTo,
        deco: Decoration.mark({ class: 'cm-defterim-inline-code' }),
      });
      if (!active) {
        items.push({
          from: absFrom,
          to: absFrom + tickCount,
          deco: Decoration.replace({}),
          isReplace: true,
        });
        items.push({
          from: absTo - tickCount,
          to: absTo,
          deco: Decoration.replace({}),
          isReplace: true,
        });
      }
    }

    scanIdx = closeStart + tickCount;
  }

  let match: RegExpExecArray | null;

  // 2. Markdown links [label](url) — added to allProtected before emphasis regexes
  const linkSpans: Array<{ from: number; to: number }> = [];
  const linkProtected = protectedRanges.concat(codeSpans);
  const linkRegex = /\[([^\]\n]+)\]\(([^)\s\n]+(?:\([^)\s\n]*\)[^)\s\n]*)*)\)/g;
  while ((match = linkRegex.exec(lineText)) !== null) {
    if (match.index > 0 && lineText[match.index - 1] === '!') continue;
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, linkProtected)) continue;
    linkSpans.push({ from: absFrom, to: absTo });

    const labelFrom = absFrom + 1;
    const labelTo = labelFrom + match[1].length;
    const url = match[2];
    const active = selectionTouchesRange(selRanges, absFrom, absTo);

    items.push({
      from: labelFrom,
      to: labelTo,
      deco: Decoration.mark({
        class: 'cm-defterim-link',
        attributes: {
          'data-href': url,
          title: url,
        },
      }),
    });
    if (!active) {
      items.push({ from: absFrom, to: labelFrom, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: labelTo, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  const allProtected = protectedRanges.concat(codeSpans, linkSpans);
  const boldItalicSpans: Array<{ from: number; to: number }> = [];

  // 3. Bold + Italic ***...***
  const boldItalicRegex = /\*\*\*([^*\n]+?)\*\*\*/g;
  while ((match = boldItalicRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, allProtected)) continue;
    boldItalicSpans.push({ from: absFrom, to: absTo });

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom + 3,
      to: absTo - 3,
      deco: Decoration.mark({ class: 'cm-defterim-bold-italic' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 3, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 3, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  const emphasisProtected = allProtected.concat(boldItalicSpans);

  // 4. Bold **...** and __...__ (with CommonMark word-boundary protection on _)
  const boldAsteriskRegex = /(?<!\*)\*\*(?!\*)([^*\n]+?)(?<!\*)\*\*(?!\*)/g;
  while ((match = boldAsteriskRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, emphasisProtected)) continue;

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom + 2,
      to: absTo - 2,
      deco: Decoration.mark({ class: 'cm-defterim-bold' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 2, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 2, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  const boldUnderscoreRegex = /(?<![\p{L}\p{N}_])__(?!_|\s)([^\n]+?)(?<!\s|_)__(?![\p{L}\p{N}_])/gu;
  while ((match = boldUnderscoreRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, emphasisProtected)) continue;

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom + 2,
      to: absTo - 2,
      deco: Decoration.mark({ class: 'cm-defterim-bold' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 2, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 2, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  // 5. Italic *...* and _..._ (with CommonMark outer word-boundary protection on _ so snake_case inside prose stays untouched while _words with snake_case_ style properly)
  const italicAsteriskRegex = /(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g;
  while ((match = italicAsteriskRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, emphasisProtected)) continue;

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom + 1,
      to: absTo - 1,
      deco: Decoration.mark({ class: 'cm-defterim-italic' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 1, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 1, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  const italicUnderscoreRegex = /(?<![\p{L}\p{N}_])_(?!_|\s)([^\n]+?)(?<!\s|_)_(?![\p{L}\p{N}_])/gu;
  while ((match = italicUnderscoreRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, emphasisProtected)) continue;

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom + 1,
      to: absTo - 1,
      deco: Decoration.mark({ class: 'cm-defterim-italic' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 1, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 1, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  // 6. Strikethrough ~~...~~
  const strikeRegex = /~~([^~\n]+?)~~/g;
  while ((match = strikeRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, allProtected)) continue;

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom + 2,
      to: absTo - 2,
      deco: Decoration.mark({ class: 'cm-defterim-strike' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 2, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 2, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  // 7. Highlight ==...==
  const highlightRegex = /==([^=\n]+?)==/g;
  while ((match = highlightRegex.exec(lineText)) !== null) {
    if (match[1].trim().length === 0) continue;
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, allProtected)) continue;

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom + 2,
      to: absTo - 2,
      deco: Decoration.mark({ class: 'cm-defterim-highlight' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 2, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 2, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  // 8. Underline <u>...</u>
  const underlineRegex = /<u>([^<\n]+?)<\/u>/g;
  while ((match = underlineRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, allProtected)) continue;

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom + 3,
      to: absTo - 4,
      deco: Decoration.mark({ class: 'cm-defterim-underline' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 3, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 4, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }
}

function findContainingRange(
  pos: number,
  ranges: Array<{ from: number; to: number }>,
): { from: number; to: number } | null {
  for (let i = 0; i < ranges.length; i++) {
    if (pos >= ranges[i].from && pos < ranges[i].to) {
      return ranges[i];
    }
  }
  return null;
}

function getListDepth(indent: string): number {
  const spaces = indent.replace(/\t/g, '  ').length;
  return Math.min(2, Math.floor(spaces / 2));
}

function buildVisibleDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const { doc, selection } = state;
  const selRanges = selection.ranges;
  const { spans, fenceRanges, tableRanges } = state.field(mathAnalysisField);

  const items: DecoItem[] = [];
  const protectedInlineRanges: Array<{ from: number; to: number }> = [];
  const multilineDisplayMathRanges: Array<{ from: number; to: number }> = [];

  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const startLine = doc.lineAt(span.from).number;
    const endLine = doc.lineAt(span.to).number;
    if (startLine !== endLine) {
      multilineDisplayMathRanges.push({ from: span.from, to: span.to });
      protectedInlineRanges.push({ from: span.from, to: span.to });
      continue; // Handled by multilineBlockMathField
    }

    const isVisible = view.visibleRanges.some(
      (r) => span.to >= r.from && span.from <= r.to,
    );
    if (!isVisible) continue;

    protectedInlineRanges.push({ from: span.from, to: span.to });

    if (selectionTouchesRange(selRanges, span.from, span.to)) {
      continue;
    }

    items.push({
      from: span.from,
      to: span.to,
      deco: Decoration.replace({
        widget: new LatexWidget(span.source, span.displayMode, span.contentFrom, false),
      }),
      isReplace: true,
    });
  }

  const activeReplacedTables = tableRanges.filter(
    (t) => !selectionTouchesRange(selRanges, t.from, t.to),
  );
  const activeReplacedCodeBlocks = fenceRanges.filter(
    (f) => !selectionTouchesRange(selRanges, f.from, f.to),
  );

  // 2. Line-by-line visible decorations (headings, blockquotes, checkboxes, lists, hr, blank lines, inline syntax)
  const seenLines = new Set<number>();

  for (let rIdx = 0; rIdx < view.visibleRanges.length; rIdx++) {
    const range = view.visibleRanges[rIdx];
    const firstLine = doc.lineAt(range.from).number;
    const lastLine = doc.lineAt(range.to).number;

    for (let lineNo = firstLine; lineNo <= lastLine; lineNo++) {
      if (seenLines.has(lineNo)) continue;
      seenLines.add(lineNo);

      const line = doc.line(lineNo);
      const lineText = line.text;
      const lineActive = selectionTouchesRange(selRanges, line.from, line.to);

      // Skip lines inside tables or code blocks replaced by block widgets
      if (
        isInsideRanges(line.from, activeReplacedTables) ||
        isInsideRanges(line.from, activeReplacedCodeBlocks)
      ) {
        continue;
      }

      const fence = findContainingRange(line.from, fenceRanges);
      if (fence) {
        const openLineNo = doc.lineAt(fence.from).number;
        const closeLineNo = doc.lineAt(Math.max(fence.from, fence.to - 1)).number;
        const isClosingFenceLine =
          lineNo > openLineNo &&
          lineNo === closeLineNo &&
          /^\s*(?:>\s*)*(?:`{3,}|~{3,})\s*$/.test(lineText);

        if (lineNo === openLineNo) {
          const openMatch = lineText.match(/^\s*(?:>\s*)*(?:`{3,}|~{3,})(.*)$/);
          const lang = openMatch ? openMatch[1].trim() : '';
          items.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({ class: 'cm-defterim-codeblock-line cm-defterim-codeblock-open' }),
          });
          if (!lineActive) {
            items.push({
              from: line.from,
              to: line.to,
              deco: Decoration.replace({ widget: new CodeFenceHeaderWidget(lang) }),
              isReplace: true,
            });
          }
        } else if (isClosingFenceLine) {
          items.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({
              class: lineActive
                ? 'cm-defterim-codeblock-line cm-defterim-codeblock-close'
                : 'cm-defterim-codeblock-line cm-defterim-codeblock-close cm-defterim-codeblock-close-collapsed',
            }),
          });
          if (!lineActive) {
            items.push({
              from: line.from,
              to: line.to,
              deco: Decoration.replace({ widget: new CodeFenceFooterWidget() }),
              isReplace: true,
            });
          }
        } else {
          items.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({ class: 'cm-defterim-codeblock-line' }),
          });
        }
        continue;
      }

      // Skip all Markdown decorations inside multiline $$...$$ blocks (including blank lines and raw LaTeX lines when editing)
      const inDisplayMath = multilineDisplayMathRanges.some(
        (m) => line.to >= m.from && line.from <= m.to,
      );
      if (inDisplayMath) {
        continue;
      }

      // Compact blank lines outside code blocks and $$...$$ blocks when cursor is elsewhere
      if (lineText.trim() === '') {
        if (!lineActive) {
          const prevLine = lineNo > 1 ? doc.line(lineNo - 1) : null;
          const prevIsCompactBlank =
            prevLine !== null &&
            prevLine.text.trim() === '' &&
            !isInsideRanges(prevLine.from, fenceRanges) &&
            !multilineDisplayMathRanges.some((m) => prevLine.to >= m.from && prevLine.from <= m.to);
          items.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({
              class: prevIsCompactBlank
                ? 'cm-defterim-blank-line cm-defterim-blank-line-consecutive'
                : 'cm-defterim-blank-line',
            }),
          });
        }
        continue;
      }

      // Headings (# to ######)
      const headingMatch = lineText.match(/^(#{1,6})\s+/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        items.push({
          from: line.from,
          to: line.from,
          deco: Decoration.line({
            class: `cm-defterim-heading cm-defterim-h${level}`,
          }),
        });
        if (!lineActive) {
          items.push({
            from: line.from,
            to: line.from + headingMatch[0].length,
            deco: Decoration.replace({}),
            isReplace: true,
          });
        }
      }

      // Blockquotes (> )
      const quoteMatch = lineText.match(/^(\s{0,3}>\s?)/);
      if (quoteMatch) {
        items.push({
          from: line.from,
          to: line.from,
          deco: Decoration.line({ class: 'cm-defterim-blockquote-line' }),
        });
        if (!lineActive) {
          items.push({
            from: line.from,
            to: line.from + quoteMatch[1].length,
            deco: Decoration.replace({}),
            isReplace: true,
          });
        }
      }

      // Horizontal rules (inline widget replace; skip Setext underlines and table ranges)
      if (
        !isInsideRanges(line.from, tableRanges) &&
        /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(lineText)
      ) {
        let isSetextUnderline = false;
        if (/^\s{0,3}-+\s*$/.test(lineText) && lineNo > 1) {
          const prevLine = doc.line(lineNo - 1);
          const prevTrimmed = prevLine.text.trim();
          if (
            prevTrimmed.length > 0 &&
            !isInsideRanges(prevLine.from, fenceRanges) &&
            !/^\s{0,3}(?:#{1,6}\s|>\s?|[-*+]\s|\d+\.\s|([-*_])(?:\s*\1){2,}\s*$)/.test(prevLine.text)
          ) {
            isSetextUnderline = true;
          }
        }
        if (!isSetextUnderline) {
          items.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({
              class: lineActive ? 'cm-defterim-hr-line is-active' : 'cm-defterim-hr-line',
            }),
          });
          if (!lineActive) {
            items.push({
              from: line.from,
              to: line.to,
              deco: Decoration.replace({ widget: new HrWidget() }),
              isReplace: true,
            });
            continue;
          }
        }
      }

      // Task checkboxes (- [ ] or - [x])
      const taskMatch = lineText.match(/^(\s*)([-*+]\s+)(\[[ xX]\])(?=\s|$)/);
      if (taskMatch) {
        const depth = getListDepth(taskMatch[1]);
        const bracketFrom = line.from + taskMatch[1].length + taskMatch[2].length;
        const bracketTo = bracketFrom + 3;
        const checked = taskMatch[3].toLowerCase() === '[x]';
        items.push({
          from: line.from,
          to: line.from,
          deco: Decoration.line({
            class: `cm-defterim-list-line cm-defterim-task-line cm-defterim-list-depth-${depth}`,
          }),
        });
        if (!lineActive && taskMatch[1].length + taskMatch[2].length > 0) {
          items.push({
            from: line.from,
            to: bracketFrom,
            deco: Decoration.replace({}),
            isReplace: true,
          });
        }
        if (!selectionTouchesRange(selRanges, bracketFrom, bracketTo)) {
          items.push({
            from: bracketFrom,
            to: bracketTo,
            deco: Decoration.replace({
              widget: new CheckboxWidget(checked, bracketFrom),
            }),
            isReplace: true,
          });
        }
      } else {
        // Non-checkbox bullet lists (- , * , + )
        const bulletMatch = lineText.match(/^(\s*)([-*+])(\s+)/);
        if (bulletMatch && !isInsideRanges(line.from, protectedInlineRanges)) {
          const depth = getListDepth(bulletMatch[1]);
          items.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({
              class: `cm-defterim-list-line cm-defterim-list-depth-${depth}`,
            }),
          });
          if (!lineActive) {
            const markerEnd = line.from + bulletMatch[1].length + bulletMatch[2].length;
            items.push({
              from: line.from,
              to: markerEnd,
              deco: Decoration.replace({
                widget: new BulletWidget(depth),
              }),
              isReplace: true,
            });
          }
        } else {
          // Ordered lists (1. , 2. )
          const orderedMatch = lineText.match(/^(\s*)(\d+\.)(\s+)/);
          if (orderedMatch && !isInsideRanges(line.from, protectedInlineRanges)) {
            const depth = getListDepth(orderedMatch[1]);
            items.push({
              from: line.from,
              to: line.from,
              deco: Decoration.line({
                class: `cm-defterim-list-line cm-defterim-ordered-line cm-defterim-list-depth-${depth}`,
              }),
            });
            if (!lineActive) {
              const markerEnd = line.from + orderedMatch[1].length + orderedMatch[2].length;
              items.push({
                from: line.from,
                to: markerEnd,
                deco: Decoration.replace({
                  widget: new OrderedNumberWidget(orderedMatch[2]),
                }),
                isReplace: true,
              });
            }
          }
        }
      }

      // Inline formatting (skipping replaced math spans)
      addInlineSyntaxDecorations(
        lineText,
        line.from,
        selRanges,
        protectedInlineRanges,
        items,
      );
    }
  }

  // Sort strictly by from, then startSide, then to
  items.sort((a, b) => {
    if (a.from !== b.from) return a.from - b.from;
    const sideDiff = a.deco.startSide - b.deco.startSide;
    if (sideDiff !== 0) return sideDiff;
    return a.to - b.to;
  });

  const builder = new RangeSetBuilder<Decoration>();
  let lastReplaceTo = -1;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.isReplace) {
      if (item.from < lastReplaceTo) {
        continue;
      }
      lastReplaceTo = Math.max(lastReplaceTo, item.to);
    }
    builder.add(item.from, item.to, item.deco);
  }

  return builder.finish();
}

const livePreviewViewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildVisibleDecorations(view);
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged) {
        this.decorations = buildVisibleDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  },
);

const livePreviewTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--text-primary)',
    fontSize: 'var(--editor-font-size)',
    fontFamily: 'var(--font-sans)',
    minWidth: '0',
    maxWidth: '100%',
    width: '100%',
    boxSizing: 'border-box',
    overflowX: 'hidden',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-sans)',
    lineHeight: 'var(--editor-line-height)',
    overflowX: 'hidden',
    overflowY: 'visible',
    minWidth: '0',
    maxWidth: '100%',
    width: '100%',
    boxSizing: 'border-box',
  },
  '.cm-content': {
    padding: '0.5rem 0 6rem 0',
    caretColor: 'var(--accent-color)',
    fontFamily: 'var(--font-sans)',
    minWidth: '0',
    maxWidth: '100%',
    width: '100%',
    boxSizing: 'border-box',
  },
  '.cm-line': {
    padding: '1px 2px',
    minWidth: '0',
    maxWidth: '100%',
    boxSizing: 'border-box',
    overflowWrap: 'anywhere',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '&.cm-focused .cm-cursor': {
    borderLeftColor: 'var(--accent-color)',
    borderLeftWidth: '2px',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--accent-soft)',
  },
  '.cm-activeLine': {
    backgroundColor: 'rgba(128, 128, 128, 0.045)',
    borderRadius: '4px',
  },
  '.cm-defterim-blank-line': {
    lineHeight: '0.45',
    fontSize: '0.5em',
    padding: '0 2px !important',
    margin: '0',
  },
  '.cm-defterim-blank-line-consecutive': {
    lineHeight: '0.2',
    fontSize: '0.35em',
  },
  '.cm-defterim-heading': {
    fontWeight: '700',
    lineHeight: '1.35',
    letterSpacing: '-0.015em',
    paddingTop: '0.28em',
    paddingBottom: '0.1em',
  },
  '.cm-defterim-h1': {
    fontSize: '1.7em',
    color: 'var(--heading-1)',
    borderBottom: '1px solid var(--border-subtle)',
  },
  '.cm-defterim-h2': {
    fontSize: '1.38em',
    color: 'var(--heading-2)',
  },
  '.cm-defterim-h3': {
    fontSize: '1.16em',
    color: 'var(--heading-3)',
  },
  '.cm-defterim-h4': {
    fontSize: '1.04em',
    color: 'var(--heading-4)',
    fontStyle: 'italic',
  },
  '.cm-defterim-h5': {
    fontSize: '0.96em',
    color: 'var(--heading-5)',
  },
  '.cm-defterim-h6': {
    fontSize: '0.9em',
    color: 'var(--heading-6)',
    textTransform: 'uppercase',
    letterSpacing: '0.03em',
  },
  '.cm-defterim-blockquote-line': {
    borderLeft: '4px solid var(--accent-color)',
    backgroundColor: 'var(--blockquote-bg)',
    paddingLeft: '0.85rem',
    color: 'var(--text-secondary)',
  },
  '.cm-defterim-codeblock-line': {
    fontFamily: 'var(--font-mono)',
    fontSize: '0.9em',
    backgroundColor: 'var(--code-bg)',
    borderLeft: '3px solid var(--border-strong)',
    borderRight: '1px solid var(--border-subtle)',
    paddingLeft: '0.75rem',
    paddingRight: '0.75rem',
  },
  '.cm-defterim-codeblock-open': {
    borderTop: '1px solid var(--border-subtle)',
    borderTopLeftRadius: '6px',
    borderTopRightRadius: '6px',
    paddingTop: '0.25rem',
  },
  '.cm-defterim-codeblock-close': {
    borderBottom: '1px solid var(--border-subtle)',
    borderBottomLeftRadius: '6px',
    borderBottomRightRadius: '6px',
    paddingBottom: '0.15rem',
  },
  '.cm-defterim-codeblock-close-collapsed': {
    lineHeight: '0.35',
    fontSize: '0.45em',
  },
  '.cm-defterim-code-lang-badge': {
    display: 'inline-block',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.74em',
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    color: 'var(--text-muted)',
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-subtle)',
    borderRadius: '4px',
    padding: '0.02em 0.45em',
    userSelect: 'none',
  },
  '.cm-defterim-code-close-mark': {
    display: 'inline-block',
    width: '1px',
    height: '1px',
  },
  '.cm-defterim-inline-code': {
    fontFamily: 'var(--font-mono)',
    fontSize: '0.88em',
    color: 'var(--inline-code-color)',
    backgroundColor: 'var(--code-bg)',
    padding: '0.1em 0.32em',
    borderRadius: '4px',
  },
  '.cm-defterim-link': {
    color: 'var(--link-color)',
    textDecoration: 'underline',
    textUnderlineOffset: '2px',
    cursor: 'pointer',
  },
  '.cm-defterim-bold-italic': {
    fontWeight: '700',
    fontStyle: 'italic',
  },
  '.cm-defterim-bold': {
    fontWeight: '700',
  },
  '.cm-defterim-italic': {
    fontStyle: 'italic',
  },
  '.cm-defterim-strike': {
    textDecoration: 'line-through',
    opacity: '0.75',
  },
  '.cm-defterim-highlight': {
    backgroundColor: 'var(--highlight-bg)',
    borderRadius: '3px',
    padding: '0.02em 0.16em',
  },
  '.cm-defterim-underline': {
    textDecoration: 'underline',
    textUnderlineOffset: '3px',
  },
  '.cm-defterim-hr-line': {
    paddingTop: '0.15em',
    paddingBottom: '0.15em',
  },
  '.cm-defterim-hr-line.is-active': {
    borderBottom: '1px dashed var(--border-strong)',
    color: 'var(--text-muted)',
  },
  '.cm-defterim-hr-widget': {
    display: 'inline-block',
    width: '100%',
    height: '0',
    borderTop: '1.5px solid var(--border-strong)',
    verticalAlign: 'middle',
    margin: '0.2em 0',
  },
  '.cm-defterim-checkbox-wrap': {
    display: 'inline-flex',
    alignItems: 'center',
    verticalAlign: 'middle',
    marginRight: '0.25rem',
  },
  '.cm-defterim-checkbox': {
    width: '15px',
    height: '15px',
    accentColor: 'var(--accent-color)',
    cursor: 'pointer',
    margin: '0',
  },
  '.cm-defterim-bullet': {
    display: 'inline-block',
    color: 'var(--accent-color)',
    fontWeight: '700',
    fontSize: '1.08em',
    width: '0.95em',
    textAlign: 'center',
    userSelect: 'none',
  },
  '.cm-defterim-bullet-d1': {
    color: 'var(--heading-2)',
  },
  '.cm-defterim-bullet-d2': {
    color: 'var(--heading-3)',
    fontSize: '0.92em',
  },
  '.cm-defterim-ordered-num': {
    display: 'inline-block',
    color: 'var(--heading-2)',
    fontWeight: '700',
    fontSize: '0.9em',
    minWidth: '1.3em',
    padding: '0 0.16em',
    borderRadius: '4px',
    backgroundColor: 'var(--accent-soft)',
    textAlign: 'center',
    userSelect: 'none',
  },
  '.cm-defterim-list-line': {
    paddingLeft: '1.45em !important',
    textIndent: '-1.25em',
  },
  '.cm-defterim-list-depth-1': {
    paddingLeft: '2.55em !important',
    textIndent: '-1.25em',
  },
  '.cm-defterim-list-depth-2': {
    paddingLeft: '3.65em !important',
    textIndent: '-1.25em',
  },
  '.cm-defterim-ordered-line': {
    paddingLeft: '1.85em !important',
    textIndent: '-1.65em',
  },
  '.cm-defterim-ordered-line.cm-defterim-list-depth-1': {
    paddingLeft: '2.95em !important',
    textIndent: '-1.65em',
  },
  '.cm-defterim-ordered-line.cm-defterim-list-depth-2': {
    paddingLeft: '4.05em !important',
    textIndent: '-1.65em',
  },
  '.defterim-live-table-widget': {
    display: 'block',
    margin: '0.2rem 0',
    padding: '0.15rem 0.25rem',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid transparent',
    cursor: 'pointer',
    overflowX: 'auto',
    minWidth: '0',
    width: '100%',
    maxWidth: '100%',
    boxSizing: 'border-box',
    WebkitOverflowScrolling: 'touch',
    transition: 'border-color var(--transition-fast), background-color var(--transition-fast)',
  },
  '.defterim-live-table-widget:hover': {
    borderColor: 'var(--border-strong)',
    backgroundColor: 'rgba(128, 128, 128, 0.03)',
  },
  '.defterim-live-table-widget table': {
    margin: '0.1em 0',
  },
});

const livePreviewLinkHandler = EditorView.domEventHandlers({
  click(event) {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const linkEl = target?.closest('.cm-defterim-link');
    if (!linkEl) return false;
    const href = linkEl.getAttribute('data-href') ?? '';
    if (!/^https?:\/\//i.test(href)) return false;

    const isTouchDevice =
      (typeof window !== 'undefined' &&
        window.matchMedia?.('(pointer: coarse)').matches) ||
      (typeof navigator !== 'undefined' &&
        navigator.maxTouchPoints > 0 &&
        window.innerWidth <= 900);

    if (event.ctrlKey || event.metaKey || isTouchDevice) {
      event.preventDefault();
      window.open(href, '_blank', 'noopener,noreferrer');
      return true;
    }
    return false;
  },
});

export function livePreviewExtension(): Extension {
  return [
    mathAnalysisField,
    multilineBlockMathField,
    multilineTableField,
    multilineCodeBlockField,
    livePreviewViewPlugin,
    livePreviewLinkHandler,
    livePreviewTheme,
  ];
}
