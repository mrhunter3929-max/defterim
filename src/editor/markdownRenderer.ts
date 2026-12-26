import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import type { MarkdownRenderOptions } from '../types/contracts';
import { extractMathPlaceholders, renderLatex } from './latexEngine';

const mdWithHtml = new MarkdownIt({
  html: true,
  linkify: true,
  breaks: false,
  typographer: false,
});

const mdWithoutHtml = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
});

// Add safe rel/target attributes to external links
function configureLinkRenderer(md: MarkdownIt): void {
  const defaultRender =
    md.renderer.rules.link_open ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const hrefIdx = tokens[idx].attrIndex('href');
    if (hrefIdx >= 0) {
      const href = tokens[idx].attrs?.[hrefIdx]?.[1] ?? '';
      if (/^https?:\/\//i.test(href)) {
        tokens[idx].attrSet('target', '_blank');
        tokens[idx].attrSet('rel', 'noopener noreferrer');
      }
    }
    return defaultRender(tokens, idx, options, env, self);
  };
}

// ==highlight== inline rule emitting <mark>...</mark>
function configureHighlightPlugin(md: MarkdownIt): void {
  type InlineRule = Parameters<MarkdownIt['inline']['ruler']['before']>[2];
  type StateInline = Parameters<InlineRule>[0];
  type Delimiter = StateInline['delimiters'][number];

  const MARK_CODE = 0x3d; // '='

  const tokenizeMark = (state: StateInline, silent: boolean): boolean => {
    if (silent) return false;
    const start = state.pos;
    if (state.src.charCodeAt(start) !== MARK_CODE) return false;

    const scanned = state.scanDelims(start, true);
    let len = scanned.length;
    if (len < 2) return false;

    if (len % 2) {
      const token = state.push('text', '', 0);
      token.content = '=';
      len -= 1;
    }

    for (let i = 0; i < len; i += 2) {
      const token = state.push('text', '', 0);
      token.content = '==';
      state.delimiters.push({
        marker: MARK_CODE,
        length: 0,
        token: state.tokens.length - 1,
        end: -1,
        open: scanned.can_open,
        close: scanned.can_close,
      });
    }

    state.pos += scanned.length;
    return true;
  };

  const processDelimiters = (state: StateInline, delimiters: Delimiter[]): void => {
    const loneMarkers: number[] = [];

    for (let i = 0; i < delimiters.length; i++) {
      const startDelim = delimiters[i];
      if (startDelim.marker !== MARK_CODE || startDelim.end === -1) {
        continue;
      }

      const endDelim = delimiters[startDelim.end];

      const openToken = state.tokens[startDelim.token];
      openToken.type = 'mark_open';
      openToken.tag = 'mark';
      openToken.nesting = 1;
      openToken.markup = '==';
      openToken.content = '';

      const closeToken = state.tokens[endDelim.token];
      closeToken.type = 'mark_close';
      closeToken.tag = 'mark';
      closeToken.nesting = -1;
      closeToken.markup = '==';
      closeToken.content = '';

      if (
        endDelim.token > 0 &&
        state.tokens[endDelim.token - 1].type === 'text' &&
        state.tokens[endDelim.token - 1].content === '='
      ) {
        loneMarkers.push(endDelim.token - 1);
      }
    }

    while (loneMarkers.length > 0) {
      const idx = loneMarkers.pop()!;
      let j = idx + 1;
      while (j < state.tokens.length && state.tokens[j].type === 'mark_close') {
        j += 1;
      }
      j -= 1;
      if (idx !== j) {
        const tmp = state.tokens[j];
        state.tokens[j] = state.tokens[idx];
        state.tokens[idx] = tmp;
      }
    }
  };

  const postProcessMark = (state: StateInline): boolean => {
    processDelimiters(state, state.delimiters);
    for (let curr = 0; curr < state.tokens_meta.length; curr++) {
      const meta = state.tokens_meta[curr];
      if (meta && meta.delimiters) {
        processDelimiters(state, meta.delimiters);
      }
    }
    return false;
  };

  md.inline.ruler.before('emphasis', 'mark', tokenizeMark);
  md.inline.ruler2.before('emphasis', 'mark', postProcessMark);
}

configureLinkRenderer(mdWithHtml);
configureLinkRenderer(mdWithoutHtml);
configureHighlightPlugin(mdWithHtml);
configureHighlightPlugin(mdWithoutHtml);

const ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'sub',
  'sup',
  'a',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'div',
  'span',
  'img',
  'details',
  'summary',
];

const ALLOWED_ATTR = [
  'href',
  'target',
  'rel',
  'title',
  'alt',
  'src',
  'width',
  'height',
  'class',
  'style',
  'colspan',
  'rowspan',
  'align',
];

function sanitizeMarkdownHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'svg', 'math'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
  });
}

function enhanceTaskListItems(html: string): string {
  return html.replace(
    /<li>(\s*(?:<p>)?)\[([ xX])\]\s+/g,
    (_match, prefix: string, state: string) => {
      const checked = state.toLowerCase() === 'x';
      const boxClass = checked
        ? 'defterim-read-checkbox is-checked'
        : 'defterim-read-checkbox';
      const aria = checked ? 'Tamamlandı' : 'Tamamlanmadı';
      return `<li class="defterim-task-item">${prefix}<span class="${boxClass}" role="img" aria-label="${aria}">${checked ? '✓' : ''}</span> `;
    },
  );
}

export function renderMarkdownWithLatex(
  markdown: string,
  options?: MarkdownRenderOptions,
): string {
  if (!markdown) {
    return '';
  }

  const allowHtmlTags = options?.allowHtmlTags ?? true;
  const cacheEnabled = options?.cacheEnabled ?? true;

  // 1. Protect code blocks/spans & extract math spans BEFORE Markdown tokenization
  const { maskedText, spans, tokens } = extractMathPlaceholders(markdown);

  // 2. Render Markdown to HTML
  const md = allowHtmlTags ? mdWithHtml : mdWithoutHtml;
  const rawHtml = md.render(maskedText);

  // 3. Sanitize untrusted Markdown/HTML payloads BEFORE injecting trusted KaTeX (trust: false) HTML
  const cleanHtml = sanitizeMarkdownHtml(rawHtml);

  // 4. Enhance GFM task-list checkboxes safely
  let output = enhanceTaskListItems(cleanHtml);

  // 5. Re-inject KaTeX rendered HTML in place of opaque placeholders
  if (spans.length > 0) {
    for (let i = 0; i < spans.length; i++) {
      const span = spans[i];
      const token = tokens[i];
      const rendered = renderLatex(span.source, span.displayMode, cacheEnabled);
      const wrapper = span.displayMode
        ? `<div class="defterim-math-block">${rendered.html}</div>`
        : `<span class="defterim-math-inline">${rendered.html}</span>`;
      output = output.split(token).join(wrapper);
    }

    // Unwrap standalone display math blocks from <p>...</p> for valid HTML structure
    output = output.replace(
      /<p>\s*(<div class="defterim-math-block">[\s\S]*?<\/div>)\s*<\/p>/g,
      '$1',
    );
  }

  return output;
}
