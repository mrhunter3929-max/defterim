import { describe, expect, it } from 'vitest';
import {
  cleanMarkdownSpacing,
  htmlToCleanMarkdown,
  processSmartPaste,
} from '../../src/editor/smartPaste';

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
});
