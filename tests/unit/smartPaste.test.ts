import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findFencedCodeRanges } from '../../src/editor/latexEngine';
import { renderMarkdownWithLatex } from '../../src/editor/markdownRenderer';
import {
  cleanMarkdownSpacing,
  htmlToCleanMarkdown,
  processSmartPaste,
  processSmartPasteInput,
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

describe('smartPaste', () => {
  it('converts Claude HTML with headings, bold text, tight lists, table, and KaTeX without duplicate text', () => {
    const html = `
      <div>
        <h2>2.3. Varlık, Yabancı Kaynak ve Öz Kaynak</h2>
        <p><strong>Varlık:</strong> İşletmenin sahip olduğu ekonomik değerlerdir.&nbsp;\u200B</p>
        <div><br></div>
        <div><br></div>
        <ul>
          <li><p><strong>Öz kaynak</strong> = İçeriden konulan değer.</p></li>
          <li><p><strong>Yabancı kaynak</strong> = Dışarıdan gelen hak.</p></li>
        </ul>
        <p>Temel eşitlik:</p>
        <span class="katex-display">
          <span class="katex">
            <span class="katex-mathml">
              <math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
                <semantics>
                  <annotation encoding="application/x-tex">\\text{Varlık} = \\text{Yabancı Kaynak} + \\text{Öz Kaynak}</annotation>
                </semantics>
              </math>
            </span>
            <span class="katex-html" aria-hidden="true">DUPLICATE_VISUAL_SPAN</span>
          </span>
        </span>
        <table>
          <thead><tr><th>Kavram</th><th>Tanım</th></tr></thead>
          <tbody>
            <tr><td>Gider</td><td>Zorunlu tüketim</td></tr>
            <tr><td>Maliyet</td><td>Elde etme toplamı</td></tr>
          </tbody>
        </table>
      </div>
    `;

    const result = htmlToCleanMarkdown(html);

    expect(result).toContain('## 2.3. Varlık, Yabancı Kaynak ve Öz Kaynak');
    expect(result).toContain('**Varlık:** İşletmenin sahip olduğu ekonomik değerlerdir.');
    expect(result).toContain('- **Öz kaynak** = İçeriden konulan değer.\n- **Yabancı kaynak** = Dışarıdan gelen hak.');
    expect(result).toContain('$$\n\\text{Varlık} = \\text{Yabancı Kaynak} + \\text{Öz Kaynak}\n$$');
    expect(result).not.toContain('DUPLICATE_VISUAL_SPAN');
    expect(result).toContain('| Kavram | Tanım |\n| --- | --- |\n| Gider | Zorunlu tüketim |\n| Maliyet | Elde etme toplamı |');
    expect(result).not.toMatch(/\n{3,}/);
    expect(result).not.toContain('\u00A0');
    expect(result).not.toContain('\u200B');
  });

  it('collapses giant blank gaps and tightens gaps between list items', () => {
    const raw = [
      '1. Sınav Sistemi',
      '',
      '',
      '',
      '',
      '• Sınav tamamen uygulama tarzında gelir.',
      '',
      '• Soru sayısı 10, 12 veya 15 olur.',
      '',
      '• Final tamamen uygulamadır.',
      '',
      '',
      '',
      'Son paragraf.   ',
    ].join('\n');

    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toBe(
      [
        '1. Sınav Sistemi',
        '',
        '- Sınav tamamen uygulama tarzında gelir.',
        '- Soru sayısı 10, 12 veya 15 olur.',
        '- Final tamamen uygulamadır.',
        '',
        'Son paragraf.',
      ].join('\n'),
    );
  });

  it('auto-wraps bare Turkish LaTeX equations from lecture notes into $$...$$', () => {
    const raw = [
      'Temel eşitlik şudur:',
      '\\text{Varlık} = \\text{Yabancı Kaynak} + \\text{Öz Kaynak}',
      '',
      'Envanter:',
      '\\text{Envanter} = \\text{Sayım} + \\text{Karşılaştırma} + \\text{Düzeltme}',
      '',
      'Wrapped:',
      '\\text{Dönem Başı Stok} + \\text{Dönem İçi Alışlar} - \\text{Dönem Sonu Stok} =',
      '\\text{Satılan Malların Maliyeti}',
    ].join('\n');

    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toContain('$$\\text{Varlık} = \\text{Yabancı Kaynak} + \\text{Öz Kaynak}$$');
    expect(cleaned).toContain('$$\\text{Envanter} = \\text{Sayım} + \\text{Karşılaştırma} + \\text{Düzeltme}$$');
    expect(cleaned).toContain(
      '$$\\text{Dönem Başı Stok} + \\text{Dönem İçi Alışlar} - \\text{Dönem Sonu Stok} = \\text{Satılan Malların Maliyeti}$$',
    );
  });

  it('converts \\[...\\] and \\(...\\) delimiters to $$...$$ and $...$', () => {
    const raw = 'Satır içi \\(E = mc^2\\) ve blok:\n\\[\\frac{1}{n} = \\frac{1}{5} = 0{,}20 = \\%20\\]';
    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toContain('$E = mc^2$');
    expect(cleaned).toContain('$$\n\\frac{1}{n} = \\frac{1}{5} = 0{,}20 = \\%20\n$$');
  });

  it('preserves fenced code blocks (yevmiye kayıtları) bit-for-bit untouched', () => {
    const yevmiye = [
      '```',
      '---------------------- / ----------------------',
      '197 SAYIM VE TESELLÜM NOKSANLARI   1.000',
      '                    100 KASA               1.000',
      '---------------------- / ----------------------',
      '```',
    ].join('\n');
    const raw = `Giriş\n\n\n\n${yevmiye}\n\n\n\nSon`;
    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toContain(yevmiye);
    expect(cleaned).not.toMatch(/\n{3,}/);
  });

  it('prefers rich HTML conversion in processSmartPaste and falls back to plain text cleanup', () => {
    const rich = processSmartPaste(
      createMockClipboard({
        html: '<p><strong>Önemli:</strong> Test</p>',
        plain: 'Önemli: Test',
      }),
    );
    expect(rich).toBe('**Önemli:** Test');

    const plainOnly = processSmartPaste(
      createMockClipboard({
        plain: 'Satır 1\n\n\n\n• Madde A\n\n• Madde B',
      }),
    );
    expect(plainOnly).toBe('Satır 1\n\n- Madde A\n- Madde B');

    const empty = processSmartPaste(createMockClipboard({}));
    expect(empty).toBeNull();
  });

  it('aligns fenced code segmentation with latexEngine and never concatenates text onto fence lines', () => {
    const adjacent = 'Giriş\n```\nkod\n```\nSon';
    expect(cleanMarkdownSpacing(adjacent)).toBe('Giriş\n```\nkod\n```\nSon');

    const fourTicks = [
      'Başlık',
      '````markdown',
      '```ts',
      '\\(x = 1\\)',
      '```',
      '',
      '',
      '',
      '````',
      'Bitiş',
    ].join('\n');
    expect(cleanMarkdownSpacing(fourTicks)).toBe(fourTicks);

    const quotedFence = [
      '> ```python',
      '> x = "\\(a + b\\)"',
      '> ```',
    ].join('\n');
    expect(cleanMarkdownSpacing(quotedFence)).toBe(quotedFence);

    const backtickInfo = 'Örnek ```inline\\(a\\)``` ve normal \\(b\\)';
    expect(cleanMarkdownSpacing(backtickInfo)).toBe('Örnek ```inline\\(a\\)``` ve normal $b$');
  });

  it('protects inline backtick and double-backtick code spans from math conversion and wrapping', () => {
    const raw = [
      'Kullanım: `\\(x + y\\)` ve `\\[a = b\\]` dönüşmemeli, ama \\(z = 1\\) dönüşmeli.',
      'Çift backtick: `` `\\(c\\)` `` korunmalı.',
      '`\\frac{a}{b} = c`',
    ].join('\n');

    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toContain('`\\(x + y\\)`');
    expect(cleaned).toContain('`\\[a = b\\]`');
    expect(cleaned).toContain('ama $z = 1$ dönüşmeli.');
    expect(cleaned).toContain('`` `\\(c\\)` ``');
    expect(cleaned).toContain('`\\frac{a}{b} = c`');
    expect(cleaned).not.toContain('$$`\\frac{a}{b} = c`$$');
  });

  it('tracks multiline $$...$$ blocks starting/ending with expressions on delimiter lines', () => {
    const raw = [
      '$$ \\begin{aligned}',
      '\\text{Brüt Satış} &= 100.000 \\\\',
      '\\text{Net Satış} &= \\frac{100.000}{2} = 50.000',
      '\\end{aligned} $$',
      '',
      'Normal metin satırı.',
      '\\text{A} = \\text{B}',
    ].join('\n');

    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toBe(
      [
        '$$ \\begin{aligned}',
        '\\text{Brüt Satış} &= 100.000 \\\\',
        '\\text{Net Satış} &= \\frac{100.000}{2} = 50.000',
        '\\end{aligned} $$',
        '',
        'Normal metin satırı.',
        '$$\\text{A} = \\text{B}$$',
      ].join('\n'),
    );
  });

  it('normalizes mobile/Unicode invisibles, line separators, and extended bullets', () => {
    const raw =
      '\uFEFFSatır 1\u200B\u200E\u00AD\r\n❖ Madde\u00A0bir\u2028➢ Madde iki\u2029➤ Madde üç\u000B\u200F';
    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toBe('Satır 1\n- Madde bir\n- Madde iki\n- Madde üç');
  });

  it('collapses multi-blank gaps between compatible lists and blockquotes while preserving section resets', () => {
    const raw = [
      '- A',
      '',
      '',
      '',
      '- B',
      '  - B1',
      '',
      '',
      '- C',
      '',
      '1. Birinci',
      '',
      '',
      '2. İkinci',
      '',
      '',
      '1. Yeni Bölüm',
      '',
      '> Alıntı 1',
      '',
      '',
      '> Alıntı 2',
    ].join('\n');

    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toBe(
      [
        '- A',
        '- B',
        '  - B1',
        '- C',
        '',
        '1. Birinci',
        '2. İkinci',
        '',
        '1. Yeni Bölüm',
        '',
        '> Alıntı 1',
        '> Alıntı 2',
      ].join('\n'),
    );
  });

  it('handles Claude code blocks (excluding Copy buttons), nested li, ol start, marks, links, inline CSS, and empty HTML voids', () => {
    const html = `
      <div>
        <h3>Özet</h3>
        <p>&nbsp;</p>
        <p><br></p>
        <div><br></div>
        <p><strong>A</strong> <em>B</em> <mark>önemli</mark> <u>altı</u> <del>eski</del> <a href="https://example.com">Kaynak</a></p>
        <p><span style="font-weight: 700">Kalın</span> <span style="font-style: italic">Eğik</span> <span style="text-decoration: underline line-through">Çizili</span></p>
        <ol start="5">
          <li><p>Beşinci madde</p><p>Devam paragrafı</p>
            <ul>
              <li>Alt madde</li>
            </ul>
          </li>
          <li>Altıncı madde<blockquote><p>Alıntı notu</p></blockquote></li>
        </ol>
        <pre><div><span>python</span><button aria-label="Copy">Copy</button></div><code class="language-python">def f():\n    return 42</code></pre>
        <pre><div><span>python</span><button aria-label="Copy code">Copy</button></div>def selam():\n    return "merhaba"</pre>
        <pre><button>Copy</button>echo "hello"</pre>
        <pre><span>plain</span>\ncode_line()</pre>
        <hr>
        <table>
          <tr><th>Formül</th><th>Not</th></tr>
          <tr><td><span class="katex-display"><math><semantics><annotation encoding="application/x-tex">x^2 + y^2</annotation></semantics></math><span class="katex-html">x2+y2</span></span></td><td><span data-tex="a_1"></span></td></tr>
        </table>
      </div>
    `;

    const md = htmlToCleanMarkdown(html);
    expect(md).toContain('### Özet');
    expect(md).toContain('**A** *B* ==önemli== <u>altı</u> ~~eski~~ [Kaynak](https://example.com)');
    expect(md).toContain('**Kalın** *Eğik* ~~<u>Çizili</u>~~');
    expect(md).toContain('5. Beşinci madde\n\n  Devam paragrafı\n  - Alt madde\n6. Altıncı madde\n  > Alıntı notu');
    expect(md).toContain('```python\ndef f():\n    return 42\n```');
    expect(md).toContain('```python\ndef selam():\n    return "merhaba"\n```');
    expect(md).not.toContain('pythondef');
    expect(md).toContain('```\necho "hello"\n```');
    expect(md).toContain('```\nplain\ncode_line()\n```');
    expect(md).not.toContain('Copy');
    expect(md).toContain('---');
    expect(md).toContain('| Formül | Not |\n| --- | --- |\n| $x^2 + y^2$ | $a_1$ |');
    expect(md).not.toContain('x2+y2');
  });

  it('recognizes inline-styled spans in processSmartPaste and supports mobile beforeinput fallback via processSmartPasteInput', () => {
    const styledHtmlPaste = processSmartPaste(
      createMockClipboard({
        html: '<span style="font-weight: 700">Mobil</span> <span style="font-style: italic">Not</span>',
        plain: 'Mobil Not',
      }),
    );
    expect(styledHtmlPaste).toBe('**Mobil** *Not*');

    const mobileBeforeInput = processSmartPasteInput(
      null,
      'Başlık\u200B\u2028• Birinci\u00A0madde\n\n\n• İkinci madde',
    );
    expect(mobileBeforeInput).toBe('Başlık\n- Birinci madde\n- İkinci madde');

    const emptyDataTransferWithFallback = processSmartPasteInput(
      createMockClipboard({}),
      '\\(x = 5\\)',
    );
    expect(emptyDataTransferWithFallback).toBe('$x = 5$');

    expect(processSmartPasteInput(null, '')).toBeNull();
  });

  it('cleans and renders all 38 read-only .md corpus files without LaTeX errors or multi-blank-line gaps', () => {
    if (!fs.existsSync(CORPUS_DIR)) {
      throw new Error(`Korpus klasörüne erişilemiyor: ${CORPUS_DIR}`);
    }

    const entries = fs
      .readdirSync(CORPUS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .map((entry) => entry.name)
      .sort();

    expect(entries.length).toBeGreaterThanOrEqual(38);

    const errors: Array<{ file: string; issue: string }> = [];

    for (const fileName of entries) {
      const fullPath = path.join(CORPUS_DIR, fileName);
      const raw = fs.readFileSync(fullPath, 'utf8');
      const cleaned = cleanMarkdownSpacing(raw);
      expect(cleaned.trim().length).toBeGreaterThan(0);

      // Verify no 3+ consecutive newlines exist outside fenced code blocks
      const fenceRanges = findFencedCodeRanges(cleaned);
      let cursor = 0;
      for (const range of fenceRanges) {
        const outside = cleaned.slice(cursor, range.from);
        if (/\n{3,}/.test(outside)) {
          errors.push({ file: fileName, issue: 'triple-newline-outside-fence' });
        }
        cursor = range.to;
      }
      if (/\n{3,}/.test(cleaned.slice(cursor))) {
        errors.push({ file: fileName, issue: 'triple-newline-tail' });
      }

      const html = renderMarkdownWithLatex(cleaned);
      if (
        html.includes('katex-error') ||
        html.includes('defterim-latex-error') ||
        html.toLowerCase().includes('#cc0000')
      ) {
        errors.push({ file: fileName, issue: 'latex-render-error' });
      }
    }

    expect(errors).toEqual([]);
  });

  it('auto-fixes OneNote lecture note artifacts while leaving fenced code blocks untouched', () => {
    const raw = [
      '## 1. Anayasal çalışma hakları',
      '',
      '## devam eden başlık',
      '',
      '**kalın** **metin** ve [Denklem] Bru¨t I˙s¸ letme Sermayesi, 𝑡𝑡t, 𝑖𝑖i, 𝐶∗𝐶^ * C∗',
      '',
      '•',
      'İlk madde',
      '',
      '1.',
      'Numaralı madde',
      '',
      'Dönem\tÖzellik',
      'Endüstri 1.0\tBuhar makinesi',
      'Endüstri 2.0\tElektrik',
      '',
      'Ana içeriğe atla',
      '',
      '```txt',
      '**dokunma** **buna** [Denklem] 𝑡𝑡t',
      'Ana içeriğe atla',
      '```',
    ].join('\n');

    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toContain('## 1. Anayasal çalışma hakları devam eden başlık');
    expect(cleaned).toContain('**kalın metin**');
    expect(cleaned).toContain('Brüt İşletme Sermayesi');
    expect(cleaned).not.toContain('[Denklem] Brüt');
    expect(cleaned).toContain(', t, i, C*');
    expect(cleaned).toContain('- İlk madde');
    expect(cleaned).toContain('1. Numaralı madde');
    expect(cleaned).toContain('| Dönem | Özellik |\n| --- | --- |\n| Endüstri 1.0 | Buhar makinesi |\n| Endüstri 2.0 | Elektrik |');
    expect(cleaned).toContain('```txt\n**dokunma** **buna** [Denklem] 𝑡𝑡t\nAna içeriğe atla\n```');
    // Footer outside code block should be stripped
    expect(cleaned.split('```')[0]).not.toContain('Ana içeriğe atla');
  });

  it('prevents duplicate "1. 1." ordered prefixes and merges/renumbers repeated "1." lists', () => {
    // 1. HTML <ol> with duplicate numbers inside <li>
    const dupHtml = '<ol><li>1. Birinci</li><li>2. İkinci</li><li>**3.** Üçüncü</li></ol>';
    expect(htmlToCleanMarkdown(dupHtml)).toBe('1. Birinci\n2. İkinci\n3. Üçüncü');

    // 2. Consecutive HTML <ol> elements separated by empty spacer
    const splitOlHtml = '<ol><li>A</li></ol><p>&nbsp;</p><ol><li>B</li></ol><ol><li>C</li></ol>';
    expect(htmlToCleanMarkdown(splitOlHtml)).toBe('1. A\n2. B\n3. C');

    // 3. Plain-text repeated "1." runs (adjacent and blank-line separated)
    expect(cleanMarkdownSpacing('1. A\n1. B\n1. C')).toBe('1. A\n2. B\n3. C');
    expect(cleanMarkdownSpacing('1. A\n\n1. B\n\n1. C')).toBe('1. A\n2. B\n3. C');

    // 4. Plain-text duplicate prefix on same line (leaving "1. 1.1. Alt Başlık" intact)
    expect(cleanMarkdownSpacing('1. 1. Madde\n2. 2) İkinci')).toBe('1. Madde\n2. İkinci');
    expect(cleanMarkdownSpacing('1. 1.1. Alt Başlık')).toBe('1. 1.1. Alt Başlık');

    // 5. Deliberate section reset preserved
    expect(cleanMarkdownSpacing('1. Birinci\n2. İkinci\n\n1. Yeni Bölüm')).toBe(
      '1. Birinci\n2. İkinci\n\n1. Yeni Bölüm',
    );
  });

  it('Smart Paste v2 joins broken PDF prose lines, OneNote mid-sentence splits, and stray double spaces safely', () => {
    const raw = [
      'Bu cümle sayfa kenarında',
      'ortadan bölünmüş  ve  çift boşluklu duruyor.',
      '',
      'İkinci paragraf baştan',
      '',
      'sona OneNote tarafından ikiye bölünmüş.',
      '',
      'Kısa Başlık:',
      'Altında ayrı satır.',
      '',
      '- Madde 1',
      '- Madde 2',
      '',
      '```',
      '197 SAYIM   VE   TESELLÜM    1.000',
      'alt satır olduğu gibi kalmalı',
      '```',
    ].join('\n');

    const cleaned = cleanMarkdownSpacing(raw);
    expect(cleaned).toContain(
      'Bu cümle sayfa kenarında ortadan bölünmüş ve çift boşluklu duruyor.',
    );
    expect(cleaned).toContain(
      'İkinci paragraf baştan sona OneNote tarafından ikiye bölünmüş.',
    );
    expect(cleaned).toContain('Kısa Başlık:\nAltında ayrı satır.');
    expect(cleaned).toContain('- Madde 1\n- Madde 2');
    expect(cleaned).toContain('197 SAYIM   VE   TESELLÜM    1.000\nalt satır olduğu gibi kalmalı');
  });

  it('pastes raw Markdown copied from <pre><code> boxes or editors cleanly without fencing or bolding headings', () => {
    const mdPlain = [
      '# İnsan Kaynakları Yönetimi [11]',
      '',
      '> **Kaynak:** Ses kaydı',
      '',
      '## 1. İKBS',
      '',
      '| Aşama | Karşılığı |',
      '| --- | --- |',
      '| Girdi | Ham veri |',
    ].join('\n');

    // 1. From a Markdown code box (<pre><code>)
    const fromCodeBox = processSmartPaste(
      createMockClipboard({
        html: `<pre><code class="language-markdown">${mdPlain}</code></pre>`,
        plain: mdPlain,
      }),
    );
    expect(fromCodeBox).not.toContain('```');
    expect(fromCodeBox).toContain('# İnsan Kaynakları Yönetimi [11]');
    expect(fromCodeBox).toContain('> **Kaynak:** Ses kaydı');
    expect(fromCodeBox).toContain('| Aşama | Karşılığı |\n| --- | --- |\n| Girdi | Ham veri |');

    // 2. From VS Code / syntax-highlighted editor HTML
    const fromEditor = processSmartPaste(
      createMockClipboard({
        html: '<div><span style="font-weight: bold"># Başlık</span></div><div><span style="font-weight: bold">## Alt Başlık</span></div>',
        plain: '# Başlık\n## Alt Başlık',
      }),
    );
    expect(fromEditor).toBe('# Başlık\n## Alt Başlık');

    // 3. Already bold-wrapped ATX headings fixed by cleanMarkdownSpacing ("Metni Düzenle")
    expect(cleanMarkdownSpacing('**# Başlık**\n\n**## 1. Konu**\n\n**#** **Bölünmüş**')).toBe(
      '# Başlık\n\n## 1. Konu\n\n# Bölünmüş',
    );

    // 4. Real Python code box MUST remain a fenced code block
    const pyPlain = '# comment\ndef f(): return 1';
    const fromPyCodeBox = processSmartPaste(
      createMockClipboard({
        html: `<pre><code class="language-python">${pyPlain}</code></pre>`,
        plain: pyPlain,
      }),
    );
    expect(fromPyCodeBox).toBe('```python\n# comment\ndef f(): return 1\n```');
  });

  it('preserves line breaks and alignment inside <pre><code> ASCII diagrams (div, br, fenced)', () => {
    const divDiagramHtml =
      '<pre><code><div>  i ^     BP_sol    BP0</div><div>    |       /        /</div><div>    +---------------&gt; Y</div></code></pre>';
    const fromDivs = htmlToCleanMarkdown(divDiagramHtml);
    expect(fromDivs).toBe(
      '```\n  i ^     BP_sol    BP0\n    |       /        /\n    +---------------> Y\n```',
    );

    const brDiagramHtml =
      '<pre><code>  i ^   \\ IS        / LM<br> i0 +-----• E------/<br>    +--------------&gt; Y</code></pre>';
    const fromBr = htmlToCleanMarkdown(brDiagramHtml);
    expect(fromBr).toBe(
      '```\n  i ^   \\ IS        / LM\n i0 +-----• E------/\n    +--------------> Y\n```',
    );

    const fencedAscii = [
      'Bu düz paragraf',
      'alt satıra devam ediyor.',
      '',
      '```',
      '  i ^      \\ IS               / LM',
      '    |       \\                /',
      ' i0 +--------• E------------/',
      '    +----------------------> Y',
      '```',
    ].join('\n');
    const cleaned = cleanMarkdownSpacing(fencedAscii);
    expect(cleaned).toContain('Bu düz paragraf alt satıra devam ediyor.');
    expect(cleaned).toContain(
      '```\n  i ^      \\ IS               / LM\n    |       \\                /\n i0 +--------• E------------/\n    +----------------------> Y\n```',
    );
  });
});
