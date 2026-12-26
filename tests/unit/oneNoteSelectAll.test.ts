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

describe('oneNoteSelectAll', () => {
  it('progressively selects line -> contiguous block -> full note on multi-line block', () => {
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

    // 1st Ctrl+A: current line
    expect(oneNoteSelectAll(view)).toBe(true);
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(
      'İkinci satır',
    );

    // 2nd Ctrl+A: contiguous non-empty block
    expect(oneNoteSelectAll(view)).toBe(true);
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(
      'Birinci satır\nİkinci satır\nÜçüncü satır',
    );

    // 3rd Ctrl+A: full note
    expect(oneNoteSelectAll(view)).toBe(true);
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(
      doc,
    );

    view.destroy();
  });

  it('selects standalone single-line paragraph then full note', () => {
    const doc = ['# Başlık', '', 'Tek satır paragraf', '', 'Bitiş'].join('\n');
    const pos = doc.indexOf('Tek satır paragraf') + 4;
    const view = createTestView(doc, pos);

    // 1st Ctrl+A: current line
    expect(oneNoteSelectAll(view)).toBe(true);
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(
      'Tek satır paragraf',
    );

    // 2nd Ctrl+A: skips redundant block step and selects full note
    expect(oneNoteSelectAll(view)).toBe(true);
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(
      doc,
    );

    view.destroy();
  });

  it('keeps full selection when entire note is already selected', () => {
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
