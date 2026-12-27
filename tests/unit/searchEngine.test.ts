import { describe, expect, it } from 'vitest';
import type { Notebook, Page, Section } from '../../src/types/models';
import {
  findMatchesInText,
  normalizeTurkish,
  searchAllPages,
} from '../../src/utils/searchEngine';

const makePage = (id: string, sectionId: string, title: string, content: string, updatedAt = 100): Page => ({
  id,
  sectionId,
  title,
  content,
  pinned: false,
  order: 0,
  createdAt: updatedAt,
  updatedAt,
  revision: 1,
  contentHash: '0000000000000000',
});

describe('searchEngine (Türkçe uyumlu arama)', () => {
  it('Türkçe karakterlerde 1:1 uzunluk koruyarak normalize eder', () => {
    const sample = 'İSTANBUL ışıkları Şeker ĞÜÇÖÇ';
    const norm = normalizeTurkish(sample);
    expect(norm.length).toBe(sample.length);
    expect(norm).toBe('istanbul isiklari seker gucoc');
  });

  it('büyük/küçük harf ve Türkçe aksan duyarsız arar, kesin index döndürür', () => {
    const content = 'Giriş: Finansal Yönetim ve İSKONTO oranı hesaplama. finansal yonetim önemlidir.';
    const matches = findMatchesInText(content, 'finansal yonetim');
    expect(matches.length).toBe(2);
    expect(content.slice(matches[0].start, matches[0].end)).toBe('Finansal Yönetim');
    expect(content.slice(matches[1].start, matches[1].end)).toBe('finansal yonetim');
    expect(matches[0].matchText).toBe('Finansal Yönetim');
  });

  it('İ/I/ı ayrımında offset kayması yapmaz', () => {
    const content = 'İkinci İhtimal: İskonto, Kâr ve Şüpheli Alacaklar (128).';
    const matches = findMatchesInText(content, 'supheli alacaklar');
    expect(matches.length).toBe(1);
    expect(content.slice(matches[0].start, matches[0].end)).toBe('Şüpheli Alacaklar');
  });

  it('birleşik noktalı i\u0307 sorgusunu da eşleştirir', () => {
    const content = 'İnsan Kaynakları Yönetimi';
    const matches = findMatchesInText(content, 'i\u0307nsan kaynaklari');
    expect(matches.length).toBe(1);
    expect(matches[0].matchText).toBe('İnsan Kaynakları');
  });

  it('çoklu sayfa aramasında başlık eşleşmelerini öne alır ve içerik yoğunluğuna göre sıralar', () => {
    const notebooks: Notebook[] = [
      { id: 'nb1', title: 'Kişisel Notlarım', color: '#7719AA', order: 0, createdAt: 1, updatedAt: 1, revision: 1 },
    ];
    const sections: Section[] = [
      { id: 's1', notebookId: 'nb1', title: 'Finans', color: '#2E75B5', order: 0, createdAt: 1, updatedAt: 1, revision: 1 },
      { id: 's2', notebookId: 'nb1', title: 'Muhasebe', color: '#D83B01', order: 1, createdAt: 1, updatedAt: 1, revision: 1 },
    ];
    const pages: Page[] = [
      makePage('p1', 's2', 'Genel Not', 'Burada amortisman sadece bir kez geçer.', 10),
      makePage('p2', 's2', 'Dönem Sonu', 'Amortisman kaydı ve birikmiş amortisman hesabı ve amortisman tutarı.', 20),
      makePage('p3', 's1', 'Amortisman Rehberi', 'Kısa açıklama.', 5),
      { ...makePage('p4', 's1', 'Silinmiş Amortisman', 'Amortisman', 99), deletedAt: 100 },
    ];

    const res = searchAllPages(pages, sections, notebooks, 'amortisman');
    expect(res.map((r) => r.page.id)).toEqual(['p3', 'p2', 'p1']);
    expect(res[0].titleMatched).toBe(true);
    expect(res[0].notebookTitle).toBe('Kişisel Notlarım');
    expect(res[0].sectionTitle).toBe('Finans');
    expect(res[1].totalMatches).toBe(3);
    expect(res[1].snippets.length).toBe(3);
  });

  it('scopePageId verildiğinde yalnızca o notta arar', () => {
    const notebooks: Notebook[] = [];
    const sections: Section[] = [];
    const pages: Page[] = [
      makePage('p1', 's1', 'Birinci', 'Bilanço nedir?'),
      makePage('p2', 's1', 'İkinci', 'Bilanço tablosu'),
    ];
    const res = searchAllPages(pages, sections, notebooks, 'bilanco', { scopePageId: 'p2' });
    expect(res.length).toBe(1);
    expect(res[0].page.id).toBe('p2');
  });
});
