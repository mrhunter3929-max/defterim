import { redo, undo } from '@codemirror/commands';
import { EditorSelection, type ChangeSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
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

export function oneNoteSelectAll(view: EditorView): boolean {
  const { doc, selection } = view.state;
  const sel = selection.main;

  if (doc.length === 0) {
    return true;
  }

  if (sel.from === 0 && sel.to === doc.length) {
    return true;
  }

  const curLine = doc.lineAt(sel.from);
  const lineFrom = curLine.from;
  const lineTo = curLine.to;

  // 1st press: select current line
  if (
    curLine.text.length > 0 &&
    (sel.from > lineFrom || sel.to < lineTo) &&
    sel.to <= lineTo
  ) {
    view.dispatch({
      selection: EditorSelection.range(lineFrom, lineTo),
      scrollIntoView: false,
    });
    return true;
  }

  // 2nd press: select contiguous non-empty block around current line
  let startLineNum = curLine.number;
  while (startLineNum > 1 && doc.line(startLineNum - 1).text.trim().length > 0) {
    startLineNum -= 1;
  }

  let endLineNum = curLine.number;
  while (endLineNum < doc.lines && doc.line(endLineNum + 1).text.trim().length > 0) {
    endLineNum += 1;
  }

  const blockFrom = doc.line(startLineNum).from;
  const blockTo = doc.line(endLineNum).to;

  if (
    (blockFrom < sel.from || blockTo > sel.to) &&
    (blockFrom > 0 || blockTo < doc.length)
  ) {
    view.dispatch({
      selection: EditorSelection.range(blockFrom, blockTo),
      scrollIntoView: false,
    });
    return true;
  }

  // 3rd press: select entire note
  view.dispatch({
    selection: EditorSelection.range(0, doc.length),
    scrollIntoView: false,
  });
  return true;
}
