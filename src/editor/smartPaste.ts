const INVISIBLE_CHARS_RE = /[\u200B\u200C\u200D\uFEFF]/g;
const UNICODE_BULLET_RE = /^([ \t]*)[•▪◦‣●○]\s+/;
const LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d+\.)\s+/;
const BARE_LATEX_CMD_RE = /\\(?:text|frac|dfrac|tfrac|sqrt|sum|int|lim|left|right|times|div|approx|leq|geq|neq|pm|cdot)\b/;
const MATH_OP_RE = /[=+\-*/÷×<>≤≥≈±]/;
const RICH_HTML_RE = /<(h[1-6]|p|ul|ol|li|table|pre|blockquote|strong|b|em|i|math)\b|katex/i;

function isFenceLine(trimmed: string): string | null {
  if (trimmed.startsWith('```')) return '```';
  if (trimmed.startsWith('~~~')) return '~~~';
  return null;
}

function splitFencedCodeSegments(text: string): Array<{ isCode: boolean; text: string }> {
  const lines = text.split('\n');
  const segments: Array<{ isCode: boolean; text: string }> = [];
  let buffer: string[] = [];
  let inFence = false;
  let fenceMarker = '';

  const flush = (isCode: boolean) => {
    if (buffer.length > 0) {
      segments.push({ isCode, text: buffer.join('\n') });
      buffer = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!inFence) {
      const marker = isFenceLine(trimmed);
      if (marker) {
        flush(false);
        inFence = true;
        fenceMarker = marker;
        buffer.push(line);
      } else {
        buffer.push(line);
      }
    } else {
      buffer.push(line);
      if (trimmed.startsWith(fenceMarker)) {
        flush(true);
        inFence = false;
        fenceMarker = '';
      }
    }
  }

  flush(inFence);
  return segments;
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

function shouldWrapBareLatexLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (trimmed.includes('$')) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('>') || trimmed.startsWith('|')) return false;
  if (LIST_ITEM_RE.test(trimmed)) return false;
  if (!BARE_LATEX_CMD_RE.test(trimmed)) return false;
  if (!MATH_OP_RE.test(trimmed)) return false;
  if (!hasBalancedBraces(trimmed)) return false;
  return true;
}

function cleanNonCodeSegment(raw: string): string {
  // Strip invisible characters & convert NBSP to regular space
  let text = raw.replace(/\u00A0/g, ' ').replace(INVISIBLE_CHARS_RE, '');

  // Convert \[ ... \] display math delimiters to $$ ... $$
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_match, expr: string) => {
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
  let inDisplayMath = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    let line = rawLines[i].replace(/[ \t]+$/g, '');
    const trimmedCheck = line.trim();

    if (trimmedCheck === '$$') {
      inDisplayMath = !inDisplayMath;
      processedLines.push(trimmedCheck);
      continue;
    }

    if (inDisplayMath) {
      processedLines.push(line);
      continue;
    }

    line = line.replace(UNICODE_BULLET_RE, '$1- ');

    if (shouldWrapBareLatexLine(line)) {
      const trimmed = line.trim();
      // Merge immediate continuation line starting with \text{ or \frac{ if previous ended with = / + / -
      if (
        /[=+\-*/÷×]$/.test(trimmed) &&
        i + 1 < rawLines.length &&
        !rawLines[i + 1].includes('$') &&
        rawLines[i + 1].trim() !== '$$' &&
        BARE_LATEX_CMD_RE.test(rawLines[i + 1].trim()) &&
        hasBalancedBraces(rawLines[i + 1].trim())
      ) {
        const nextTrimmed = rawLines[i + 1].trim();
        processedLines.push(`$$${trimmed} ${nextTrimmed}$$`);
        i += 1;
        continue;
      }
      processedLines.push(`$$${trimmed}$$`);
      continue;
    }

    processedLines.push(line);
  }

  // Collapse single empty lines between consecutive list items so lists remain tight
  const tightLines: string[] = [];
  for (let i = 0; i < processedLines.length; i += 1) {
    const current = processedLines[i];
    if (
      current.trim() === '' &&
      tightLines.length > 0 &&
      i + 1 < processedLines.length &&
      LIST_ITEM_RE.test(tightLines[tightLines.length - 1]) &&
      LIST_ITEM_RE.test(processedLines[i + 1])
    ) {
      continue;
    }
    tightLines.push(current);
  }

  // Collapse 3+ consecutive newlines into 2 newlines
  return tightLines.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function cleanMarkdownSpacing(raw: string): string {
  if (!raw) return '';
  const normalized = raw.replace(/\r\n?/g, '\n');
  const segments = splitFencedCodeSegments(normalized);
  const cleaned = segments
    .map((seg) => (seg.isCode ? seg.text : cleanNonCodeSegment(seg.text)))
    .join('\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');

  // Collapse 3+ blank lines only outside fenced code blocks (including boundaries)
  const reSplit = splitFencedCodeSegments(cleaned);
  let out = '';
  for (let i = 0; i < reSplit.length; i += 1) {
    const seg = reSplit[i];
    if (seg.isCode) {
      if (out.length > 0) {
        out = out.replace(/\n{2,}$/, '\n\n');
      }
      out += seg.text;
    } else {
      const norm = seg.text.replace(/\n{3,}/g, '\n\n');
      if (out.length > 0) {
        out += `\n${norm.replace(/^\n{2,}/, '\n')}`;
      } else {
        out += norm;
      }
    }
  }

  return out.replace(/^\n+/, '').replace(/\n+$/, '');
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'META', 'LINK', 'TITLE']);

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
  return null;
}

function escapeTableCell(text: string): string {
  return text
    .replace(/\u00A0/g, ' ')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(/\r?\n+/g, ' ')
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
      .map((cell) => escapeTableCell(convertChildren(cell, 0)))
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

function detectCodeLanguage(preEl: Element): string {
  const codeEl = preEl.querySelector('code');
  const candidates = [preEl.className, codeEl?.className ?? ''];
  for (const cls of candidates) {
    const match = /\blanguage-([a-zA-Z0-9_+-]+)\b/.exec(cls);
    if (match) return match[1];
  }
  return '';
}

function wrapInlineMarker(content: string, marker: string, closingMarker = marker): string {
  if (!content) return '';
  const lead = /^\s*/.exec(content)?.[0] ?? '';
  const trail = /\s*$/.exec(content)?.[0] ?? '';
  const inner = content.trim();
  if (!inner) return content;
  return `${lead}${marker}${inner}${closingMarker}${trail}`;
}

function convertListToMarkdown(listEl: Element, ordered: boolean, depth: number): string {
  const indent = '  '.repeat(depth);
  const items = Array.from(listEl.children).filter(
    (child) => child.tagName.toUpperCase() === 'LI'
  );
  if (items.length === 0) return '';

  const lines: string[] = [];
  items.forEach((li, index) => {
    const marker = ordered ? `${index + 1}. ` : '- ';
    const inlineParts: string[] = [];
    const nestedBlocks: string[] = [];

    for (const child of Array.from(li.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = (child as Element).tagName.toUpperCase();
        if (tag === 'UL') {
          nestedBlocks.push(convertListToMarkdown(child as Element, false, depth + 1));
          continue;
        }
        if (tag === 'OL') {
          nestedBlocks.push(convertListToMarkdown(child as Element, true, depth + 1));
          continue;
        }
      }
      inlineParts.push(convertNode(child, depth));
    }

    const itemText = inlineParts
      .join('')
      .replace(/\n{2,}/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .trim();

    if (itemText) {
      lines.push(`${indent}${marker}${itemText}`);
    }
    for (const nested of nestedBlocks) {
      const trimmedNested = nested.replace(/^\n+|\n+$/g, '');
      if (trimmedNested) {
        lines.push(trimmedNested);
      }
    }
  });

  if (lines.length === 0) return '';
  return depth === 0 ? `\n\n${lines.join('\n')}\n\n` : `\n${lines.join('\n')}`;
}

function convertChildren(parent: Node, listDepth: number): string {
  let out = '';
  for (const child of Array.from(parent.childNodes)) {
    out += convertNode(child, listDepth);
  }
  return out;
}

function convertNode(node: Node, listDepth: number): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\u00A0/g, ' ').replace(INVISIBLE_CHARS_RE, '');
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }

  const el = node as Element;
  const tag = el.tagName.toUpperCase();

  if (SKIP_TAGS.has(tag)) {
    return '';
  }

  const katexInfo = isKatexElement(el);
  if (katexInfo.isKatex) {
    const tex = extractTexAnnotation(el);
    if (tex) {
      return katexInfo.display ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`;
    }
  }

  if (el.classList.contains('katex-html')) {
    return '';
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
      const heading = convertChildren(el, listDepth).replace(/\s+/g, ' ').trim();
      return heading ? `\n\n${'#'.repeat(level)} ${heading}\n\n` : '';
    }
    case 'STRONG':
    case 'B':
      return wrapInlineMarker(convertChildren(el, listDepth), '**');
    case 'EM':
    case 'I':
      return wrapInlineMarker(convertChildren(el, listDepth), '*');
    case 'U':
      return wrapInlineMarker(convertChildren(el, listDepth), '<u>', '</u>');
    case 'S':
    case 'DEL':
    case 'STRIKE':
      return wrapInlineMarker(convertChildren(el, listDepth), '~~');
    case 'CODE': {
      if (el.parentElement?.tagName.toUpperCase() === 'PRE') {
        return el.textContent ?? '';
      }
      const code = (el.textContent ?? '').replace(/\u00A0/g, ' ');
      if (!code) return '';
      if (code.includes('`')) {
        return `\`\` ${code} \`\``;
      }
      return `\`${code}\``;
    }
    case 'PRE': {
      const lang = detectCodeLanguage(el);
      const codeText = (el.textContent ?? '').replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
      return `\n\n\`\`\`${lang}\n${codeText}\n\`\`\`\n\n`;
    }
    case 'BLOCKQUOTE': {
      const inner = convertChildren(el, listDepth).replace(/^\n+|\n+$/g, '');
      if (!inner) return '';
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
      return `${convertChildren(el, listDepth).trim()}\n`;
    case 'TABLE':
      return convertTableToMarkdown(el);
    case 'A': {
      const text = convertChildren(el, listDepth).trim();
      const href = (el.getAttribute('href') ?? '').trim();
      if (!text) return '';
      if (/^https?:\/\//i.test(href) && text !== href) {
        return `[${text}](${href})`;
      }
      return text;
    }
    case 'P':
    case 'DIV':
    case 'SECTION':
    case 'ARTICLE': {
      const inner = convertChildren(el, listDepth);
      if (!inner.trim()) return '';
      return `\n\n${inner.replace(/^\n+|\n+$/g, '')}\n\n`;
    }
    default:
      return convertChildren(el, listDepth);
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
  const rawMd = convertChildren(doc.body, 0);
  return cleanMarkdownSpacing(rawMd);
}

export function processSmartPaste(clipboardData: DataTransfer): string | null {
  const html = clipboardData.getData('text/html');
  const plain = clipboardData.getData('text/plain');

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
