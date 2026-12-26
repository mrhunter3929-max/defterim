import { redo, undo } from '@codemirror/commands';
import { EditorSelection, type ChangeSpec, type Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { findFencedCodeRanges, findMathSpans } from './latexEngine';
import { cleanMarkdownSpacing } from './smartPaste';

export function applyWrapSyntax(
  view: EditorView,
  before: string,
  after: string = before,
  placeholder = 'metin',
): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const selected = state.sliceDoc(sel.from, sel.to);

  // Case 1: Selected text itself includes the wrapper
  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    const inner = selected.slice(before.length, selected.length - after.length);
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: inner },
      selection: EditorSelection.range(sel.from, sel.from + inner.length),
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  // Case 2: Wrapper immediately surrounds the selection
  const outerFrom = sel.from - before.length;
  const outerTo = sel.to + after.length;
  if (
    outerFrom >= 0 &&
    outerTo <= state.doc.length &&
    state.sliceDoc(outerFrom, sel.from) === before &&
    state.sliceDoc(sel.to, outerTo) === after
  ) {
    view.dispatch({
      changes: { from: outerFrom, to: outerTo, insert: selected },
      selection: EditorSelection.range(outerFrom, outerFrom + selected.length),
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  // Case 3: Wrap selection or insert placeholder
  const inner = selected.length > 0 ? selected : placeholder;
  const insertText = `${before}${inner}${after}`;
  const innerStart = sel.from + before.length;
  const innerEnd = innerStart + inner.length;

  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: insertText },
    selection: EditorSelection.range(innerStart, innerEnd),
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

function getSelectedLineNumbers(view: EditorView): number[] {
  const { state } = view;
  const sel = state.selection.main;
  const startLine = state.doc.lineAt(sel.from).number;
  const endPos = sel.to > sel.from && state.doc.lineAt(sel.to).from === sel.to ? sel.to - 1 : sel.to;
  const endLine = state.doc.lineAt(Math.max(sel.from, endPos)).number;
  const numbers: number[] = [];
  for (let n = startLine; n <= endLine; n++) {
    numbers.push(n);
  }
  return numbers;
}

export function toggleHeading(view: EditorView, level: 1 | 2 | 3 | 4): boolean {
  const lineNumbers = getSelectedLineNumbers(view);
  const { doc } = view.state;
  const targetPrefix = `${'#'.repeat(level)} `;
  const headingRegex = /^#{1,6}\s+/;

  const allHaveLevel = lineNumbers.every((n) => doc.line(n).text.startsWith(targetPrefix));
  const changes: ChangeSpec[] = [];

  for (const n of lineNumbers) {
    const line = doc.line(n);
    const existing = line.text.match(headingRegex);
    if (allHaveLevel) {
      if (existing) {
        changes.push({ from: line.from, to: line.from + existing[0].length, insert: '' });
      }
    } else if (existing) {
      changes.push({
        from: line.from,
        to: line.from + existing[0].length,
        insert: targetPrefix,
      });
    } else {
      changes.push({ from: line.from, to: line.from, insert: targetPrefix });
    }
  }

  view.dispatch({ changes, scrollIntoView: true });
  view.focus();
  return true;
}

export function toggleBold(view: EditorView): boolean {
  return applyWrapSyntax(view, '**', '**', 'kalın metin');
}

export function toggleItalic(view: EditorView): boolean {
  return applyWrapSyntax(view, '*', '*', 'italik metin');
}

export function toggleUnderline(view: EditorView): boolean {
  return applyWrapSyntax(view, '<u>', '</u>', 'altı çizili');
}

export function toggleStrike(view: EditorView): boolean {
  return applyWrapSyntax(view, '~~', '~~', 'üstü çizili');
}

function toggleLineListMode(
  view: EditorView,
  mode: 'bullet' | 'ordered' | 'checklist' | 'quote',
): boolean {
  const lineNumbers = getSelectedLineNumbers(view);
  const { doc } = view.state;

  const checkMatch = (text: string): boolean => {
    switch (mode) {
      case 'bullet':
        return /^\s*[-*+]\s+(?!\[[ xX]\])/.test(text);
      case 'ordered':
        return /^\s*\d+\.\s+/.test(text);
      case 'checklist':
        return /^\s*[-*+]\s+\[[ xX]\]\s+/.test(text);
      case 'quote':
        return /^\s*>\s?/.test(text);
    }
  };

  const nonEmptyLines = lineNumbers.filter((n) => doc.line(n).text.trim().length > 0);
  const targets = nonEmptyLines.length > 0 ? nonEmptyLines : lineNumbers;
  const allMatch = targets.every((n) => checkMatch(doc.line(n).text));

  const changes: ChangeSpec[] = [];
  let orderCounter = 1;

  for (const n of lineNumbers) {
    const line = doc.line(n);
    const text = line.text;

    if (allMatch) {
      if (mode === 'quote') {
        const m = text.match(/^(\s*>\s?)/);
        if (m) changes.push({ from: line.from, to: line.from + m[1].length, insert: '' });
      } else if (mode === 'checklist') {
        const m = text.match(/^(\s*[-*+]\s+\[[ xX]\]\s+)/);
        if (m) changes.push({ from: line.from, to: line.from + m[1].length, insert: '' });
      } else if (mode === 'ordered') {
        const m = text.match(/^(\s*\d+\.\s+)/);
        if (m) changes.push({ from: line.from, to: line.from + m[1].length, insert: '' });
      } else {
        const m = text.match(/^(\s*[-*+]\s+)/);
        if (m) changes.push({ from: line.from, to: line.from + m[1].length, insert: '' });
      }
      continue;
    }

    if (lineNumbers.length > 1 && text.trim().length === 0) {
      continue;
    }

    const indent = text.match(/^(\s*)/)?.[1] ?? '';
    let prefixToStrip = 0;

    if (mode === 'quote') {
      if (!/^\s*>\s?/.test(text)) {
        changes.push({ from: line.from, to: line.from, insert: '> ' });
      }
      continue;
    }

    const existingList = text.match(/^(\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+))/);
    if (existingList) {
      prefixToStrip = existingList[1].length;
    }

    const newPrefix =
      mode === 'bullet'
        ? `${indent}- `
        : mode === 'checklist'
          ? `${indent}- [ ] `
          : `${indent}${orderCounter++}. `;

    changes.push({
      from: line.from,
      to: line.from + (prefixToStrip > 0 ? prefixToStrip : indent.length),
      insert: newPrefix,
    });
  }

  view.dispatch({ changes, scrollIntoView: true });
  view.focus();
  return true;
}

export function toggleBulletList(view: EditorView): boolean {
  return toggleLineListMode(view, 'bullet');
}

export function toggleOrderedList(view: EditorView): boolean {
  return toggleLineListMode(view, 'ordered');
}

export function toggleChecklist(view: EditorView): boolean {
  return toggleLineListMode(view, 'checklist');
}

export function toggleBlockquote(view: EditorView): boolean {
  return toggleLineListMode(view, 'quote');
}

export function insertCodeBlock(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const selected = state.sliceDoc(sel.from, sel.to);
  const inner = selected.length > 0 ? selected : 'kod veya diyagram';
  const needsLeadingNewline = sel.from > 0 && state.sliceDoc(sel.from - 1, sel.from) !== '\n';
  const prefix = `${needsLeadingNewline ? '\n' : ''}\`\`\`\n`;
  const suffix = `\n\`\`\`\n`;
  const insertText = `${prefix}${inner}${suffix}`;
  const innerStart = sel.from + prefix.length;

  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: insertText },
    selection: EditorSelection.range(innerStart, innerStart + inner.length),
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function insertTable(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const needsLeadingNewline = sel.from > 0 && state.sliceDoc(sel.from - 1, sel.from) !== '\n';
  const tableTemplate = [
    '| Başlık 1 | Başlık 2 | Değer |',
    '| --- | --- | ---: |',
    '| Kalem A | Açıklama | 100 |',
    '| Kalem B | Açıklama | 200 |',
  ].join('\n');

  const insertText = `${needsLeadingNewline ? '\n\n' : ''}${tableTemplate}\n`;
  const cursorPos = sel.from + (needsLeadingNewline ? 2 : 0) + 2;

  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: insertText },
    selection: { anchor: cursorPos },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function insertInlineMath(view: EditorView): boolean {
  return applyWrapSyntax(view, '$', '$', '\\text{formül}');
}

export function insertBlockMath(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const selected = state.sliceDoc(sel.from, sel.to);
  const inner = selected.length > 0 ? selected : '\\text{Formül} = \\frac{\\text{Pay}}{\\text{Payda}}';
  const needsLeadingNewline = sel.from > 0 && state.sliceDoc(sel.from - 1, sel.from) !== '\n';
  const prefix = `${needsLeadingNewline ? '\n' : ''}$$\n`;
  const suffix = `\n$$\n`;
  const insertText = `${prefix}${inner}${suffix}`;
  const innerStart = sel.from + prefix.length;

  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: insertText },
    selection: EditorSelection.range(innerStart, innerStart + inner.length),
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function insertLatexSnippet(view: EditorView, snippet: string): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const isBlock = snippet.startsWith('$$');
  const needsLeadingNewline =
    isBlock && sel.from > 0 && state.sliceDoc(sel.from - 1, sel.from) !== '\n';
  const insertText = `${needsLeadingNewline ? '\n' : ''}${snippet}${isBlock ? '\n' : ''}`;

  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: insertText },
    selection: { anchor: sel.from + insertText.length },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function undoCmd(view: EditorView): boolean {
  const ok = undo(view);
  view.focus();
  return ok;
}

export function redoCmd(view: EditorView): boolean {
  const ok = redo(view);
  view.focus();
  return ok;
}

export function formatDocumentOrSelection(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const hasSelection = sel.to > sel.from;
  const from = hasSelection ? sel.from : 0;
  const to = hasSelection ? sel.to : state.doc.length;
  const original = state.sliceDoc(from, to);
  const cleaned = cleanMarkdownSpacing(original);

  if (cleaned === original) {
    view.focus();
    return false;
  }

  view.dispatch({
    changes: { from, to, insert: cleaned },
    scrollIntoView: true,
    userEvent: 'input.format',
  });
  view.focus();
  return true;
}

const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;
const ATX_HEADING_RE = /^\s{0,3}#{1,6}\s+/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE_RE = /^\s{0,3}>/;
const LIST_ITEM_RE = /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/;
const INDENTED_CONTINUATION_RE = /^(?: {2,}|\t+)\S/;

function isLineInsideRanges(
  lineFrom: number,
  ranges: Array<{ from: number; to: number }>,
): boolean {
  for (let i = 0; i < ranges.length; i++) {
    if (lineFrom >= ranges[i].from && lineFrom < ranges[i].to) {
      return true;
    }
  }
  return false;
}

function findTableBlockRanges(
  doc: Text,
  fenceRanges: Array<{ from: number; to: number }>,
): Array<{ startLine: number; endLine: number; from: number; to: number }> {
  const tables: Array<{ startLine: number; endLine: number; from: number; to: number }> = [];
  let lineNo = 1;

  while (lineNo < doc.lines) {
    const headerLine = doc.line(lineNo);
    if (
      isLineInsideRanges(headerLine.from, fenceRanges) ||
      !headerLine.text.includes('|') ||
      headerLine.text.trim().length === 0
    ) {
      lineNo += 1;
      continue;
    }

    const sepLine = doc.line(lineNo + 1);
    if (
      isLineInsideRanges(sepLine.from, fenceRanges) ||
      !TABLE_SEPARATOR_RE.test(sepLine.text)
    ) {
      lineNo += 1;
      continue;
    }

    let endLineNo = lineNo + 1;
    while (endLineNo < doc.lines) {
      const nextLine = doc.line(endLineNo + 1);
      if (
        isLineInsideRanges(nextLine.from, fenceRanges) ||
        nextLine.text.trim().length === 0 ||
        !nextLine.text.includes('|')
      ) {
        break;
      }
      endLineNo += 1;
    }

    tables.push({
      startLine: lineNo,
      endLine: endLineNo,
      from: headerLine.from,
      to: doc.line(endLineNo).to,
    });
    lineNo = endLineNo + 1;
  }

  return tables;
}

type LineKind = 'blank' | 'heading' | 'hr' | 'quote' | 'list' | 'indented' | 'plain';

function classifyNonSpecialLine(text: string): LineKind {
  if (text.trim().length === 0) return 'blank';
  if (ATX_HEADING_RE.test(text)) return 'heading';
  if (HR_RE.test(text)) return 'hr';
  if (QUOTE_RE.test(text)) return 'quote';
  if (LIST_ITEM_RE.test(text)) return 'list';
  if (INDENTED_CONTINUATION_RE.test(text)) return 'indented';
  return 'plain';
}

function resolveActiveBlockRange(
  doc: Text,
  cursorPos: number,
): { from: number; to: number } | null {
  const fullText = doc.toString();
  const curLine = doc.lineAt(cursorPos);
  const fenceRanges = findFencedCodeRanges(fullText);

  // 1. Fenced code block (including internal blank lines)
  for (let i = 0; i < fenceRanges.length; i++) {
    const fence = fenceRanges[i];
    const openLine = doc.lineAt(fence.from).number;
    const endOffset =
      fence.to > fence.from && fullText.charCodeAt(fence.to - 1) === 10
        ? fence.to - 1
        : fence.to;
    const closeLine =
      fence.to === fullText.length ? doc.lines : doc.lineAt(Math.max(fence.from, endOffset)).number;
    if (curLine.number >= openLine && curLine.number <= closeLine) {
      return {
        from: doc.line(openLine).from,
        to: doc.line(closeLine).to,
      };
    }
  }

  // 2. Display math block $$...$$ (including internal blank lines)
  const mathSpans = findMathSpans(fullText);
  const mathLineRanges: Array<{ from: number; to: number }> = [];
  for (let i = 0; i < mathSpans.length; i++) {
    const span = mathSpans[i];
    if (!span.displayMode) continue;
    const startLine = doc.lineAt(span.from).number;
    const endLine = doc.lineAt(span.to).number;
    const blockFrom = doc.line(startLine).from;
    const blockTo = doc.line(endLine).to;
    const spanLineText = doc.line(startLine).text.trim();
    if (startLine < endLine || (spanLineText.startsWith('$$') && spanLineText.endsWith('$$'))) {
      mathLineRanges.push({ from: blockFrom, to: blockTo + 1 });
      if (curLine.number >= startLine && curLine.number <= endLine) {
        return { from: blockFrom, to: blockTo };
      }
    }
  }

  // 3. Markdown table
  const tableBlocks = findTableBlockRanges(doc, fenceRanges);
  const tableLineRanges = tableBlocks.map((t) => ({ from: t.from, to: t.to + 1 }));
  for (let i = 0; i < tableBlocks.length; i++) {
    const t = tableBlocks[i];
    if (curLine.number >= t.startLine && curLine.number <= t.endLine) {
      return { from: t.from, to: t.to };
    }
  }

  const isSpecialLine = (lineNo: number): boolean => {
    const lineFrom = doc.line(lineNo).from;
    return (
      isLineInsideRanges(lineFrom, fenceRanges) ||
      isLineInsideRanges(lineFrom, mathLineRanges) ||
      isLineInsideRanges(lineFrom, tableLineRanges)
    );
  };

  const curKind = classifyNonSpecialLine(curLine.text);

  // Empty line outside any special block -> caller proceeds directly to full note
  if (curKind === 'blank') {
    return null;
  }

  // 4. Single-line Heading or Horizontal Rule
  if (curKind === 'heading' || curKind === 'hr') {
    return { from: curLine.from, to: curLine.to };
  }

  // 5. Contiguous Blockquote
  if (curKind === 'quote') {
    let startLine = curLine.number;
    while (
      startLine > 1 &&
      !isSpecialLine(startLine - 1) &&
      classifyNonSpecialLine(doc.line(startLine - 1).text) === 'quote'
    ) {
      startLine -= 1;
    }
    let endLine = curLine.number;
    while (
      endLine < doc.lines &&
      !isSpecialLine(endLine + 1) &&
      classifyNonSpecialLine(doc.line(endLine + 1).text) === 'quote'
    ) {
      endLine += 1;
    }
    return {
      from: doc.line(startLine).from,
      to: doc.line(endLine).to,
    };
  }

  // 6. Contiguous List block (including nested items & indented continuations)
  if (curKind === 'list' || curKind === 'indented') {
    let startLine = curLine.number;
    let hasListItem = curKind === 'list';

    while (startLine > 1 && !isSpecialLine(startLine - 1)) {
      const k = classifyNonSpecialLine(doc.line(startLine - 1).text);
      if (k === 'list') {
        hasListItem = true;
        startLine -= 1;
      } else if (k === 'indented') {
        startLine -= 1;
      } else {
        break;
      }
    }

    let endLine = curLine.number;
    while (endLine < doc.lines && !isSpecialLine(endLine + 1)) {
      const k = classifyNonSpecialLine(doc.line(endLine + 1).text);
      if (k === 'list') {
        hasListItem = true;
        endLine += 1;
      } else if (k === 'indented' && hasListItem) {
        endLine += 1;
      } else {
        break;
      }
    }

    if (hasListItem) {
      return {
        from: doc.line(startLine).from,
        to: doc.line(endLine).to,
      };
    }
  }

  // 7. Contiguous plain-text paragraph
  const isPlainLike = (lineNo: number): boolean => {
    if (isSpecialLine(lineNo)) return false;
    const k = classifyNonSpecialLine(doc.line(lineNo).text);
    return k === 'plain' || k === 'indented';
  };

  let startLine = curLine.number;
  while (startLine > 1 && isPlainLike(startLine - 1)) {
    startLine -= 1;
  }

  let endLine = curLine.number;
  while (endLine < doc.lines && isPlainLike(endLine + 1)) {
    endLine += 1;
  }

  return {
    from: doc.line(startLine).from,
    to: doc.line(endLine).to,
  };
}

export function oneNoteSelectAll(view: EditorView): boolean {
  const { doc, selection } = view.state;
  const sel = selection.main;

  if (doc.length === 0) {
    return true;
  }

  if (sel.from === 0 && sel.to === doc.length) {
    return true;
  }

  const block = resolveActiveBlockRange(doc, sel.from);

  // Stage 2: on empty line outside block, or active block is already selected/exceeded -> select entire note
  if (
    !block ||
    (sel.from <= block.from && sel.to >= block.to) ||
    sel.from < block.from ||
    sel.to > block.to
  ) {
    view.dispatch({
      selection: EditorSelection.range(0, doc.length),
      scrollIntoView: false,
    });
    return true;
  }

  // Stage 1: select active paragraph/block
  view.dispatch({
    selection: EditorSelection.range(block.from, block.to),
    scrollIntoView: false,
  });
  return true;
}
