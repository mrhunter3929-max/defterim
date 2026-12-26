import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findMathSpans } from '../../src/editor/latexEngine';
import { renderMarkdownWithLatex } from '../../src/editor/markdownRenderer';

const CORPUS_DIR = 'C:\\Users\\windows 11\\Downloads\\Music';

describe('Turkish corpus LaTeX and Markdown rendering (read-only)', () => {
  it('reads all .md files from Downloads\\Music and renders every math span with 0 katex-error nodes', () => {
    if (!fs.existsSync(CORPUS_DIR)) {
      throw new Error(`Korpus klasörüne erişilemiyor: ${CORPUS_DIR}`);
    }

    const entries = fs
      .readdirSync(CORPUS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .map((entry) => entry.name)
      .sort();

    if (entries.length === 0) {
      throw new Error(`Korpus klasöründe hiç .md dosyası bulunamadı: ${CORPUS_DIR}`);
    }

    expect(entries.length).toBeGreaterThanOrEqual(30);

    const startMs = performance.now();
    let totalSpans = 0;
    const errors: Array<{ file: string; span: string }> = [];

    for (const fileName of entries) {
      const fullPath = path.join(CORPUS_DIR, fileName);
      const markdown = fs.readFileSync(fullPath, 'utf8');
      expect(markdown.length).toBeGreaterThan(0);

      const spans = findMathSpans(markdown);
      totalSpans += spans.length;

      const html = renderMarkdownWithLatex(markdown);
      expect(html.trim().length).toBeGreaterThan(0);

      if (
        html.includes('katex-error') ||
        html.includes('defterim-latex-error') ||
        html.toLowerCase().includes('#cc0000')
      ) {
        errors.push({ file: fileName, span: html.slice(0, 200) });
      }
    }

    const elapsedMs = performance.now() - startMs;

    expect(errors).toEqual([]);
    expect(totalSpans).toBeGreaterThan(50);
    // All ~38 files (23-52 KB each) should render well under 15s even under contended parallel Vitest jsdom threads
    expect(elapsedMs).toBeLessThan(15000);
  });
});
