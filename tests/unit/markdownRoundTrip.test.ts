import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import NoteEditor from '../../src/components/NoteEditor';
import { renderMarkdownWithLatex } from '../../src/editor/markdownRenderer';
import type { Page } from '../../src/types/models';

describe('markdownRenderer', () => {
  it('renders GFM tables with <br>, alignment, and $|x|$ without breaking table columns', () => {
    const md = [
      '| Hesap | Açıklama | Formül | Tutar |',
      '| --- | --- | :---: | ---: |',
      '| 128 | Şüpheli Ticari<br>Alacaklar | $|x| + Y_1$ | 10.000 |',
      '| 129 | Karşılık | $\\text{Oran} = 0{,}20$ | -2.000 |',
    ].join('\n');

    const html = renderMarkdownWithLatex(md);
    expect(html).toContain('<table>');
    expect(html).toContain('<br>');
    expect(html).toContain('defterim-math-inline');
    expect(html).toContain('katex');
    expect(html).not.toContain('katex-error');
    // Check that 4 cells per row remain intact despite $|x|$ pipe
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const firstBodyRow = doc.querySelector('tbody tr');
    expect(firstBodyRow?.querySelectorAll('td')).toHaveLength(4);
  });

  it('preserves _, *, |, < inside math expressions inside blockquotes and paragraphs', () => {
    const md = [
      '> **IS–LM Dengesi:** $i < i_1$ iken $Y_1 < Y_3$ ve $a * b + c_1$ korunmalıdır.',
      '>',
      '> $$\\text{Tasarruf} = \\text{Gelir} - \\text{Gider}$$',
    ].join('\n');

    const html = renderMarkdownWithLatex(md);
    expect(html).toContain('<blockquote>');
    expect(html).toContain('<strong>IS–LM Dengesi:</strong>');
    expect(html).toContain('defterim-math-inline');
    expect(html).toContain('defterim-math-block');
    expect(html).not.toContain('<em>'); // * inside math must not trigger Markdown emphasis
    expect(html).not.toContain('katex-error');
  });

  it('permits <u> underline and task lists while keeping fenced code $ untouched', () => {
    const md = [
      'Bu <u>altı çizili</u> bir ifadedir.',
      '',
      '- [x] Tamamlanan görev',
      '- [ ] Bekleyen görev',
      '',
      '```',
      'Kod içindeki $x_1$ ve $$y_2$$ asla işlenmez.',
      '```',
    ].join('\n');

    const html = renderMarkdownWithLatex(md);
    expect(html).toContain('<u>altı çizili</u>');
    expect(html).toContain('defterim-read-checkbox is-checked');
    expect(html).toContain('<pre><code>');
    expect(html).toContain('$x_1$');
    expect(html).not.toContain('defterim-math-inline');
    expect(html).not.toContain('defterim-math-block');
  });

  it('strips dangerous XSS payloads (<script>, onerror, javascript:, <iframe>) while keeping KaTeX intact', () => {
    const md = [
      'Güvenli metin $x^2 + y^2$ ve <u>kalıcı çizgi</u>.',
      '<script>window.__xss = true;</script>',
      '<img src="x" onerror="alert(1)" />',
      '<a href="javascript:alert(1)">Kötü bağlantı</a>',
      '<iframe src="https://evil.example.com"></iframe>',
    ].join('\n\n');

    const html = renderMarkdownWithLatex(md);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<iframe');
    expect(html).toContain('<u>kalıcı çizgi</u>');
    expect(html).toContain('katex');
    expect(html).not.toContain('katex-error');
  });

  it('mounts NoteEditor, switches to a 52 KB note without spurious onContentChange, and supports view modes', () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const page1: Page = {
      id: 'p1',
      sectionId: 's1',
      title: 'İlk Sayfa',
      content: '# Merhaba\n\n$x + y = z$',
      pinned: false,
      order: 0,
      createdAt: 1000,
      updatedAt: 1000,
      revision: 1,
      contentHash: 'h1',
    };

    const largeLine = '$$\n\\text{Hisse başına kazanç} = \\frac{\\text{Net kâr}}{\\text{Hisse sayısı}}\n$$\n\nSatır içi $i \\uparrow (i_1)$ formülü ve **kalın** metin.\n\n';
    const largeContent = largeLine.repeat(360); // ~52 KB
    const page2: Page = {
      id: 'p2',
      sectionId: 's1',
      title: 'Büyük Ders Notu',
      content: largeContent,
      pinned: false,
      order: 1,
      createdAt: 2000,
      updatedAt: 2000,
      revision: 1,
      contentHash: 'h2',
    };

    const onContentChange = vi.fn();
    const onTitleChange = vi.fn();
    const onBackgroundChange = vi.fn();
    const onViewModeChange = vi.fn();
    const onImportMd = vi.fn();
    const onExportMd = vi.fn();
    const onOpenBackgroundPicker = vi.fn();

    act(() => {
      root.render(
        React.createElement(NoteEditor, {
          page: page1,
          backgroundColor: '#FAF7F0',
          fontSizePx: 16,
          lineWidthMode: 'comfortable',
          saveState: 'saved_local',
          viewMode: 'live',
          onContentChange,
          onTitleChange,
          onBackgroundChange,
          onViewModeChange,
          onImportMd,
          onExportMd,
          onOpenBackgroundPicker,
        }),
      );
    });

    expect(onContentChange).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="save-state-badge"]')?.textContent).toContain(
      'Cihazda kaydedildi',
    );

    // Switch to 52 KB page2 in live mode and verify no spurious onContentChange and snappy switch
    const t0 = performance.now();
    act(() => {
      root.render(
        React.createElement(NoteEditor, {
          page: page2,
          backgroundColor: '#FAF7F0',
          fontSizePx: 16,
          lineWidthMode: 'comfortable',
          saveState: 'offline_saved',
          viewMode: 'live',
          onContentChange,
          onTitleChange,
          onBackgroundChange,
          onViewModeChange,
          onImportMd,
          onExportMd,
          onOpenBackgroundPicker,
        }),
      );
    });
    const switchMs = performance.now() - t0;

    expect(onContentChange).not.toHaveBeenCalled();
    // Contended jsdom threshold (real Chromium E2E enforces < 100ms switch budget)
    expect(switchMs).toBeLessThan(1500);
    expect(container.querySelector('[data-testid="save-state-badge"]')?.textContent).toContain(
      'Çevrimdışı — cihazda güvende',
    );

    // Switch back to page1 in split mode to verify split preview pane renders cleanly
    act(() => {
      root.render(
        React.createElement(NoteEditor, {
          page: page1,
          backgroundColor: '#FAF7F0',
          fontSizePx: 16,
          lineWidthMode: 'comfortable',
          saveState: 'saved_local',
          viewMode: 'split',
          onContentChange,
          onTitleChange,
          onBackgroundChange,
          onViewModeChange,
          onImportMd,
          onExportMd,
          onOpenBackgroundPicker,
        }),
      );
    });
    expect(container.querySelector('[data-testid="markdown-preview-pane"]')).not.toBeNull();

    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('highlights matches in read mode, clears all highlights on Kapat/Escape, and never mounts .cm-search', () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const samplePage: Page = {
      id: 'p-find',
      sectionId: 's1',
      title: 'Arama Testi',
      content: 'Finansal Yönetim dersinde bilanço ve Bilanço analizi yapılır.',
      pinned: false,
      order: 0,
      createdAt: 1000,
      updatedAt: 1000,
      revision: 1,
      contentHash: 'hf',
    };

    const onClearFind = vi.fn();

    const renderEditor = (nonce: number, mode: 'read' | 'live' = 'read') => {
      act(() => {
        root.render(
          React.createElement(NoteEditor, {
            page: samplePage,
            backgroundColor: '#FAF7F0',
            fontSizePx: 16,
            lineWidthMode: 'comfortable',
            saveState: 'saved_local',
            viewMode: mode,
            findRequest: { query: 'bilanco', matchIndex: 0, nonce },
            onClearFind,
            onContentChange: vi.fn(),
            onTitleChange: vi.fn(),
            onBackgroundChange: vi.fn(),
            onViewModeChange: vi.fn(),
            onImportMd: vi.fn(),
            onExportMd: vi.fn(),
            onOpenBackgroundPicker: vi.fn(),
          }),
        );
      });
    };

    // 1. Read mode highlight + Kapat button clears 100% of marks
    renderEditor(1, 'read');
    expect(container.querySelector('[data-testid="in-note-find-bar"]')).not.toBeNull();
    expect(container.querySelectorAll('mark.defterim-search-mark').length).toBe(2);
    expect(container.querySelector('.cm-search')).toBeNull();

    const closeBtn = container.querySelector('[data-testid="in-note-find-close-btn"]') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();
    expect(closeBtn.textContent).toContain('Kapat');

    act(() => {
      closeBtn.click();
    });
    expect(container.querySelector('[data-testid="in-note-find-bar"]')).toBeNull();
    expect(container.querySelectorAll('mark.defterim-search-mark').length).toBe(0);
    expect(onClearFind).toHaveBeenCalledTimes(1);

    // 2. Escape from anywhere on window clears marks & closes bar
    renderEditor(2, 'read');
    expect(container.querySelectorAll('mark.defterim-search-mark').length).toBe(2);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[data-testid="in-note-find-bar"]')).toBeNull();
    expect(container.querySelectorAll('mark.defterim-search-mark').length).toBe(0);
    expect(onClearFind).toHaveBeenCalledTimes(2);

    // 3. Ctrl+F in live mode never mounts CodeMirror built-in .cm-search
    renderEditor(3, 'live');
    const cmEl = container.querySelector('.cm-content');
    expect(cmEl).not.toBeNull();
    act(() => {
      cmEl!.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('.cm-search')).toBeNull();
    expect(container.querySelector('[data-testid="in-note-find-bar"]')).not.toBeNull();

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
