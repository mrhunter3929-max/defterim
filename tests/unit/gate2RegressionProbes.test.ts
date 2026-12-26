import { markdown } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { oneNoteSelectAll } from '../../src/editor/editorCommands';
import { livePreviewExtension } from '../../src/editor/livePreviewPlugin';
import { renderMarkdownWithLatex } from '../../src/editor/markdownRenderer';
import { cleanMarkdownSpacing, htmlToCleanMarkdown } from '../../src/editor/smartPaste';

describe('Gate 2 Regression Probes', () => {
  it('strips language header and copy button from <pre> without <code> in htmlToCleanMarkdown', () => {
    const html =
      '<pre><div><span>python</span><button aria-label="Copy code">Copy</button></div>def selam():\n    return "merhaba"</pre>';
    const md = htmlToCleanMarkdown(html);

    expect(md).not.toContain('Copy');
    expect(md).not.toContain('pythondef');
    expect(md).toMatch(/^```(?:python)?\ndef selam\(\):\n    return "merhaba"\n```$/);
  });

  it('renders double-backtick inline code spans intact in livePreviewExtension without splitting', () => {
    const cleaned = cleanMarkdownSpacing(
      'Tek: `\\[x = 1\\]` ve çift: `` `\\[y = 2\\]` `` ve gerçek: \\[z = 3\\]',
    );
    const doc = `${cleaned}\n\nSon satır`;
    const parent = document.createElement('div');
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(doc.length),
        extensions: [markdown(), livePreviewExtension()],
      }),
      parent,
    });

    try {
      const firstLine = parent.querySelector('.cm-line');
      const codeSpans = Array.from(
        firstLine?.querySelectorAll('.cm-defterim-inline-code') ?? [],
      ).map((el) => el.textContent ?? '');

      expect(codeSpans.some((t) => t.includes('\\[x = 1\\]'))).toBe(true);
      expect(codeSpans.some((t) => t.includes('\\[y = 2\\]'))).toBe(true);
      expect(firstLine?.textContent ?? '').not.toContain('``');
    } finally {
      view.destroy();
    }
  });

  it('matches CommonMark emphasis when snake_case appears inside _italic_ or __bold__ in livePreviewExtension', () => {
    const doc = [
      'Tek başına vad_filter ve beam_size korunmalı.',
      'İtalik içinde _merhaba snake_case dünya_ ve __kalın snake_case test__ var.',
      '',
      'Son satır',
    ].join('\n');

    const html = renderMarkdownWithLatex(doc);
    expect(html).toContain('<em>merhaba snake_case dünya</em>');
    expect(html).toContain('<strong>kalın snake_case test</strong>');

    const parent = document.createElement('div');
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(doc.length),
        extensions: [markdown(), livePreviewExtension()],
      }),
      parent,
    });

    try {
      const lines = Array.from(parent.querySelectorAll('.cm-line'));
      expect(lines[0]?.querySelectorAll('.cm-defterim-italic')).toHaveLength(0);
      expect(lines[0]?.querySelectorAll('.cm-defterim-bold')).toHaveLength(0);

      const line2Italics = Array.from(
        lines[1]?.querySelectorAll('.cm-defterim-italic') ?? [],
      ).map((el) => el.textContent);
      const line2Bolds = Array.from(
        lines[1]?.querySelectorAll('.cm-defterim-bold') ?? [],
      ).map((el) => el.textContent);

      expect(line2Italics).toContain('merhaba snake_case dünya');
      expect(line2Bolds).toContain('kalın snake_case test');
      expect(lines[1]?.textContent ?? '').not.toContain('_merhaba');
      expect(lines[1]?.textContent ?? '').not.toContain('__kalın');
    } finally {
      view.destroy();
    }
  });

  it('isolates single-line $$...$$ from an adjacent paragraph during Stage 1 oneNoteSelectAll', () => {
    const doc = '$$a = b$$\nBitişik paragraf';
    const parent = document.createElement('div');
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(doc.indexOf('Bitişik') + 2),
        extensions: [markdown(), livePreviewExtension()],
      }),
      parent,
    });

    try {
      expect(oneNoteSelectAll(view)).toBe(true);
      const stage1 = view.state.sliceDoc(
        view.state.selection.main.from,
        view.state.selection.main.to,
      );
      expect(stage1).toBe('Bitişik paragraf');

      expect(oneNoteSelectAll(view)).toBe(true);
      const stage2 = view.state.sliceDoc(
        view.state.selection.main.from,
        view.state.selection.main.to,
      );
      expect(stage2).toBe(doc);
    } finally {
      view.destroy();
    }
  });
});
