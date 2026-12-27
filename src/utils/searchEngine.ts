import type { Notebook, Page, Section } from '../types/models';

export interface TextMatch {
  start: number;
  end: number;
  snippetBefore: string;
  matchText: string;
  snippetAfter: string;
}

export interface PageSearchResult {
  page: Page;
  sectionTitle: string;
  notebookTitle: string;
  titleMatched: boolean;
  totalMatches: number;
  snippets: TextMatch[];
}

const CHAR_MAP: Record<string, string> = {
  İ: 'i',
  I: 'i',
  ı: 'i',
  i: 'i',
  Ğ: 'g',
  ğ: 'g',
  Ü: 'u',
  ü: 'u',
  Ş: 's',
  ş: 's',
  Ö: 'o',
  ö: 'o',
  Ç: 'c',
  ç: 'c',
  Â: 'a',
  â: 'a',
  Î: 'i',
  î: 'i',
  Û: 'u',
  û: 'u',
};

/**
 * 1:1 length-preserving Turkish-aware lowercase + diacritic folding.
 * Every UTF-16 code unit maps to exactly 1 UTF-16 code unit so match
 * [start, end] offsets index directly back into the original string.
 */
export function normalizeTurkish(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const mapped = CHAR_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
    } else if (ch >= 'A' && ch <= 'Z') {
      out += String.fromCharCode(ch.charCodeAt(0) + 32);
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Normalize a search query by collapsing combining dot-above (U+0307) that some
 * keyboards emit after 'i', then applying 1:1 Turkish normalization.
 */
export function normalizeSearchQuery(query: string): string {
  const cleaned = query.replace(/\u0307/g, '').trim();
  return normalizeTurkish(cleaned);
}

function buildSnippet(content: string, start: number, end: number, radius = 48): TextMatch {
  const snippetStart = Math.max(0, start - radius);
  const snippetEnd = Math.min(content.length, end + radius);

  let snippetBefore = content.slice(snippetStart, start).replace(/\s+/g, ' ');
  let snippetAfter = content.slice(end, snippetEnd).replace(/\s+/g, ' ');

  if (snippetStart > 0) snippetBefore = `…${snippetBefore.trimStart()}`;
  if (snippetEnd < content.length) snippetAfter = `${snippetAfter.trimEnd()}…`;

  return {
    start,
    end,
    snippetBefore,
    matchText: content.slice(start, end),
    snippetAfter,
  };
}

export function findMatchesInText(
  content: string,
  query: string,
  maxMatches = 500,
): TextMatch[] {
  const normQuery = normalizeSearchQuery(query);
  if (!normQuery || !content) return [];

  const normContent = normalizeTurkish(content);
  const matches: TextMatch[] = [];
  const qLen = normQuery.length;
  let searchFrom = 0;

  while (searchFrom <= normContent.length - qLen && matches.length < maxMatches) {
    const idx = normContent.indexOf(normQuery, searchFrom);
    if (idx === -1) break;
    matches.push(buildSnippet(content, idx, idx + qLen));
    searchFrom = idx + Math.max(1, qLen);
  }

  return matches;
}

export function searchAllPages(
  pages: Page[],
  sections: Section[],
  notebooks: Notebook[],
  query: string,
  options?: { scopePageId?: string | null; maxSnippetsPerPage?: number },
): PageSearchResult[] {
  const normQuery = normalizeSearchQuery(query);
  if (!normQuery) return [];

  const sectionMap = new Map(sections.map((s) => [s.id, s]));
  const notebookMap = new Map(notebooks.map((n) => [n.id, n]));
  const maxSnippets = options?.maxSnippetsPerPage ?? 3;
  const scopePageId = options?.scopePageId ?? null;

  const results: PageSearchResult[] = [];

  for (const page of pages) {
    if (page.deletedAt) continue;
    if (scopePageId && page.id !== scopePageId) continue;

    const titleNorm = normalizeTurkish(page.title || '');
    const titleMatched = titleNorm.includes(normQuery);

    const allMatches = findMatchesInText(page.content || '', query, 500);
    if (!titleMatched && allMatches.length === 0) continue;

    const section = sectionMap.get(page.sectionId);
    const notebook = section ? notebookMap.get(section.notebookId) : undefined;

    results.push({
      page,
      sectionTitle: section?.title ?? 'Genel',
      notebookTitle: notebook?.title ?? 'Defterim',
      titleMatched,
      totalMatches: allMatches.length,
      snippets: allMatches.slice(0, maxSnippets),
    });
  }

  results.sort((a, b) => {
    if (a.titleMatched !== b.titleMatched) {
      return a.titleMatched ? -1 : 1;
    }
    if (b.totalMatches !== a.totalMatches) {
      return b.totalMatches - a.totalMatches;
    }
    return b.page.updatedAt - a.page.updatedAt;
  });

  return results;
}
