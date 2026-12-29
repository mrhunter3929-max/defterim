const INVISIBLE_CHARS_RE = /[\u200B-\u200F\uFEFF\u00AD]/g;
const LINE_BREAK_RE = /\r\n?|\u2028|\u2029|\u000B/g;
const UNICODE_BULLET_RE = /^([ \t]*)[•▪◦‣●○❖➢➤]\s+/;
const STANDALONE_BULLET_RE = /^[ \t]*[•▪◦‣●○❖➢➤][ \t]*$/;
const STANDALONE_NUMBER_RE = /^[ \t]*(\d+[.)])[ \t]*$/;
const ONENOTE_FOOTER_RE = /^[ \t]*Ana içeriğe atla[ \t]*$/i;
const MATH_DUP_ASCII_RE = /([\u{1D400}-\u{1D7FF}])\1([A-Za-z])/gu;
const MATH_SINGLE_CHAR_RE = /[\u{1D400}-\u{1D7FF}]/gu;

function normalizeTurkishEquationDiacritics(text: string): string {
  if (!/[\u00A8\u00B8\u02D9\u02D8]/.test(text)) {
    return text;
  }
  const normalized = text
    .replace(/([A-Za-z])\u00A8/g, '$1\u0308')
    .replace(/([A-Za-z])\u02D9/g, '$1\u0307')
    .replace(/([A-Za-z])\u02D8/g, '$1\u0306')
    .replace(/([CcSs])\u00B8 ?/g, '$1\u0327');
  return typeof normalized.normalize === 'function' ? normalized.normalize('NFC') : normalized;
}

function convertTabTableBlock(rows: string[]): string {
  const splitRows = rows.map((r) =>
    r.split('\t').map((cell) => cell.trim().replace(/\|/g, '\\|')),
  );
  const colCount = Math.max(...splitRows.map((r) => r.length));
  if (colCount < 2) return rows.join('\n');
  const pad = (r: string[]) => {
    const out = r.slice();
    while (out.length < colCount) out.push('');
    return out;
  };
  const header = pad(splitRows[0]);
  const sep = Array.from({ length: colCount }, () => '---');
  const body = splitRows.slice(1).map(pad);
  return [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

function autoFixOutsideCodeFences(text: string): string {
  // 1. Normalize OneNote PDF spacing diacritics & equation artifacts
  let out = normalizeTurkishEquationDiacritics(text);
  out = out.replace(/\[Denklem\]\s*/g, '');
  out = out.replace(/𝐶[∗*]𝐶\^\s*\*\s*𝐶[∗*]/g, 'C*');
  out = out.replace(/∗/g, '*');
  out = out.replace(MATH_DUP_ASCII_RE, (_full, mathChar: string, asciiChar: string) => {
    const norm = mathChar.normalize('NFKC');
    return norm === asciiChar ? asciiChar : `${norm}${asciiChar}`;
  });
  out = out.replace(MATH_SINGLE_CHAR_RE, (mathChar: string) => mathChar.normalize('NFKC'));

  // 2. Strip OneNote/web footer lines
  out = out
    .split('\n')
    .filter((line) => !ONENOTE_FOOTER_RE.test(line))
    .join('\n');

  // 3. Merge adjacent broken bold markers (**a** **b** -> **a b**)
  let prev: string | null = null;
  while (out !== prev) {
    prev = out;
    out = out.replace(/\*\*([ \t]+)\*\*/g, '$1');
  }

  // 3b. Unwrap bold-wrapped ATX headings (e.g. "**# Başlık**" -> "# Başlık")
  out = out.replace(/^([ \t]*)\*\*(#{1,6}[ \t]+[^\n]+?)\*\*([ \t]*)$/gm, '$1$2$3');

  // 4. Merge accidentally split consecutive headings continuing with a lowercase Turkish letter
  prev = null;
  while (out !== prev) {
    prev = out;
    out = out.replace(
      /^(#{1,4}) ([^\n]+)\n+\1 ([a-zçğıöşü][^\n]*)$/gm,
      '$1 $2 $3',
    );
  }

  // 5. Join standalone bullet/number markers with the following non-empty line,
  //    and convert consecutive tab-separated rows (2+ rows, >= 2 consistent cols) into Markdown tables.
  const lines = out.split('\n');
  const joinedLines: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Check standalone bullet marker
    if (STANDALONE_BULLET_RE.test(line)) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === '') j += 1;
      if (j < lines.length) {
        joinedLines.push(`- ${lines[j].trim()}`);
        i = j + 1;
        continue;
      }
    }

    // Check standalone number marker (e.g. "1." on its own line)
    const numMatch = STANDALONE_NUMBER_RE.exec(line);
    if (numMatch) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === '') j += 1;
      if (j < lines.length) {
        joinedLines.push(`${numMatch[1]} ${lines[j].trim()}`);
        i = j + 1;
        continue;
      }
    }

    // Check consecutive tab-separated table block
    if (line.includes('\t')) {
      const colCount = line.split('\t').length;
      if (colCount >= 2) {
        let j = i + 1;
        while (
          j < lines.length &&
          lines[j].includes('\t') &&
          lines[j].split('\t').length === colCount
        ) {
          j += 1;
        }
        if (j - i >= 2) {
          joinedLines.push(convertTabTableBlock(lines.slice(i, j)));
          i = j;
          continue;
        }
      }
    }

    joinedLines.push(line);
    i += 1;
  }

  // 6. Deduplicate identical repeated ordered-list markers on the same line
  //    (e.g. "1. 1. Madde" -> "1. Madde", while leaving "1. 1.1. Alt Başlık" untouched).
  const dedupedLines = joinedLines.map((line) =>
    line.replace(/^([ \t]*)(\d+)\.\s+(?:\*\*)?\2[.)](?:\*\*)?\s+/, '$1$2. '),
  );

  // 7. Renumber runs of 2+ consecutive "1. " items at the same indentation
  //    (separated by 0 or 1 blank line) into sequential 1., 2., 3., ...
  //    Deliberate section resets (a single "1." after "2.") are preserved.
  const ONE_ITEM_RE = /^([ \t]*)1\.\s+/;
  const normalizeIndent = (ws: string) => ws.replace(/\t/g, '  ').length;

  let k = 0;
  while (k < dedupedLines.length) {
    const startMatch = ONE_ITEM_RE.exec(dedupedLines[k]);
    if (!startMatch) {
      k += 1;
      continue;
    }

    const baseIndent = normalizeIndent(startMatch[1]);
    const runIndices: number[] = [k];
    let probe = k;

    while (probe < dedupedLines.length) {
      let next = probe + 1;
      let blankCount = 0;
      while (next < dedupedLines.length && dedupedLines[next].trim() === '') {
        blankCount += 1;
        next += 1;
      }
      if (blankCount > 1 || next >= dedupedLines.length) break;
      const nextMatch = ONE_ITEM_RE.exec(dedupedLines[next]);
      if (!nextMatch || normalizeIndent(nextMatch[1]) !== baseIndent) break;
      runIndices.push(next);
      probe = next;
    }

    if (runIndices.length >= 2) {
      runIndices.forEach((lineIdx, pos) => {
        dedupedLines[lineIdx] = dedupedLines[lineIdx].replace(
          /^([ \t]*)1\.\s+/,
          `$1${pos + 1}. `,
        );
      });
      k = runIndices[runIndices.length - 1] + 1;
    } else {
      k += 1;
    }
  }

  // 8. Smart Paste v2 — clean stray emphasis/spaces & join broken prose wraps
  //    (strictly skipping math blocks, bare LaTeX, tables, headings, lists,
  //     blockquotes, horizontal rules, and columnar/indented lines).
  const isPlainProse = (line: string): boolean => {
    const s = line.trim();
    if (!s) return false;
    if (s.startsWith('#') || s.startsWith('|') || s.startsWith('>') || s.startsWith('```')) {
      return false;
    }
    if (s.startsWith('$$') || s.endsWith('$$') || s.startsWith('\\')) return false;
    if (/\\(?:text|frac|dfrac|tfrac|sqrt|sum|int|lim|begin|end)\b/.test(s)) return false;
    if (/^[-*_]{3,}$/.test(s)) return false;
    if (/^[ \t]*(?:[-*+]|\d+[.)]|[a-zA-ZçğıöşüÇĞİÖŞÜ][.)])\s+/.test(line)) return false;
    if (/ {4,}/.test(line) || line.startsWith('    ')) return false;
    if (/^(?:\*\*)?(?:Soru\s+\d+|Cevap|Çözüm|Örnek\s+\d+|Not|Kaynak|Uyarı)[:\s(]/.test(s)) {
      return false;
    }
    return true;
  };

  // Strip empty bold/italic noise & collapse adjacent italic markers (*a* *b* -> *a b*)
  const cleanedLines = dedupedLines.map((line) => {
    if (!isPlainProse(line)) return line;
    let s = line.replace(/\*{4,}/g, '');
    // Collapse 2-3 stray spaces between non-space tokens in non-columnar prose
    s = s.replace(/(?<=\S)[ \t]{2,3}(?=\S)/g, ' ');
    // Merge adjacent single-star italic spans: "*a* *b*" -> "*a b*"
    s = s.replace(/(?<!\*)\*([^*\n]+)\*([ \t]+)\*([^*\n]+)\*(?!\*)/g, '*$1$2$3*');
    return s;
  });

  const mergedProse: string[] = [];
  let inDisplayMath = false;
  let mIdx = 0;

  while (mIdx < cleanedLines.length) {
    const line = cleanedLines[mIdx];
    const s = line.trim();

    if (s.startsWith('$$')) {
      const rest = s.slice(2).trim();
      if (!rest.endsWith('$$')) {
        inDisplayMath = !inDisplayMath;
      }
      mergedProse.push(line);
      mIdx += 1;
      continue;
    }
    if (inDisplayMath) {
      mergedProse.push(line);
      mIdx += 1;
      continue;
    }

    // Check accidental OneNote mid-sentence "\n\n" split
    if (!s) {
      const prevLine = mergedProse.length > 0 ? mergedProse[mergedProse.length - 1] : '';
      const nextLine = mIdx + 1 < cleanedLines.length ? cleanedLines[mIdx + 1] : '';
      if (
        prevLine &&
        nextLine &&
        isPlainProse(prevLine) &&
        isPlainProse(nextLine) &&
        /[a-zçğıöşü,;]$/.test(prevLine.trim()) &&
        /^[a-zçğıöşü]/.test(nextLine.trim())
      ) {
        mergedProse[mergedProse.length - 1] = `${prevLine.trimEnd()} ${nextLine.trim()}`;
        mIdx += 2;
        continue;
      }
      mergedProse.push('');
      mIdx += 1;
      continue;
    }

    // Check mid-sentence single-newline wrap between two plain prose lines
    if (mergedProse.length > 0) {
      const prevLine = mergedProse[mergedProse.length - 1];
      const prevTrim = prevLine.trimEnd();
      const shouldJoin =
        prevLine !== '' &&
        isPlainProse(prevLine) &&
        isPlainProse(line) &&
        !prevTrim.endsWith(':') &&
        (/^[a-zçğıöşü]/.test(s) ||
          /[,;]$/.test(prevTrim) ||
          (prevTrim.length >= 55 && !/[.!?:”")]$/u.test(prevTrim)));

      if (shouldJoin) {
        if (/[a-zçğıöşüA-ZÇĞİÖŞÜ]-$/.test(prevTrim) && /^[a-zçğıöşü]/.test(s)) {
          mergedProse[mergedProse.length - 1] = `${prevTrim}${s}`;
        } else {
          mergedProse[mergedProse.length - 1] = `${prevTrim} ${s}`;
        }
        mIdx += 1;
        continue;
      }
    }

    mergedProse.push(line);
    mIdx += 1;
  }

  return mergedProse.join('\n');
}

export function autoFixLectureNoteArtifacts(text: string): string {
  if (!text) return '';
  if (!/(?:^|\n)[ \t]*(?:`{3,}|~{3,})/.test(text)) {
    return autoFixOutsideCodeFences(text);
  }

  const lines = text.split('\n');
  const segments: Array<{ isCode: boolean; lines: string[] }> = [];
  let current: { isCode: boolean; lines: string[] } = { isCode: false, lines: [] };
  let activeFence: { char: '`' | '~'; length: number } | null = null;

  for (const line of lines) {
    if (!activeFence) {
      const openMatch = /^[ \t]*(`{3,}|~{3,})/.exec(line);
      if (openMatch) {
        if (current.lines.length > 0) {
          segments.push(current);
        }
        activeFence = {
          char: openMatch[1][0] as '`' | '~',
          length: openMatch[1].length,
        };
        current = { isCode: true, lines: [line] };
        continue;
      }
      current.lines.push(line);
    } else {
      current.lines.push(line);
      const closeRe = new RegExp(`^[ \\t]*${activeFence.char}{${activeFence.length},}[ \\t]*$`);
      if (closeRe.test(line)) {
        segments.push(current);
        current = { isCode: false, lines: [] };
        activeFence = null;
      }
    }
  }

  if (current.lines.length > 0) {
    segments.push(current);
  }

  return segments
    .map((seg) => (seg.isCode ? seg.lines.join('\n') : autoFixOutsideCodeFences(seg.lines.join('\n'))))
    .join('\n');
}
const LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d+\.)\s+/;
const BLOCKQUOTE_LINE_RE = /^[ \t]*>/;
const BARE_LATEX_CMD_RE =
  /\\(?:text|frac|dfrac|tfrac|sqrt|sum|int|lim|left|right|times|div|approx|leq|geq|neq|pm|cdot)\b/;
const MATH_OP_RE = /[=+\-*/÷×<>≤≥≈±]/;
const RICH_HTML_RE =
  /<(h[1-6]|p|ul|ol|li|table|pre|code|blockquote|strong|b|em|i|u|s|del|mark|a|hr|math)\b|\bkatex\b|font-weight\s*:\s*(?:bold|[6-9]\d{2})\b|font-style\s*:\s*italic\b|text-decoration(?:-line)?\s*:\s*[^;"]*(?:underline|line-through)/i;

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

function splitFencedCodeSegments(text: string): Array<{ isCode: boolean; text: string }> {
  const lines = text.split('\n');
  const segments: Array<{ isCode: boolean; text: string }> = [];
  let buffer: string[] = [];
  let activeFence: FenceMatch | null = null;

  const flush = (isCode: boolean) => {
    if (buffer.length > 0) {
      segments.push({ isCode, text: buffer.join('\n') });
      buffer = [];
    }
  };

  for (const line of lines) {
    if (!activeFence) {
      const opening = parseOpeningFence(line);
      if (opening) {
        flush(false);
        activeFence = opening;
        buffer.push(line);
      } else {
        buffer.push(line);
      }
    } else {
      buffer.push(line);
      if (isClosingFence(line, activeFence)) {
        flush(true);
        activeFence = null;
      }
    }
  }

  flush(activeFence !== null);
  return segments;
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text.charCodeAt(i) === 92; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function countBacktickRun(text: string, start: number): number {
  let len = 0;
  while (start + len < text.length && text.charCodeAt(start + len) === 96) {
    len += 1;
  }
  return len;
}

function findClosingBackticks(text: string, from: number, tickCount: number, limit: number): number {
  let i = from;
  while (i < limit) {
    if (text.charCodeAt(i) === 96) {
      const runLen = countBacktickRun(text, i);
      if (runLen === tickCount) {
        return i + runLen;
      }
      i += runLen;
    } else {
      i += 1;
    }
  }
  return -1;
}

function maskInlineCodeSpans(text: string): {
  masked: string;
  spans: string[];
  tokens: string[];
  prefix: string;
} {
  if (!text.includes('`')) {
    return { masked: text, spans: [], tokens: [], prefix: '' };
  }

  let prefix = 'DEFSMARTCODEPH';
  while (text.includes(prefix)) {
    prefix += 'X';
  }

  const parts: string[] = [];
  const spans: string[] = [];
  const tokens: string[] = [];
  let cursor = 0;
  let i = 0;

  while (i < text.length) {
    if (text.charCodeAt(i) === 96 && !isEscaped(text, i)) {
      const tickCount = countBacktickRun(text, i);
      const blankMatch = text.slice(i + tickCount).search(/\n[ \t]*\n/);
      const limit = blankMatch === -1 ? text.length : i + tickCount + blankMatch;
      const closePos = findClosingBackticks(text, i + tickCount, tickCount, limit);
      if (closePos !== -1) {
        const token = `${prefix}${spans.length}END`;
        spans.push(text.slice(i, closePos));
        tokens.push(token);
        parts.push(text.slice(cursor, i));
        parts.push(token);
        cursor = closePos;
        i = closePos;
        continue;
      }
      i += tickCount;
      continue;
    }
    i += 1;
  }

  if (spans.length === 0) {
    return { masked: text, spans: [], tokens: [], prefix: '' };
  }

  parts.push(text.slice(cursor));
  return { masked: parts.join(''), spans, tokens, prefix };
}

function hasBalancedBraces(line: string): boolean {
  let depth = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

function shouldWrapBareLatexLine(line: string, codePrefix = ''): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (trimmed.includes('$') || trimmed.includes('`')) return false;
  if (codePrefix && trimmed.includes(codePrefix)) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('>') || trimmed.startsWith('|')) return false;
  if (LIST_ITEM_RE.test(trimmed)) return false;
  if (!BARE_LATEX_CMD_RE.test(trimmed)) return false;
  if (!MATH_OP_RE.test(trimmed)) return false;
  if (!hasBalancedBraces(trimmed)) return false;
  return true;
}

interface ListItemInfo {
  indent: number;
  kind: 'ordered' | 'unordered';
  orderNum: number | null;
}

function parseListItem(line: string): ListItemInfo | null {
  const m = /^([ \t]*)(?:([-*+])|(\d+)\.)\s+/.exec(line);
  if (!m) return null;
  const indent = m[1].replace(/\t/g, '  ').length;
  if (m[2]) {
    return { indent, kind: 'unordered', orderNum: null };
  }
  return { indent, kind: 'ordered', orderNum: Number(m[3]) };
}

function findMatchingOuterListItem(
  lines: string[],
  targetIndent: number,
): ListItemInfo | null {
  for (let idx = lines.length - 1; idx >= 0; idx -= 1) {
    const line = lines[idx];
    if (line.trim() === '') continue;
    const info = parseListItem(line);
    if (!info) {
      // Allow indented continuation lines belonging to a nested item
      const leading = /^[ \t]*/.exec(line)?.[0].replace(/\t/g, '  ').length ?? 0;
      if (leading > targetIndent) continue;
      return null;
    }
    if (info.indent <= targetIndent) {
      return info;
    }
  }
  return null;
}

function areCompatibleListItems(
  prevLines: string[],
  prevLine: string,
  nextLine: string,
): boolean {
  const prevInfo = parseListItem(prevLine);
  const nextInfo = parseListItem(nextLine);
  if (!prevInfo || !nextInfo) return false;

  // Indented child item inside a parent list item
  if (nextInfo.indent > prevInfo.indent) {
    return true;
  }

  let effectivePrev = prevInfo;
  if (prevInfo.indent > nextInfo.indent) {
    const outer = findMatchingOuterListItem(prevLines, nextInfo.indent);
    if (!outer) return false;
    effectivePrev = outer;
  }

  if (effectivePrev.indent !== nextInfo.indent) return false;
  if (effectivePrev.kind !== nextInfo.kind) return false;
  if (effectivePrev.kind === 'ordered' && nextInfo.orderNum === 1) {
    return false;
  }
  return true;
}

function shouldCollapseBlankGap(
  prevLines: string[],
  nextLine: string,
): boolean {
  if (prevLines.length === 0) return false;
  const prevLine = prevLines[prevLines.length - 1];
  if (BLOCKQUOTE_LINE_RE.test(prevLine) && BLOCKQUOTE_LINE_RE.test(nextLine)) {
    return true;
  }
  return areCompatibleListItems(prevLines, prevLine, nextLine);
}

function cleanNonCodeSegment(raw: string): string {
  // Strip invisible characters & convert NBSP to regular space
  const normalizedChars = raw
    .replace(/\u00A0/g, ' ')
    .replace(INVISIBLE_CHARS_RE, '');

  // Protect inline `...` and ``...`` code spans before math delimiter conversion
  const { masked, spans: codeSpans, tokens: codeTokens, prefix: codePrefix } =
    maskInlineCodeSpans(normalizedChars);

  // Run enhanced lecture-note artifact cleanup (footers, [Denklem], math duplicates,
  // adjacent bold spans, split headings, standalone bullets/numbers, tab tables)
  const artifactCleaned = autoFixLectureNoteArtifacts(masked);

  // Convert \[ ... \] display math delimiters to $$ ... $$
  let text = artifactCleaned.replace(/\\\[([\s\S]*?)\\\]/g, (_match, expr: string) => {
    const inner = expr.trim();
    if (!inner) return _match;
    return `\n$$\n${inner}\n$$\n`;
  });

  // Convert \( ... \) inline math delimiters to $ ... $
  text = text.replace(/\\\(([^\n]+?)\\\)/g, (_match, expr: string) => {
    const inner = expr.trim();
    if (!inner) return _match;
    return `$${inner}$`;
  });

  // Line-level cleanup (track $$ display-math blocks so inner lines are never double-wrapped)
  const rawLines = text.split('\n');
  const processedLines: string[] = [];
  const isMathLine: boolean[] = [];
  let inDisplayMath = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    let line = rawLines[i].replace(/[ \t]+$/g, '');
    const trimmedCheck = line.trim();

    if (!inDisplayMath) {
      if (trimmedCheck.startsWith('$$')) {
        const rest = trimmedCheck.slice(2);
        if (!rest.includes('$$')) {
          inDisplayMath = true;
        }
        processedLines.push(line);
        isMathLine.push(true);
        continue;
      }
    } else {
      processedLines.push(line);
      isMathLine.push(true);
      if (trimmedCheck === '$$' || trimmedCheck.endsWith('$$')) {
        inDisplayMath = false;
      }
      continue;
    }

    line = line.replace(UNICODE_BULLET_RE, '$1- ');

    if (shouldWrapBareLatexLine(line, codePrefix)) {
      const trimmed = line.trim();
      // Merge immediate continuation line starting with bare LaTeX if previous ended with = / + / - etc.
      if (
        /[=+\-*/÷×]$/.test(trimmed) &&
        i + 1 < rawLines.length &&
        !rawLines[i + 1].includes('$') &&
        !rawLines[i + 1].includes('`') &&
        (!codePrefix || !rawLines[i + 1].includes(codePrefix)) &&
        !rawLines[i + 1].trim().startsWith('$$') &&
        BARE_LATEX_CMD_RE.test(rawLines[i + 1].trim()) &&
        hasBalancedBraces(rawLines[i + 1].trim())
      ) {
        const nextTrimmed = rawLines[i + 1].trim();
        processedLines.push(`$$${trimmed} ${nextTrimmed}$$`);
        isMathLine.push(true);
        i += 1;
        continue;
      }
      processedLines.push(`$$${trimmed}$$`);
      isMathLine.push(true);
      continue;
    }

    processedLines.push(line);
    isMathLine.push(false);
  }

  // Collapse blank gaps between compatible consecutive list items / blockquotes,
  // and collapse 2+ consecutive blank lines outside display-math blocks into 1 blank line.
  const tightLines: string[] = [];
  for (let i = 0; i < processedLines.length; i += 1) {
    if (isMathLine[i] || processedLines[i].trim() !== '') {
      tightLines.push(processedLines[i]);
      continue;
    }

    let nextNonBlank = i;
    while (
      nextNonBlank < processedLines.length &&
      !isMathLine[nextNonBlank] &&
      processedLines[nextNonBlank].trim() === ''
    ) {
      nextNonBlank += 1;
    }

    if (
      nextNonBlank < processedLines.length &&
      !isMathLine[nextNonBlank] &&
      shouldCollapseBlankGap(tightLines, processedLines[nextNonBlank])
    ) {
      i = nextNonBlank - 1;
      continue;
    }

    tightLines.push('');
    i = nextNonBlank - 1;
  }

  let out = tightLines.join('\n').replace(/\n{3,}/g, '\n\n');

  if (codeSpans.length > 0) {
    for (let idx = 0; idx < codeSpans.length; idx += 1) {
      out = out.split(codeTokens[idx]).join(codeSpans[idx]);
    }
  }

  return out;
}

export function cleanMarkdownSpacing(raw: string): string {
  if (!raw) return '';
  const normalized = raw.replace(LINE_BREAK_RE, '\n');
  const segments = splitFencedCodeSegments(normalized);

  const cleanedSegments: Array<{ isCode: boolean; text: string }> = [];
  for (const seg of segments) {
    if (seg.isCode) {
      cleanedSegments.push({ isCode: true, text: seg.text });
    } else {
      cleanedSegments.push({ isCode: false, text: cleanNonCodeSegment(seg.text) });
    }
  }

  // Trim pure-whitespace leading/trailing non-code segments
  while (
    cleanedSegments.length > 0 &&
    !cleanedSegments[0].isCode &&
    cleanedSegments[0].text.trim() === ''
  ) {
    cleanedSegments.shift();
  }
  while (
    cleanedSegments.length > 0 &&
    !cleanedSegments[cleanedSegments.length - 1].isCode &&
    cleanedSegments[cleanedSegments.length - 1].text.trim() === ''
  ) {
    cleanedSegments.pop();
  }

  if (cleanedSegments.length === 0) return '';

  const parts: string[] = [];
  for (let i = 0; i < cleanedSegments.length; i += 1) {
    const seg = cleanedSegments[i];
    if (seg.isCode) {
      parts.push(seg.text);
      continue;
    }

    let text = seg.text;
    const isFirst = i === 0;
    const isLast = i === cleanedSegments.length - 1;

    if (text.trim() === '' && !isFirst && !isLast) {
      // Blank gap between two code blocks -> emit exactly one empty line (join('\n') produces \n\n)
      parts.push('');
      continue;
    }

    if (isFirst) {
      text = text.replace(/^\n+/, '');
    } else if (cleanedSegments[i - 1].isCode) {
      text = text.replace(/^\n{2,}/, '\n');
    }

    if (isLast) {
      text = text.replace(/\n+$/, '');
    } else if (cleanedSegments[i + 1].isCode) {
      text = text.replace(/\n{2,}$/, '\n');
    }

    parts.push(text);
  }

  return parts.join('\n').replace(/^\n+/, '').replace(/\n+$/, '');
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'META', 'LINK', 'TITLE']);
const BLOCK_CONTAINER_TAGS = new Set([
  'BODY',
  'DIV',
  'SECTION',
  'ARTICLE',
  'UL',
  'OL',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'TR',
  'BLOCKQUOTE',
]);
const HTML_BLOCK_ELEMENT_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'BR',
  'DD',
  'DETAILS',
  'DIALOG',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HGROUP',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL',
]);

function isHtmlBlockNode(node: Node | null): boolean {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  return HTML_BLOCK_ELEMENT_TAGS.has((node as Element).tagName.toUpperCase());
}

function isKatexElement(el: Element): { isKatex: boolean; display: boolean } {
  const cls = el.classList;
  if (cls.contains('katex-display')) {
    return { isKatex: true, display: true };
  }
  if (cls.contains('katex')) {
    return { isKatex: true, display: false };
  }
  if (el.tagName.toLowerCase() === 'math') {
    return {
      isKatex: true,
      display: (el.getAttribute('display') || '').toLowerCase() === 'block',
    };
  }
  if (el.hasAttribute('data-tex')) {
    const display =
      el.tagName.toUpperCase() === 'DIV' ||
      cls.contains('math-display') ||
      (el.getAttribute('data-display') || '').toLowerCase() === 'true';
    return { isKatex: true, display };
  }
  return { isKatex: false, display: false };
}

function extractTexAnnotation(el: Element): string | null {
  const annotation = el.querySelector('annotation[encoding="application/x-tex"]');
  if (annotation && annotation.textContent && annotation.textContent.trim().length > 0) {
    return annotation.textContent.trim();
  }
  const fallbackAnnotation = el.querySelector('annotation');
  if (
    fallbackAnnotation &&
    fallbackAnnotation.textContent &&
    fallbackAnnotation.textContent.trim().length > 0
  ) {
    return fallbackAnnotation.textContent.trim();
  }
  const dataTex =
    el.getAttribute('data-tex') ?? el.querySelector('[data-tex]')?.getAttribute('data-tex');
  if (dataTex && dataTex.trim().length > 0) {
    return dataTex.trim();
  }
  const alttext =
    el.getAttribute('alttext') ?? el.querySelector('math[alttext]')?.getAttribute('alttext');
  if (alttext && alttext.trim().length > 0) {
    return alttext.trim();
  }
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim().length > 0) {
    return ariaLabel.trim();
  }
  return null;
}

function escapeTableCell(text: string): string {
  return text
    .replace(/\u00A0/g, ' ')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(LINE_BREAK_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function convertTableToMarkdown(tableEl: Element): string {
  const rows = Array.from(tableEl.querySelectorAll('tr'));
  if (rows.length === 0) return '';

  const matrix: string[][] = rows.map((tr) =>
    Array.from(tr.children)
      .filter((child) => {
        const tag = child.tagName.toUpperCase();
        return tag === 'TH' || tag === 'TD';
      })
      .map((cell) => escapeTableCell(convertChildren(cell, 0, true)))
  );

  const nonEmpty = matrix.filter((row) => row.length > 0);
  if (nonEmpty.length === 0) return '';

  const colCount = Math.max(...nonEmpty.map((r) => r.length));
  if (colCount === 0) return '';

  const normalizeRow = (row: string[]): string[] => {
    const out = row.slice();
    while (out.length < colCount) out.push('');
    return out;
  };

  const header = normalizeRow(nonEmpty[0]);
  const separator = Array.from({ length: colCount }, () => '---');
  const body = nonEmpty.slice(1).map(normalizeRow);

  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ];

  return `\n\n${lines.join('\n')}\n\n`;
}

const PRE_COPY_CONTROL_SELECTOR =
  'button, [role="button"], [aria-label*="copy" i], [aria-label*="kopyala" i], [data-testid*="copy" i], .copy-button';
const PRE_HEADER_LANG_RE = /^[a-zA-Z0-9_+-]{1,24}$/;
const PRE_IGNORED_LABEL_RE = /^(copy|copied|copy code|kopyala|kopyalandı)$/i;

function getNonControlText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll(`${PRE_COPY_CONTROL_SELECTOR}, svg`).forEach((n) => n.remove());
  return (clone.textContent ?? '').replace(/\u00A0/g, ' ').trim();
}

function findPreHeaderContainers(rootEl: Element): Element[] {
  const containers = new Set<Element>();

  rootEl.querySelectorAll('.code-header').forEach((el) => {
    if (el !== rootEl) containers.add(el);
  });

  const controls = Array.from(rootEl.querySelectorAll(PRE_COPY_CONTROL_SELECTOR));
  for (const control of controls) {
    let best: Element | null = null;
    let cur: Element | null = control.parentElement;

    while (cur && cur !== rootEl) {
      if (cur.querySelector('code')) break;
      const nonControl = getNonControlText(cur);
      if (
        nonControl.length === 0 ||
        (!nonControl.includes('\n') && PRE_HEADER_LANG_RE.test(nonControl))
      ) {
        best = cur;
        cur = cur.parentElement;
      } else {
        break;
      }
    }

    if (best) {
      containers.add(best);
    }
  }

  return Array.from(containers);
}

function detectCodeLanguage(preEl: Element): string {
  const codeEl = preEl.querySelector('code');
  const candidates = [preEl.className, codeEl?.className ?? ''];
  for (const cls of candidates) {
    const match = /\b(?:language|lang)-([a-zA-Z0-9_+-]+)\b/.exec(cls);
    if (match) return match[1];
  }

  const attrLang =
    codeEl?.getAttribute('data-language') ??
    codeEl?.getAttribute('data-lang') ??
    preEl.getAttribute('data-language') ??
    preEl.getAttribute('data-lang');
  if (attrLang && /^[a-zA-Z0-9_+-]+$/.test(attrLang.trim())) {
    return attrLang.trim();
  }

  if (codeEl) {
    // Check header label sibling inside Claude/ChatGPT <pre> blocks before <code>
    const headerCandidates = Array.from(preEl.querySelectorAll('span, div'));
    for (const node of headerCandidates) {
      if (node.contains(codeEl) || codeEl.contains(node)) continue;
      if (node.querySelector('button')) continue;
      const txt = (node.textContent ?? '').trim();
      if (
        txt.length > 0 &&
        PRE_HEADER_LANG_RE.test(txt) &&
        !PRE_IGNORED_LABEL_RE.test(txt)
      ) {
        return txt.toLowerCase();
      }
    }
  } else {
    const headerContainers = findPreHeaderContainers(preEl);
    for (const container of headerContainers) {
      const txt = getNonControlText(container);
      if (txt.length > 0 && PRE_HEADER_LANG_RE.test(txt) && !PRE_IGNORED_LABEL_RE.test(txt)) {
        return txt.toLowerCase();
      }
    }
  }

  return '';
}

const PRE_LINE_WRAPPER_TAGS = new Set(['DIV', 'P', 'LI', 'TR']);

function isPreLineWrapper(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (PRE_LINE_WRAPPER_TAGS.has(tag)) return true;
  if (tag === 'SPAN') {
    const cls = el.getAttribute('class') ?? '';
    if (/(?:^|\s)(?:line|cm-line|code-line|hljs-line|token-line)(?:\s|$)/i.test(cls)) {
      return true;
    }
    const style = el.getAttribute('style') ?? '';
    if (/display\s*:\s*block\b/i.test(style)) {
      return true;
    }
  }
  return false;
}

function extractStructuredPreText(root: Node): string {
  if (root.nodeType === 3) {
    return root.nodeValue ?? '';
  }
  if (root.nodeType !== 1) {
    return '';
  }
  const el = root as Element;
  if (el.tagName.toUpperCase() === 'BR') {
    return '\n';
  }

  let out = '';
  const children = Array.from(el.childNodes);
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    const isBlock = child.nodeType === 1 && isPreLineWrapper(child as Element);
    if (isBlock && out.length > 0 && !out.endsWith('\n')) {
      out += '\n';
    }
    const childText = extractStructuredPreText(child);
    out += childText;
    if (isBlock && i < children.length - 1 && !out.endsWith('\n')) {
      out += '\n';
    }
  }
  return out;
}

function extractPreCodeText(preEl: Element): string {
  const codeEls = Array.from(preEl.querySelectorAll('code'));
  let rawCode = '';

  if (codeEls.length === 1) {
    rawCode = extractStructuredPreText(codeEls[0]);
  } else if (codeEls.length > 1) {
    // Prefer top-level <code> elements not nested inside another <code>
    const topCodeEls = codeEls.filter(
      (el) => !el.parentElement || el.parentElement.closest('code') === null,
    );
    rawCode = topCodeEls
      .map((el) => extractStructuredPreText(el))
      .join(topCodeEls.length > 1 ? '\n' : '');
  } else {
    const clone = preEl.cloneNode(true) as Element;
    for (const header of findPreHeaderContainers(clone)) {
      header.remove();
    }
    clone.querySelectorAll(PRE_COPY_CONTROL_SELECTOR).forEach((btn) => btn.remove());
    rawCode = extractStructuredPreText(clone);
  }

  return rawCode
    .replace(LINE_BREAK_RE, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(/^\n+|\n+$/g, '');
}

function formatPreBlock(preEl: Element): string {
  const lang = detectCodeLanguage(preEl);
  const codeText = extractPreCodeText(preEl);
  let fenceLen = 3;
  const backtickRuns = codeText.match(/`+/g);
  if (backtickRuns) {
    for (const run of backtickRuns) {
      if (run.length >= fenceLen) {
        fenceLen = run.length + 1;
      }
    }
  }
  const fence = '`'.repeat(fenceLen);
  return `\n\n${fence}${lang}\n${codeText}\n${fence}\n\n`;
}

function wrapInlineMarker(content: string, marker: string, closingMarker = marker): string {
  if (!content) return '';
  const lead = /^\s*/.exec(content)?.[0] ?? '';
  const trail = /\s*$/.exec(content)?.[0] ?? '';
  const inner = content.trim();
  if (!inner) return content;
  return `${lead}${marker}${inner}${closingMarker}${trail}`;
}

function applyInlineCssStyles(el: Element, content: string): string {
  if (!content || !content.trim()) return content;
  const style = el.getAttribute('style');
  if (!style) return content;

  let out = content;

  // Underline / line-through via text-decoration or text-decoration-line
  const textDecMatch = /\btext-decoration(?:-line)?\s*:\s*([^;]+)/i.exec(style);
  if (textDecMatch) {
    const decVal = textDecMatch[1].toLowerCase();
    if (decVal.includes('underline')) {
      out = wrapInlineMarker(out, '<u>', '</u>');
    }
    if (decVal.includes('line-through')) {
      out = wrapInlineMarker(out, '~~');
    }
  }

  // Italic
  if (/\bfont-style\s*:\s*italic\b/i.test(style)) {
    out = wrapInlineMarker(out, '*');
  }

  // Bold (bold or numeric 600-900)
  const weightMatch = /\bfont-weight\s*:\s*([a-z0-9]+)/i.exec(style);
  if (weightMatch) {
    const val = weightMatch[1].toLowerCase();
    const numeric = Number.parseInt(val, 10);
    if (val === 'bold' || (Number.isFinite(numeric) && numeric >= 600)) {
      out = wrapInlineMarker(out, '**');
    }
  }

  return out;
}

function indentBlockLines(blockText: string, indentPrefix: string): string {
  return blockText
    .replace(/^\n+|\n+$/g, '')
    .split('\n')
    .map((line) => (line.trim().length > 0 ? `${indentPrefix}${line}` : ''))
    .join('\n');
}

function convertListItem(
  li: Element,
  marker: string,
  depth: number,
  indent: string,
): string[] {
  const contIndent = `${indent}  `;
  type Segment =
    | { kind: 'inline'; text: string }
    | { kind: 'p'; text: string }
    | { kind: 'block'; text: string }
    | { kind: 'list'; text: string };

  const segments: Segment[] = [];
  let inlineParts: string[] = [];

  const flushInline = () => {
    const joined = inlineParts
      .join('')
      .replace(LINE_BREAK_RE, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, ' ')
      .trim();
    inlineParts = [];
    if (joined) {
      segments.push({ kind: 'inline', text: joined });
    }
  };

  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const childEl = child as Element;
      const tag = childEl.tagName.toUpperCase();

      if (tag === 'UL' || tag === 'OL') {
        flushInline();
        const nested = convertListToMarkdown(childEl, tag === 'OL', depth + 1);
        const trimmedNested = nested.replace(/^\n+|\n+$/g, '');
        if (trimmedNested) {
          segments.push({ kind: 'list', text: trimmedNested });
        }
        continue;
      }

      if (tag === 'P') {
        flushInline();
        const pText = convertChildren(childEl, depth, true)
          .replace(LINE_BREAK_RE, '\n')
          .replace(/[ \t]+/g, ' ')
          .replace(/ *\n */g, '\n')
          .trim();
        if (pText) {
          segments.push({ kind: 'p', text: pText });
        }
        continue;
      }

      if (tag === 'PRE' || tag === 'BLOCKQUOTE' || tag === 'TABLE') {
        flushInline();
        const blockMd = convertNode(childEl, depth, true).replace(/^\n+|\n+$/g, '');
        if (blockMd) {
          segments.push({ kind: 'block', text: blockMd });
        }
        continue;
      }

      if (tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE') {
        const hasBlockChild = Array.from(childEl.children).some((c) =>
          ['P', 'UL', 'OL', 'PRE', 'BLOCKQUOTE', 'TABLE', 'DIV'].includes(c.tagName.toUpperCase()),
        );
        if (hasBlockChild) {
          flushInline();
          const innerBlocks = convertChildren(childEl, depth, true).replace(/^\n+|\n+$/g, '');
          if (innerBlocks) {
            segments.push({ kind: 'block', text: innerBlocks });
          }
          continue;
        }
      }
    }

    inlineParts.push(convertNode(child, depth, true));
  }
  flushInline();

  if (segments.length === 0) return [];

  const outLines: string[] = [];
  let emittedFirstLine = false;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!emittedFirstLine && (seg.kind === 'inline' || seg.kind === 'p')) {
      const segLines = seg.text.split('\n');
      let firstLine = segLines[0];
      const orderedNumMatch = /^(\d+)\.\s+$/.exec(marker);
      if (orderedNumMatch) {
        const num = orderedNumMatch[1];
        const dupPrefixRe = new RegExp(`^(?:\\*\\*)?${num}[.)](?:\\*\\*)?\\s+`);
        firstLine = firstLine.replace(dupPrefixRe, '');
      }
      outLines.push(`${indent}${marker}${firstLine}`);
      for (let j = 1; j < segLines.length; j += 1) {
        outLines.push(segLines[j].trim() ? `${contIndent}${segLines[j]}` : '');
      }
      emittedFirstLine = true;
      continue;
    }

    if (!emittedFirstLine) {
      outLines.push(`${indent}${marker.trimEnd()}`);
      emittedFirstLine = true;
    }

    if (seg.kind === 'list') {
      outLines.push(seg.text);
    } else if (seg.kind === 'p') {
      outLines.push('');
      outLines.push(indentBlockLines(seg.text, contIndent));
    } else {
      outLines.push(indentBlockLines(seg.text, contIndent));
    }
  }

  return outLines;
}

function convertListToMarkdown(listEl: Element, ordered: boolean, depth: number): string {
  const indent = '  '.repeat(depth);
  const items = Array.from(listEl.children).filter(
    (child) => child.tagName.toUpperCase() === 'LI',
  );
  if (items.length === 0) return '';

  let currentNum = 1;
  if (ordered) {
    const startAttr = listEl.getAttribute('start');
    if (startAttr !== null) {
      const parsedStart = Number.parseInt(startAttr, 10);
      if (Number.isFinite(parsedStart) && parsedStart >= 0) {
        currentNum = parsedStart;
      }
    }
  }

  const lines: string[] = [];
  for (const li of items) {
    if (ordered) {
      const valAttr = li.getAttribute('value');
      if (valAttr !== null) {
        const parsedVal = Number.parseInt(valAttr, 10);
        if (Number.isFinite(parsedVal) && parsedVal >= 0) {
          currentNum = parsedVal;
        }
      }
    }
    const marker = ordered ? `${currentNum}. ` : '- ';
    if (ordered) currentNum += 1;

    const itemLines = convertListItem(li, marker, depth, indent);
    if (itemLines.length > 0) {
      lines.push(...itemLines);
    }
  }

  if (lines.length === 0) return '';
  return depth === 0 ? `\n\n${lines.join('\n')}\n\n` : `\n${lines.join('\n')}`;
}

function convertChildren(parent: Node, listDepth: number, inlineOnlyContext = false): string {
  let out = '';
  for (const child of Array.from(parent.childNodes)) {
    out += convertNode(child, listDepth, inlineOnlyContext);
  }
  return out;
}

function hasPreWhitespace(node: Node): boolean {
  let cur: Element | null = node.parentElement;
  while (cur) {
    const tag = cur.tagName.toUpperCase();
    if (tag === 'PRE' || tag === 'CODE') return true;
    const style = cur.getAttribute('style');
    if (style && /\bwhite-space\s*:\s*pre(?:-wrap|-line)?\b/i.test(style)) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function convertNode(node: Node, listDepth: number, inlineOnlyContext = false): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const rawText = (node.textContent ?? '')
      .replace(/\u00A0/g, ' ')
      .replace(INVISIBLE_CHARS_RE, '');

    const parentEl = node.parentElement;
    if (parentEl && BLOCK_CONTAINER_TAGS.has(parentEl.tagName.toUpperCase())) {
      if (/^\s*[\r\n]\s*$/.test(rawText)) {
        const prev = node.previousSibling;
        const next = node.nextSibling;
        if (!prev || !next || isHtmlBlockNode(prev) || isHtmlBlockNode(next)) {
          return '';
        }
        return ' ';
      }
    }

    const normalizedBreaks = rawText.replace(LINE_BREAK_RE, '\n');
    if (hasPreWhitespace(node)) {
      return normalizedBreaks;
    }
    return normalizedBreaks.replace(/[ \t\n]+/g, ' ');
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }

  const el = node as Element;
  const tag = el.tagName.toUpperCase();

  if (SKIP_TAGS.has(tag)) {
    return '';
  }

  if (el.classList.contains('katex-html')) {
    return '';
  }

  const katexInfo = isKatexElement(el);
  if (katexInfo.isKatex) {
    const tex = extractTexAnnotation(el);
    if (tex) {
      const cleanTex = tex
        .replace(/\u00A0/g, ' ')
        .replace(INVISIBLE_CHARS_RE, '')
        .replace(LINE_BREAK_RE, '\n')
        .trim();
      if (!cleanTex) return '';
      if (inlineOnlyContext || !katexInfo.display) {
        const singleLineTex = cleanTex.replace(/\s*\n\s*/g, ' ').trim();
        return `$${singleLineTex}$`;
      }
      return `\n\n$$\n${cleanTex}\n$$\n\n`;
    }
  }

  switch (tag) {
    case 'BR':
      return '\n';
    case 'HR':
      return '\n\n---\n\n';
    case 'H1':
    case 'H2':
    case 'H3':
    case 'H4':
    case 'H5':
    case 'H6': {
      const level = Number(tag[1]);
      const heading = convertChildren(el, listDepth, true).replace(/\s+/g, ' ').trim();
      return heading ? `\n\n${'#'.repeat(level)} ${heading}\n\n` : '';
    }
    case 'STRONG':
    case 'B':
      return wrapInlineMarker(convertChildren(el, listDepth, inlineOnlyContext), '**');
    case 'EM':
    case 'I':
      return wrapInlineMarker(convertChildren(el, listDepth, inlineOnlyContext), '*');
    case 'U':
      return wrapInlineMarker(convertChildren(el, listDepth, inlineOnlyContext), '<u>', '</u>');
    case 'S':
    case 'DEL':
    case 'STRIKE':
      return wrapInlineMarker(convertChildren(el, listDepth, inlineOnlyContext), '~~');
    case 'MARK':
      return wrapInlineMarker(convertChildren(el, listDepth, inlineOnlyContext), '==');
    case 'CODE': {
      if (el.parentElement?.tagName.toUpperCase() === 'PRE') {
        return el.textContent ?? '';
      }
      const code = (el.textContent ?? '')
        .replace(/\u00A0/g, ' ')
        .replace(INVISIBLE_CHARS_RE, '');
      if (!code) return '';
      if (code.includes('`')) {
        return `\`\` ${code} \`\``;
      }
      return `\`${code}\``;
    }
    case 'PRE':
      return formatPreBlock(el);
    case 'BLOCKQUOTE': {
      const inner = convertChildren(el, listDepth, inlineOnlyContext)
        .replace(/^\n+|\n+$/g, '')
        .replace(/\n{3,}/g, '\n\n');
      if (!inner.trim()) return '';
      const quoted = inner
        .split('\n')
        .map((line) => (line.trim() ? `> ${line}` : '>'))
        .join('\n');
      return `\n\n${quoted}\n\n`;
    }
    case 'UL':
      return convertListToMarkdown(el, false, listDepth);
    case 'OL':
      return convertListToMarkdown(el, true, listDepth);
    case 'LI':
      return `${convertChildren(el, listDepth, true).trim()}\n`;
    case 'TABLE':
      return convertTableToMarkdown(el);
    case 'A': {
      const text = convertChildren(el, listDepth, inlineOnlyContext).trim();
      const href = (el.getAttribute('href') ?? '').trim();
      if (!text) return '';
      if (/^https?:\/\//i.test(href) && text !== href) {
        return `[${text}](${href})`;
      }
      return text;
    }
    case 'SPAN':
      return applyInlineCssStyles(el, convertChildren(el, listDepth, inlineOnlyContext));
    case 'P': {
      const inner = convertChildren(el, listDepth, inlineOnlyContext)
        .replace(/[ \t]*\n[ \t]*/g, '\n')
        .trim();
      if (!inner) return '';
      return `\n\n${inner}\n\n`;
    }
    case 'DIV':
    case 'SECTION':
    case 'ARTICLE': {
      const inner = convertChildren(el, listDepth, inlineOnlyContext).trim();
      if (!inner) return '';
      return `\n\n${inner}\n\n`;
    }
    default:
      return convertChildren(el, listDepth, inlineOnlyContext);
  }
}

function isEmptySpacerNode(node: ChildNode): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/[\u00A0\u200B-\u200F\uFEFF\u00AD\s]/g, '') === '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return true;
  }
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (tag !== 'P' && tag !== 'DIV' && tag !== 'BR') {
    return false;
  }
  if (tag === 'BR') return true;
  if (el.querySelector('img,table,hr,pre,math,ul,ol,blockquote')) {
    return false;
  }
  const cleaned = (el.textContent ?? '').replace(/[\u00A0\u200B-\u200F\uFEFF\u00AD\s]/g, '');
  return cleaned === '';
}

function mergeConsecutiveOrderedLists(root: Element): void {
  if (root.tagName.toUpperCase() === 'PRE') return;

  for (const child of Array.from(root.children)) {
    mergeConsecutiveOrderedLists(child);
  }

  let cur: ChildNode | null = root.firstChild;
  while (cur) {
    if (cur.nodeType === Node.ELEMENT_NODE && (cur as Element).tagName.toUpperCase() === 'OL') {
      const firstOl = cur as Element;
      const between: ChildNode[] = [];
      let probe: ChildNode | null = firstOl.nextSibling;

      while (probe && isEmptySpacerNode(probe)) {
        between.push(probe);
        probe = probe.nextSibling;
      }

      if (
        probe &&
        probe.nodeType === Node.ELEMENT_NODE &&
        (probe as Element).tagName.toUpperCase() === 'OL'
      ) {
        const nextOl = probe as Element;
        const startAttr = nextOl.getAttribute('start');
        if (!startAttr || startAttr.trim() === '1') {
          while (nextOl.firstChild) {
            firstOl.appendChild(nextOl.firstChild);
          }
          for (const spacer of between) {
            spacer.parentNode?.removeChild(spacer);
          }
          nextOl.parentNode?.removeChild(nextOl);
          continue;
        }
      }
    }
    cur = cur.nextSibling;
  }
}

export function htmlToCleanMarkdown(html: string): string {
  if (!html || typeof DOMParser === 'undefined') {
    return '';
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  for (const selector of ['script', 'style', 'noscript', 'meta', 'link', 'title']) {
    doc.querySelectorAll(selector).forEach((el) => el.remove());
  }
  mergeConsecutiveOrderedLists(doc.body);
  const rawMd = convertChildren(doc.body, 0, false);
  return cleanMarkdownSpacing(rawMd);
}

const SEMANTIC_RICH_HTML_RE = /<(h[1-6]|table|ul|ol|blockquote|math)\b|\bkatex\b/i;

function isCodeBoxOrEditorSyntaxHtml(html: string): boolean {
  return !SEMANTIC_RICH_HTML_RE.test(html);
}

function looksLikeRawMarkdownDocument(plain: string): boolean {
  if (!plain || plain.trim().length === 0) return false;
  const hasAnyHeading = /^\s{0,3}#{1,6}\s+\S/m.test(plain);
  if (!hasAnyHeading) return false;

  const hasMultiHashHeading = /^\s{0,3}#{2,6}\s+\S/m.test(plain);
  const headingCount = (plain.match(/^\s{0,3}#{1,6}\s+\S/gm) || []).length;
  const hasTable = /^\|.+\|\s*\n\|[\s:|-]+\|/m.test(plain);
  const hasBlockquote = /^\s{0,3}>\s+\S/m.test(plain);
  const hasBold = /\*\*[^*\n]+\*\*/.test(plain);
  const hasList = /^\s*[-*+]\s+\S/m.test(plain);

  const looksLikeProgrammingCode =
    !hasMultiHashHeading &&
    !hasTable &&
    !hasBold &&
    /^\s*(?:def\s+\w+\(|class\s+\w+|import\s+\w+|from\s+\w+\s+import|function\s+\w+|const\s+\w+\s*=|let\s+\w+\s*=)/m.test(
      plain,
    );

  if (looksLikeProgrammingCode) return false;
  return hasMultiHashHeading || headingCount >= 2 || hasTable || hasBlockquote || hasBold || hasList;
}

export function processSmartPaste(clipboardData: DataTransfer): string | null {
  const html = clipboardData.getData('text/html');
  const plain = clipboardData.getData('text/plain');

  if (plain && html && isCodeBoxOrEditorSyntaxHtml(html) && looksLikeRawMarkdownDocument(plain)) {
    return cleanMarkdownSpacing(plain);
  }

  if (html && RICH_HTML_RE.test(html)) {
    const converted = htmlToCleanMarkdown(html);
    if (converted.trim().length > 0) {
      return converted;
    }
  }

  if (plain && plain.length > 0) {
    return cleanMarkdownSpacing(plain);
  }

  return null;
}

export function processSmartPasteInput(
  dataTransfer?: DataTransfer | null,
  fallbackText?: string | null,
): string | null {
  if (dataTransfer) {
    const result = processSmartPaste(dataTransfer);
    if (result !== null) {
      return result;
    }
  }

  if (fallbackText && fallbackText.length > 0) {
    return cleanMarkdownSpacing(fallbackText);
  }

  return null;
}
