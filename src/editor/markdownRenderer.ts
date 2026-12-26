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

configureLinkRenderer(mdWithHtml);
configureLinkRenderer(mdWithoutHtml);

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
