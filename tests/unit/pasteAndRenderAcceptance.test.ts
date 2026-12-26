import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderMarkdownWithLatex } from '../../src/editor/markdownRenderer';
import {
  cleanMarkdownSpacing,
  htmlToCleanMarkdown,
  processSmartPaste,
} from '../../src/editor/smartPaste';

const CORPUS_DIR = 'C:\\Users\\windows 11\\Downloads\\Music';

function createMockClipboard(data: { html?: string; plain?: string }): DataTransfer {
  return {
    getData(type: string) {
      if (type === 'text/html') return data.html ?? '';
      if (type === 'text/plain') return data.plain ?? '';
      return '';
    },
  } as unknown as DataTransfer;
}

describe('R1 Black-Box Acceptance: Smart Paste, Formatting & 38-Note Corpus', () => {
  it('cleans Claude-style rich HTML without copy-button garbage or duplicate math text', () => {
    const claudeHtml = `
      <div>
        <h1>Ana Başlık</h1>
        <h5>Beşinci Düzey Başlık</h5>
        <h6>Altıncı Düzey Başlık</h6>
        <p>Önemli kavram: <strong>Öz Kaynak</strong>, <em>dönemsel</em> ve <mark>vurgulu metin</mark> içerir.&nbsp;\u200B\u2028</p>
        <div><br></div>
        <p>&nbsp;</p>
        <ul>
          <li><p>Birinci madde</p></li>
          <li><p>İkinci madde (<a href="https://example.com/ders">Kaynak</a>)</p></li>
        </ul>
        <ol start="1">
          <li>Adım bir</li>
          <li>Adım iki</li>
        </ol>
        <hr />
        <pre><div><span>python</span><button aria-label="Copy">Copy</button></div><code>def vad_filter(beam_size=5):
    return beam_size * 2</code></pre>
        <span class="katex-display">
          <span class="katex">
            <span class="katex-mathml">
              <math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
                <semantics>
                  <annotation encoding="application/x-tex">\\begin{aligned} a &= b + c \\\\ d &= e \\end{aligned}</annotation>
                </semantics>
              </math>
            </span>
            <span class="katex-html" aria-hidden="true">DUPLICATE_KATEX_VISUAL</span>
          </span>
        </span>
        <table>
          <thead><tr><th>Değişken</th><th>Değer</th></tr></thead>
          <tbody><tr><td><code>word_timestamps</code></td><td>$x_1 + y_2$</td></tr></tbody>
        </table>
      </div>
    `;

    const cleaned = processSmartPaste(createMockClipboard({ html: claudeHtml, plain: 'fallback' }));
    expect(cleaned).not.toBeNull();
    const md = cleaned!;

    expect(md).toContain('# Ana Başlık');
    expect(md).toContain('##### Beşinci Düzey Başlık');
    expect(md).toContain('###### Altıncı Düzey Başlık');
    expect(md).toContain('**Öz Kaynak**');
    expect(md).toContain('*dönemsel*');
    expect(md).toContain('==vurgulu metin==');
    expect(md).toContain('[Kaynak](https://example.com/ders)');
    expect(md).toContain('def vad_filter(beam_size=5):');
    expect(md).not.toContain('pythonCopy');
    expect(md).not.toContain('DUPLICATE_KATEX_VISUAL');
    expect(md).not.toContain('\u2028');
    expect(md).not.toContain('\u200B');
    expect(md).not.toContain('\u00A0');
    expect(md).not.toMatch(/\n{3,}/);

    const rendered = renderMarkdownWithLatex(md);
    expect(rendered).toContain('<h1>');
    expect(rendered).toContain('<h5>');
    expect(rendered).toContain('<h6>');
    expect(rendered).toContain('<mark>vurgulu metin</mark>');
    expect(rendered).toContain('<a ');
    expect(rendered).toContain('<hr');
    expect(rendered).toContain('vad_filter');
    expect(rendered).toContain('word_timestamps');
    expect(rendered).not.toContain('<em>timestamps</em>');
    expect(rendered).not.toContain('katex-error');
  });

  it('preserves snake_case identifiers and multi-line aligned math blocks during paste cleanup and rendering', () => {
    const raw = [
      'Parametreler: vad_filter, beam_size, word_timestamps ve my_variable_name korunmalıdır.',
      '',
      '',
      '',
      '$$ \\begin{aligned}',
      '\\text{Gelir} &= P \\times Q \\\\',
      '\\text{Kâr} &= \\text{Gelir} - \\text{Maliyet}',
      '\\end{aligned} $$',
      '',
      '',
      'Giriş',
      '```python',
      'vad_filter = True',
      '```',
    ].join('\n');

    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).not.toMatch(/\n{3,}/);
    expect(cleaned).toContain('Giriş\n```python');
    expect(cleaned).not.toContain('Giriş```python');

    const html = renderMarkdownWithLatex(cleaned);
    expect(html).toContain('vad_filter');
    expect(html).toContain('beam_size');
    expect(html).toContain('word_timestamps');
    expect(html).toContain('my_variable_name');
    expect(html).not.toContain('<em>filter</em>');
    expect(html).not.toContain('<em>size</em>');
    expect(html).not.toContain('<em>timestamps</em>');
    expect(html).not.toContain('katex-error');
  });

  it('cleans and renders all 38 real Turkish markdown notes without errors or snake_case mangling', () => {
    const entries = readdirSync(CORPUS_DIR)
      .filter((name) => name.toLocaleLowerCase('tr-TR').endsWith('.md'))
      .sort((a, b) => a.localeCompare(b, 'tr-TR'));

    expect(entries.length).toBeGreaterThanOrEqual(38);

    const snakeProbe = 'vad_filter beam_size word_timestamps';

    for (const fileName of entries) {
      const raw = readFileSync(join(CORPUS_DIR, fileName), 'utf8');
      const cleaned = cleanMarkdownSpacing(raw);
      expect(cleaned.length, `Temizleme sonucu boş: ${fileName}`).toBeGreaterThan(100);
      expect(cleaned, `Üçlü boş satır kaldı: ${fileName}`).not.toMatch(/\n{3,}/);

      const html = renderMarkdownWithLatex(cleaned);
      expect(html, `HTML üretimi boş: ${fileName}`).toContain('<');
      expect(html, `KaTeX hatası oluştu: ${fileName}`).not.toContain('katex-error');

      // Check htmlToCleanMarkdown round-trip safety on rendered snippet
      const probeHtml = renderMarkdownWithLatex(`${cleaned.slice(0, 1500)}\n\n${snakeProbe}`);
      expect(probeHtml, `snake_case bozuldu: ${fileName}`).toContain('vad_filter');
      expect(probeHtml, `snake_case bozuldu: ${fileName}`).toContain('beam_size');
      expect(probeHtml, `snake_case bozuldu: ${fileName}`).toContain('word_timestamps');
    }

    const roundTripped = htmlToCleanMarkdown('<p>Test <code>vad_filter</code> ve ==vurgu==</p>');
    expect(roundTripped).toContain('`vad_filter`');
  });
});
