import katex from 'katex';
import type { LatexRenderResult } from '../types/contracts';

export interface MathSpan {
  from: number;
  to: number;
  contentFrom: number;
  contentTo: number;
  source: string;
  displayMode: boolean;
  multiline: boolean;
}

export interface ExtractedMathResult {
  maskedText: string;
  spans: MathSpan[];
  tokens: string[];
}

const MAX_CACHE_ENTRIES = 2000;
const latexCache = new Map<string, LatexRenderResult>();

function makeCacheKey(source: string, displayMode: boolean): string {
  return `${displayMode ? 'D' : 'I'}:${source}`;
}

export function clearLatexCache(): void {
  latexCache.clear();
}

export function getLatexCacheSize(): number {
  return latexCache.size;
}

function setLruEntry(key: string, value: LatexRenderResult): void {
  if (latexCache.has(key)) {
    latexCache.delete(key);
  } else if (latexCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = latexCache.keys().next().value;
    if (oldestKey !== undefined) {
      latexCache.delete(oldestKey);
    }
  }
  latexCache.set(key, value);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractKatexErrorMessage(html: string): string | undefined {
  const match = html.match(/class="katex-error"[^>]*title="([^"]*)"/);
  if (match?.[1]) {
    return match[1]
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }
  return undefined;
}

export function renderLatex(source: string, displayMode: boolean, useCache = true): LatexRenderResult {
  const trimmed = source.trim();
  const key = makeCacheKey(trimmed, displayMode);
  if (useCache) {
    const cached = latexCache.get(key);
    if (cached) {
      // Refresh LRU recency
      latexCache.delete(key);
      latexCache.set(key, cached);
      return cached;
    }
  }

  if (trimmed.length === 0) {
    const emptyResult: LatexRenderResult = {
      html: '',
      error: false,
      source: trimmed,
      displayMode,
    };
    if (useCache) setLruEntry(key, emptyResult);
    return emptyResult;
  }

  try {
    const html = katex.renderToString(trimmed, {
      displayMode,
      strict: false,
      throwOnError: false,
      trust: false,
      errorColor: '#cc0000',
      output: 'htmlAndMathml',
    });

    const hasError = html.includes('katex-error') || html.toLowerCase().includes('#cc0000');
    const result: LatexRenderResult = {
      html,
      error: hasError,
      errorMessage: hasError ? extractKatexErrorMessage(html) ?? 'LaTeX sözdizimi hatası' : undefined,
      source: trimmed,
      displayMode,
    };
    if (useCache) setLruEntry(key, result);
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'LaTeX işleme hatası';
    const fallbackHtml = `<span class="defterim-latex-error" title="${escapeHtml(msg)}">${escapeHtml(trimmed)}</span>`;
    const errResult: LatexRenderResult = {
      html: fallbackHtml,
      error: true,
      errorMessage: msg,
      source: trimmed,
      displayMode,
    };
    if (useCache) setLruEntry(key, errResult);
    return errResult;
  }
}

interface LineInfo {
  start: number;
  end: number; // index of \n or text.length
  text: string;
}

function splitLinesWithOffsets(text: string): LineInfo[] {
  const lines: LineInfo[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      lines.push({
        start,
        end: i,
        text: text.slice(start, i),
      });
      start = i + 1;
    }
  }
  lines.push({
    start,
    end: text.length,
    text: text.slice(start),
  });
  return lines;
}

interface FenceMatch {
  char: '`' | '~';
  length: number;
}

function stripBlockquotePrefix(line: string): string {
  return line.replace(/^(?:\s{0,3}>\s?)+/, '');
}

function parseOpeningFence(rawLine: string): FenceMatch | null {
  const line = stripBlockquotePrefix(rawLine).replace(/\r$/, '');
  const m = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
  if (!m) return null;
  const marker = m[1];
  const info = m[2];
  const char = marker[0] as '`' | '~';
  if (char === '`' && info.includes('`')) {
    return null;
  }
  return { char, length: marker.length };
}

function isClosingFence(rawLine: string, fence: FenceMatch): boolean {
  const line = stripBlockquotePrefix(rawLine).replace(/\r$/, '');
  const m = line.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
  if (!m) return false;
  return m[1][0] === fence.char && m[1].length >= fence.length;
}

/**
 * Returns character ranges [from, to) of fenced code blocks so math parsing
 * never enters code fences.
 */
export function findFencedCodeRanges(text: string): Array<{ from: number; to: number }> {
  const lines = splitLinesWithOffsets(text);
  const ranges: Array<{ from: number; to: number }> = [];
  let activeFence: FenceMatch | null = null;
  let fenceStart = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!activeFence) {
      const opening = parseOpeningFence(line.text);
      if (opening) {
        activeFence = opening;
        fenceStart = line.start;
      }
    } else if (isClosingFence(line.text, activeFence)) {
      const endOffset = line.end < text.length ? line.end + 1 : line.end;
      ranges.push({ from: fenceStart, to: endOffset });
      activeFence = null;
    }
  }

  if (activeFence) {
    ranges.push({ from: fenceStart, to: text.length });
  }

  return ranges;
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text.charCodeAt(i) === 92; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function isWhitespaceChar(ch: string | undefined): boolean {
  return ch === undefined || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isDigitChar(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9';
}

function countRun(text: string, start: number, charCode: number): number {
  let len = 0;
  while (start + len < text.length && text.charCodeAt(start + len) === charCode) {
    len++;
  }
  return len;
}

function findClosingBackticks(text: string, from: number, tickCount: number, limit: number): number {
  let i = from;
  while (i < limit) {
    if (text.charCodeAt(i) === 96) {
      const runLen = countRun(text, i, 96);
      if (runLen === tickCount) {
        return i + runLen;
      }
      i += runLen;
    } else {
      i++;
    }
  }
  return -1;
}

function cleanMathSource(raw: string, multiline: boolean): string {
  if (!multiline) {
    return raw.trim();
  }
  const lines = raw.split(/\r?\n/);
  const cleaned = lines.map((line) => line.replace(/^\s*>\s?/, ''));
  return cleaned.join('\n').trim();
}

export function findMathSpans(text: string): MathSpan[] {
  if (!text || !text.includes('$')) {
    return [];
  }

  const fenceRanges = findFencedCodeRanges(text);
  const spans: MathSpan[] = [];

  let fenceIdx = 0;
  let i = 0;
  const len = text.length;

  const getNextFenceLimit = (pos: number): number => {
    while (fenceIdx < fenceRanges.length && fenceRanges[fenceIdx].to <= pos) {
      fenceIdx++;
    }
    if (fenceIdx < fenceRanges.length && fenceRanges[fenceIdx].from > pos) {
      return fenceRanges[fenceIdx].from;
    }
    return len;
  };

  while (i < len) {
    while (fenceIdx < fenceRanges.length && fenceRanges[fenceIdx].to <= i) {
      fenceIdx++;
    }
    if (fenceIdx < fenceRanges.length && i >= fenceRanges[fenceIdx].from && i < fenceRanges[fenceIdx].to) {
      i = fenceRanges[fenceIdx].to;
      continue;
    }

    const code = text.charCodeAt(i);

    // Protect inline code spans (`...`, ``...``)
    if (code === 96 && !isEscaped(text, i)) {
      const tickCount = countRun(text, i, 96);
      const fenceLimit = getNextFenceLimit(i);
      // Inline code cannot cross blank lines
      const blankLineMatch = text.slice(i + tickCount, fenceLimit).search(/\r?\n\s*\r?\n/);
      const searchLimit = blankLineMatch === -1 ? fenceLimit : i + tickCount + blankLineMatch;
      const closePos = findClosingBackticks(text, i + tickCount, tickCount, searchLimit);
      if (closePos !== -1) {
        i = closePos;
        continue;
      }
      i += tickCount;
      continue;
    }

    if (code !== 36 || isEscaped(text, i)) {
      i++;
      continue;
    }

    // Check display math $$...$$
    if (i + 1 < len && text.charCodeAt(i + 1) === 36) {
      const contentFrom = i + 2;
      const fenceLimit = getNextFenceLimit(contentFrom);
      let closeStart = -1;
      let j = contentFrom;

      while (j + 1 < fenceLimit) {
        if (text.charCodeAt(j) === 36 && text.charCodeAt(j + 1) === 36 && !isEscaped(text, j)) {
          closeStart = j;
          break;
        }
        j++;
      }

      if (closeStart !== -1) {
        const rawContent = text.slice(contentFrom, closeStart);
        const multiline = rawContent.includes('\n');
        const cleaned = cleanMathSource(rawContent, multiline);
        if (cleaned.length > 0) {
          spans.push({
            from: i,
            to: closeStart + 2,
            contentFrom,
            contentTo: closeStart,
            source: cleaned,
            displayMode: true,
            multiline,
          });
          i = closeStart + 2;
          continue;
        }
      }

      i += 2;
      continue;
    }

    // Inline math $...$ (single line only)
    const contentFrom = i + 1;
    if (contentFrom >= len) {
      break;
    }

    const firstChar = text[contentFrom];
    if (isWhitespaceChar(firstChar)) {
      i++;
      continue;
    }

    // Find end of current line and limit search before any fenced block
    let lineEnd = text.indexOf('\n', contentFrom);
    if (lineEnd === -1) lineEnd = len;
    const fenceLimit = getNextFenceLimit(contentFrom);
    const searchLimit = Math.min(lineEnd, fenceLimit);

    let closePos = -1;
    let j = contentFrom;
    while (j < searchLimit) {
      if (text.charCodeAt(j) === 96 && !isEscaped(text, j)) {
        const tickCount = countRun(text, j, 96);
        const inlineClose = findClosingBackticks(text, j + tickCount, tickCount, searchLimit);
        if (inlineClose !== -1) {
          // Inline code inside what looked like $...$ means opening $ was stray text
          closePos = -1;
          break;
        }
        j += tickCount;
        continue;
      }

      if (text.charCodeAt(j) === 36 && !isEscaped(text, j)) {
        // Do not cross into a display math opener $$
        if (j + 1 < searchLimit && text.charCodeAt(j + 1) === 36) {
          closePos = -1;
          break;
        }
        const prevChar = text[j - 1];
        const nextChar = text[j + 1];
        if (!isWhitespaceChar(prevChar) && !isDigitChar(nextChar)) {
          closePos = j;
          break;
        }
        // If we hit a space-preceded $ (like "$50 ve $100") or digit-followed $, stop
        closePos = -1;
        break;
      }
      j++;
    }

    if (closePos !== -1) {
      const rawContent = text.slice(contentFrom, closePos);
      const cleaned = rawContent.trim();
      if (cleaned.length > 0) {
        spans.push({
          from: i,
          to: closePos + 1,
          contentFrom,
          contentTo: closePos,
          source: cleaned,
          displayMode: false,
          multiline: false,
        });
        i = closePos + 1;
        continue;
      }
    }

    i++;
  }

  return spans;
}

export function extractMathPlaceholders(text: string): ExtractedMathResult {
  const spans = findMathSpans(text);
  if (spans.length === 0) {
    return { maskedText: text, spans: [], tokens: [] };
  }

  let prefix = 'DEFMATHPH';
  while (text.includes(prefix)) {
    prefix += 'X';
  }

  const parts: string[] = [];
  const tokens: string[] = [];
  let cursor = 0;

  for (let idx = 0; idx < spans.length; idx++) {
    const span = spans[idx];
    const token = `${prefix}${idx}END`;
    tokens.push(token);
    parts.push(text.slice(cursor, span.from));
    parts.push(token);
    cursor = span.to;
  }
  parts.push(text.slice(cursor));

  return {
    maskedText: parts.join(''),
    spans,
    tokens,
  };
}
