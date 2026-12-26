import { beforeEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  clearLatexCache,
  extractMathPlaceholders,
  findMathSpans,
  getLatexCacheSize,
  renderLatex,
} from '../../src/editor/latexEngine';
import { livePreviewExtension } from '../../src/editor/livePreviewPlugin';
import {
  insertBlockMath,
  insertInlineMath,
  toggleBold,
  toggleHeading,
  toggleUnderline,
} from '../../src/editor/editorCommands';

describe('latexEngine', () => {
  beforeEach(() => {
    clearLatexCache();
  });

  it('renders real Turkish LaTeX expressions cleanly without katex-error', () => {
    const samples = [
      '\\text{Hisse başına kazanç} = \\frac{\\text{Net kâr}}{\\text{Hisse sayısı}}',
      '\\text{Tasarruf} = \\text{Gelir} - \\text{Gider}',
      '\\text{Oran} = \\frac{1}{n} = \\frac{1}{5} = 0{,}20 = \\%20',
      '\\text{Yıllık amortisman} = \\text{Maliyet} \\times \\text{Oran} = 10{.}000{.}000 \\times \\%20 = 2{.}000{.}000',
      'A = P \\cdot i \\cdot \\dfrac{(1+i)^n}{(1+i)^n - 1}',
    ];

    for (const expr of samples) {
      const result = renderLatex(expr, true);
      expect(result.error).toBe(false);
      expect(result.html).toContain('katex');
      expect(result.html).not.toContain('katex-error');
    }

    const inlineSample = renderLatex(
      'i \\uparrow (i_1) \\implies \\text{Kredi maliyeti } \\uparrow',
      false,
    );
    expect(inlineSample.error).toBe(false);
    expect(inlineSample.html).toContain('katex');
    expect(inlineSample.html).not.toContain('katex-error');
  });

  it('handles Turkish Unicode characters (ç, ğ, ı, İ, ö, ş, ü, â) inside \\text{...}', () => {
    const result = renderLatex('\\text{Çalışma ğüşıİöâ Ücret}', false);
    expect(result.error).toBe(false);
    expect(result.html).not.toContain('katex-error');
    expect(result.html).toContain('Çalışma');
  });

  it('never crashes on invalid LaTeX syntax or undefined macros while typing (throwOnError: false)', () => {
    const broken = renderLatex('\\frac{\\text{eksik}', true);
    expect(broken.error).toBe(true);
    expect(broken.html).toContain('katex-error');
    expect(broken.errorMessage).toBeTruthy();

    const undefMacro = renderLatex('\\undefinedmacro{x}', false);
    expect(undefMacro.error).toBe(true);
    expect(undefMacro.html.toLowerCase()).toContain('#cc0000');
  });

  it('caches rendered results with LRU max 2000 entries and clears cleanly', () => {
    const first = renderLatex('x^2 + y^2', false);
    const second = renderLatex('x^2 + y^2', false);
    expect(first).toBe(second);
    expect(getLatexCacheSize()).toBe(1);

    for (let i = 0; i < 2050; i++) {
      renderLatex(`x_{${i}}`, false);
    }
    expect(getLatexCacheSize()).toBe(2000);

    clearLatexCache();
    expect(getLatexCacheSize()).toBe(0);
  });

  it('ignores $ inside fenced code blocks (``` and ~~~) and inline code spans', () => {
    const md = [
      'Normal formül: $E = mc^2$.',
      '',
      '```',
      'ASCII diyagram $i_1$ ve $$Y_1$$ burada kod içindedir.',
      '```',
      '',
      '~~~bash',
      'echo "$HOME" && echo "$$"',
      '~~~',
      '',
      'Satır içi kod `$a + b$` veya ``$$x$$`` formül değildir, ama $c + d$ formüldür.',
    ].join('\n');

    const spans = findMathSpans(md);
    expect(spans).toHaveLength(2);
    expect(spans[0].source).toBe('E = mc^2');
    expect(spans[1].source).toBe('c + d');
  });

  it('respects escaped \\$ and rejects currency / dangling $ patterns', () => {
    const md = [
      'Kaçışlı: \\$50 veya \\$x\\$ formül değildir.',
      'Para birimi: Fiyat $ 50 ve $ 100 aralığındadır.',
      'Bitişik para: Fiyat $50 ile $100 arasıdır.',
      'Gerçek formül: $Y_1 < Y_3$ ve tekil $ işaret.',
    ].join('\n');

    const spans = findMathSpans(md);
    expect(spans).toHaveLength(1);
    expect(spans[0].source).toBe('Y_1 < Y_3');
  });

  it('prioritizes $$...$$ (single-line and multi-line) and works inside blockquotes and GFM tables', () => {
    const md = [
      '> **Denge:** $i$ faiz oranı ve $Y_1$ geliri.',
      '>',
      '> $$',
      '> \\text{Tasarruf} = \\text{Gelir} - \\text{Gider}',
      '> $$',
      '',
      '| Terim | Formül |',
      '| --- | --- |',
      '| Mutlak | $|x|$ |',
      '| Toplam | $$\\sum x_i$$ |',
    ].join('\n');

    const extracted = extractMathPlaceholders(md);
    expect(extracted.spans).toHaveLength(5);
    expect(extracted.spans[0]).toMatchObject({ source: 'i', displayMode: false });
    expect(extracted.spans[1]).toMatchObject({ source: 'Y_1', displayMode: false });
    expect(extracted.spans[2]).toMatchObject({
      source: '\\text{Tasarruf} = \\text{Gelir} - \\text{Gider}',
      displayMode: true,
      multiline: true,
    });
    expect(extracted.spans[3]).toMatchObject({ source: '|x|', displayMode: false });
    expect(extracted.spans[4]).toMatchObject({ source: '\\sum x_i', displayMode: true });
  });

  it('mounts CodeMirror 6 livePreviewExtension with multi-line $$...$$ without CM6 ViewPlugin block error', () => {
    const doc = [
      '# Başlık',
      '',
      'Satır içi $x + y$ formülü.',
      '',
      '$$',
      '\\text{Hisse başına kazanç} = \\frac{\\text{Net kâr}}{\\text{Hisse sayısı}}',
      '$$',
      '',
      '- [ ] Görev 1',
      '> Alıntı **kalın** ve <u>altı çizili</u>',
    ].join('\n');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [livePreviewExtension()],
      }),
      parent: host,
    });

    // Multi-line block widget rendered via StateField
    expect(host.querySelector('.defterim-latex-block-widget')).not.toBeNull();
    expect(host.querySelector('.defterim-latex-inline-widget')).not.toBeNull();

    // Test editorCommands
    view.dispatch({ selection: { anchor: 2, head: 8 } });
    toggleHeading(view, 2);
    expect(view.state.doc.line(1).text).toBe('## Başlık');

    view.dispatch({ selection: { anchor: 0, head: 0 } });
    toggleBold(view);
    expect(view.state.doc.toString()).toContain('**kalın metin**');

    toggleUnderline(view);
    insertInlineMath(view);
    insertBlockMath(view);

    view.destroy();
    host.remove();
  });
});
