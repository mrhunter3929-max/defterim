import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { oneNoteSelectAll } from '../../src/editor/editorCommands';

function createTestView(doc: string, cursorPos: number): EditorView {
  const parent = document.createElement('div');
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursorPos),
  });
  return new EditorView({ state, parent });
}

function getSelectedText(view: EditorView): string {
  const { from, to } = view.state.selection.main;
  return view.state.sliceDoc(from, to);
}

describe('oneNoteSelectAll (2-stage OneNote selection)', () => {
  it('progressively selects contiguous multi-line paragraph -> full note -> stays full note', () => {
    const doc = [
      '# Başlık',
      '',
      'Birinci satır',
      'İkinci satır',
      'Üçüncü satır',
      '',
      'Son paragraf',
    ].join('\n');

    const line2Start = doc.indexOf('İkinci satır');
    const view = createTestView(doc, line2Start + 3);

    // Stage 1: entire contiguous paragraph block
    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe('Birinci satır\nİkinci satır\nÜçüncü satır');

    // Stage 2: entire note
    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(doc);

    // Idempotent at full note
    expect(oneNoteSelectAll(view)).toBe(true);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(doc.length);

    view.destroy();
  });

  it('selects standalone single-line paragraph then full note', () => {
    const doc = ['# Başlık', '', 'Tek satır paragraf', '', 'Bitiş'].join('\n');
    const pos = doc.indexOf('Tek satır paragraf') + 4;
    const view = createTestView(doc, pos);

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe('Tek satır paragraf');

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(doc);

    view.destroy();
  });

  it('selects fenced code block including internal blank lines in Stage 1', () => {
    const codeBlock = [
      '```python',
      'def topla(a, b):',
      '',
      '    return a + b',
      '```',
    ].join('\n');
    const doc = ['Giriş paragrafı', '', codeBlock, '', 'Sonuç'].join('\n');

    // Cursor inside the internal blank line of the fenced code block
    const blankInsideCode = doc.indexOf('def topla(a, b):') + 'def topla(a, b):'.length + 1;
    const view = createTestView(doc, blankInsideCode);

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(codeBlock);

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(doc);

    view.destroy();
  });

  it('selects multiline $$...$$ math block including internal blank lines in Stage 1', () => {
    const mathBlock = [
      '$$',
      '\\begin{aligned}',
      'x &= 1 \\\\',
      '',
      'y &= 2',
      '\\end{aligned}',
      '$$',
    ].join('\n');
    const doc = ['Öncesi', '', mathBlock, '', 'Sonrası'].join('\n');

    const pos = doc.indexOf('y &= 2') + 2;
    const view = createTestView(doc, pos);

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(mathBlock);

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(doc);

    view.destroy();
  });

  it('isolates single-line $$...$$ from adjacent paragraphs in Stage 1', () => {
    const doc = '$$a = b$$\nBitişik paragraf';

    const paraView = createTestView(doc, doc.indexOf('Bitişik') + 2);
    expect(oneNoteSelectAll(paraView)).toBe(true);
    expect(getSelectedText(paraView)).toBe('Bitişik paragraf');
    expect(oneNoteSelectAll(paraView)).toBe(true);
    expect(getSelectedText(paraView)).toBe(doc);
    paraView.destroy();

    const mathView = createTestView(doc, doc.indexOf('a = b'));
    expect(oneNoteSelectAll(mathView)).toBe(true);
    expect(getSelectedText(mathView)).toBe('$$a = b$$');
    expect(oneNoteSelectAll(mathView)).toBe(true);
    expect(getSelectedText(mathView)).toBe(doc);
    mathView.destroy();
  });

  it('selects markdown table as a single block in Stage 1', () => {
    const tableBlock = [
      '| Hesap | Tutar |',
      '| --- | ---: |',
      '| 100 Kasa | 5.000 |',
      '| 102 Banka | 12.000 |',
    ].join('\n');
    const doc = ['# Bilanço', '', tableBlock, '', 'Dipnot'].join('\n');

    const pos = doc.indexOf('100 Kasa') + 3;
    const view = createTestView(doc, pos);

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(tableBlock);

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(doc);

    view.destroy();
  });

  it('isolates ATX heading, paragraph, HR, blockquote, and nested list even without blank lines', () => {
    const listBlock = [
      '- Ana madde',
      '  - Alt madde',
      '  1. Alt numaralı',
      '- [x] Görev maddesi',
    ].join('\n');
    const quoteBlock = ['> Alıntı satır 1', '> Alıntı satır 2'].join('\n');
    const doc = [
      '## Bölüm Başlığı',
      'Paragraf 1',
      'Paragraf 2',
      listBlock,
      quoteBlock,
      '---',
      'Kapanış',
    ].join('\n');

    // Heading
    const headingView = createTestView(doc, doc.indexOf('Bölüm Başlığı'));
    expect(oneNoteSelectAll(headingView)).toBe(true);
    expect(getSelectedText(headingView)).toBe('## Bölüm Başlığı');
    expect(oneNoteSelectAll(headingView)).toBe(true);
    expect(getSelectedText(headingView)).toBe(doc);
    headingView.destroy();

    // Plain paragraph adjacent to heading and list
    const paraView = createTestView(doc, doc.indexOf('Paragraf 2'));
    expect(oneNoteSelectAll(paraView)).toBe(true);
    expect(getSelectedText(paraView)).toBe('Paragraf 1\nParagraf 2');
    paraView.destroy();

    // Nested list
    const listView = createTestView(doc, doc.indexOf('Alt numaralı'));
    expect(oneNoteSelectAll(listView)).toBe(true);
    expect(getSelectedText(listView)).toBe(listBlock);
    expect(oneNoteSelectAll(listView)).toBe(true);
    expect(getSelectedText(listView)).toBe(doc);
    listView.destroy();

    // Blockquote
    const quoteView = createTestView(doc, doc.indexOf('Alıntı satır 2'));
    expect(oneNoteSelectAll(quoteView)).toBe(true);
    expect(getSelectedText(quoteView)).toBe(quoteBlock);
    quoteView.destroy();

    // Horizontal rule
    const hrView = createTestView(doc, doc.indexOf('---') + 1);
    expect(oneNoteSelectAll(hrView)).toBe(true);
    expect(getSelectedText(hrView)).toBe('---');
    hrView.destroy();
  });

  it('selects full note immediately when cursor is on an empty line outside any block', () => {
    const doc = 'Birinci blok\n\nİkinci blok';
    const emptyLinePos = 'Birinci blok\n'.length;
    const view = createTestView(doc, emptyLinePos);

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(doc.length);

    view.destroy();
  });

  it('expands partial selection within a block to the full block first, then full note', () => {
    const doc = 'İlk kelime ikinci kelime\n\nDiğer blok';
    const start = doc.indexOf('ikinci');
    const view = createTestView(doc, start);
    view.dispatch({
      selection: EditorSelection.range(start, start + 'ikinci'.length),
    });

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe('İlk kelime ikinci kelime');

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(getSelectedText(view)).toBe(doc);

    view.destroy();
  });

  it('handles empty document and keeps full selection idempotent', () => {
    const emptyView = createTestView('', 0);
    expect(oneNoteSelectAll(emptyView)).toBe(true);
    expect(emptyView.state.selection.main.from).toBe(0);
    expect(emptyView.state.selection.main.to).toBe(0);
    emptyView.destroy();

    const doc = 'Satır 1\n\nSatır 2';
    const view = createTestView(doc, 0);
    view.dispatch({
      selection: EditorSelection.range(0, doc.length),
    });

    expect(oneNoteSelectAll(view)).toBe(true);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(doc.length);

    view.destroy();
  });
});
