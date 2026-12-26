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
}

const mathAnalysisField = StateField.define<MathAnalysis>({
  create(state) {
    const text = state.doc.toString();
    return {
      spans: findMathSpans(text),
      fenceRanges: findFencedCodeRanges(text),
    };
  },
  update(value, tr) {
    if (!tr.docChanged) {
      return value;
    }
    const text = tr.newDoc.toString();
    return {
      spans: findMathSpans(text),
      fenceRanges: findFencedCodeRanges(text),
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
  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-defterim-bullet';
    span.textContent = '•';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent(): boolean {
    return false;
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
  const { fenceRanges } = state.field(mathAnalysisField);
  const tables = findMarkdownTableRanges(state.doc, fenceRanges);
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
  // 1. Inline code spans `...`
  const codeSpans: Array<{ from: number; to: number }> = [];
  const codeRegex = /`([^`\n]+)`/g;
  let match: RegExpExecArray | null;
  while ((match = codeRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, protectedRanges)) continue;
    codeSpans.push({ from: absFrom, to: absTo });

    const active = selectionTouchesRange(selRanges, absFrom, absTo);
    items.push({
      from: absFrom,
      to: absTo,
      deco: Decoration.mark({ class: 'cm-defterim-inline-code' }),
    });
    if (!active) {
      items.push({ from: absFrom, to: absFrom + 1, deco: Decoration.replace({}), isReplace: true });
      items.push({ from: absTo - 1, to: absTo, deco: Decoration.replace({}), isReplace: true });
    }
  }

  const allProtected = protectedRanges.concat(codeSpans);

  // 2. Bold **...**
  const boldRegex = /\*\*([^*\n]+?)\*\*/g;
  while ((match = boldRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, allProtected)) continue;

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

  // 3. Italic *...* (single asterisk only)
  const italicRegex = /(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g;
  while ((match = italicRegex.exec(lineText)) !== null) {
    const absFrom = lineFrom + match.index;
    const absTo = absFrom + match[0].length;
    if (overlapsProtected(absFrom, absTo, allProtected)) continue;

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

  // 4. Strikethrough ~~...~~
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

  // 5. Underline <u>...</u>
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

function buildVisibleDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const { doc, selection } = state;
  const selRanges = selection.ranges;
  const { spans, fenceRanges } = state.field(mathAnalysisField);

  const items: DecoItem[] = [];
  const protectedInlineRanges: Array<{ from: number; to: number }> = [];

  // 1. Single-line math spans inside visibleRanges
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const startLine = doc.lineAt(span.from).number;
    const endLine = doc.lineAt(span.to).number;
    if (startLine !== endLine) continue; // Handled by multilineBlockMathField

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

  // 2. Line-by-line visible decorations (headings, blockquotes, checkboxes, inline syntax)
  const seenLines = new Set<number>();

  for (let rIdx = 0; rIdx < view.visibleRanges.length; rIdx++) {
    const range = view.visibleRanges[rIdx];
    const firstLine = doc.lineAt(range.from).number;
    const lastLine = doc.lineAt(range.to).number;

    for (let lineNo = firstLine; lineNo <= lastLine; lineNo++) {
      if (seenLines.has(lineNo)) continue;
      seenLines.add(lineNo);

      const line = doc.line(lineNo);
      const inFence = isInsideRanges(line.from, fenceRanges);
      if (inFence) {
        items.push({
          from: line.from,
          to: line.from,
          deco: Decoration.line({ class: 'cm-defterim-codeblock-line' }),
        });
        continue;
      }

      const lineText = line.text;
      const lineActive = selectionTouchesRange(selRanges, line.from, line.to);

      // Headings (# to ####)
      const headingMatch = lineText.match(/^(#{1,4})\s+/);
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

      // Horizontal rules
      if (/^\s{0,3}(?:[-*_])\s*(?:[-*_])\s*(?:[-*_])[\s\-*_]*$/.test(lineText) &&
        /^(\s{0,3})([-*_])(?:\s*\2){2,}\s*$/.test(lineText)) {
        items.push({
          from: line.from,
          to: line.from,
          deco: Decoration.line({ class: 'cm-defterim-hr-line' }),
        });
      }

      // Task checkboxes (- [ ] or - [x])
      const taskMatch = lineText.match(/^(\s*[-*+]\s+)(\[[ xX]\])(?=\s|$)/);
      if (taskMatch) {
        const bracketFrom = line.from + taskMatch[1].length;
        const bracketTo = bracketFrom + 3;
        const checked = taskMatch[2].toLowerCase() === '[x]';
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
          items.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({ class: 'cm-defterim-list-line' }),
          });
          if (!lineActive) {
            const markerFrom = line.from + bulletMatch[1].length;
            const markerTo = markerFrom + bulletMatch[2].length;
            items.push({
              from: markerFrom,
              to: markerTo,
              deco: Decoration.replace({
                widget: new BulletWidget(),
              }),
              isReplace: true,
            });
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
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-sans)',
    lineHeight: 'var(--editor-line-height)',
    overflow: 'visible',
  },
  '.cm-content': {
    padding: '0.5rem 0 6rem 0',
    caretColor: 'var(--accent-color)',
    fontFamily: 'var(--font-sans)',
  },
  '.cm-line': {
    padding: '1px 2px',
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
  '.cm-defterim-heading': {
    fontWeight: '700',
    lineHeight: '1.35',
    letterSpacing: '-0.015em',
    paddingTop: '0.35em',
    paddingBottom: '0.15em',
  },
  '.cm-defterim-h1': {
    fontSize: '1.75em',
    color: 'var(--heading-1)',
    borderBottom: '1px solid var(--border-subtle)',
  },
  '.cm-defterim-h2': {
    fontSize: '1.4em',
    color: 'var(--heading-2)',
  },
  '.cm-defterim-h3': {
    fontSize: '1.18em',
    color: 'var(--heading-3)',
  },
  '.cm-defterim-h4': {
    fontSize: '1.04em',
    color: 'var(--heading-4)',
    fontStyle: 'italic',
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
    paddingLeft: '0.75rem',
    paddingRight: '0.75rem',
  },
  '.cm-defterim-inline-code': {
    fontFamily: 'var(--font-mono)',
    fontSize: '0.88em',
    backgroundColor: 'var(--code-bg)',
    padding: '0.1em 0.32em',
    borderRadius: '4px',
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
  '.cm-defterim-underline': {
    textDecoration: 'underline',
    textUnderlineOffset: '3px',
  },
  '.cm-defterim-hr-line': {
    borderBottom: '1px solid var(--border-strong)',
    opacity: '0.6',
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
    fontSize: '1.05em',
    width: '0.85em',
    textAlign: 'center',
    userSelect: 'none',
  },
  '.cm-defterim-list-line': {
    paddingLeft: '0.35rem',
  },
  '.defterim-live-table-widget': {
    display: 'block',
    margin: '0.6rem 0',
    padding: '0.2rem 0.25rem',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid transparent',
    cursor: 'pointer',
    transition: 'border-color var(--transition-fast), background-color var(--transition-fast)',
  },
  '.defterim-live-table-widget:hover': {
    borderColor: 'var(--border-strong)',
    backgroundColor: 'rgba(128, 128, 128, 0.03)',
  },
  '.defterim-live-table-widget table': {
    margin: '0.25em 0',
  },
});

export function livePreviewExtension(): Extension {
  return [
    mathAnalysisField,
    multilineBlockMathField,
    multilineTableField,
    livePreviewViewPlugin,
    livePreviewTheme,
  ];
}
