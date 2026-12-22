import MarkdownIt from 'markdown-it';
import abbreviations from 'markdown-it-abbr';
import definitions from 'markdown-it-deflist';
import footnotes from 'markdown-it-footnote';
import highlight from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';

export function externalLink(href: string): boolean {
  try {
    return ['http:', 'https:', 'mailto:'].includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

for (const [name, definition] of Object.entries({ javascript, json, python, rust, typescript, xml })) {
  highlight.registerLanguage(name, definition);
}

const markdown = new MarkdownIt({
  html: false,
  linkify: false,
  highlight: (code, language) => language && code.length < 50_000 && highlight.getLanguage(language)
    ? highlight.highlight(code, { language }).value : '',
}).use(abbreviations).use(definitions).use(footnotes);
markdown.validateLink = href => href.startsWith('#') || externalLink(href);
const localImage = /^(?![a-z][\w+.-]*:|\/\/)[^\0]+\.(?:png|jpe?g|gif|webp)(?:[?#].*)?$/i;

const inlineHtml: Readonly<Record<string, string>> = Object.freeze({
  b: 'strong', strong: 'strong', i: 'em', em: 'em', u: 'u', s: 's', del: 's', sub: 'sub', sup: 'sup', mark: 'mark', kbd: 'kbd',
});
// Allow the formatting tags commonly used in notes. Their matched forms have
// no attributes and cannot cause navigation or fetch resources.
markdown.inline.ruler.before('html_inline', 'formatting_html', (state, silent) => {
  if (state.src[state.pos] !== '<') return false;
  const match = /^<(\/?)([a-z]+)\s*(\/?)>/i.exec(state.src.slice(state.pos, state.pos + 20));
  if (!match) return false;
  const [, close, raw, selfClosing] = match;
  const name = raw.toLowerCase();
  if (name === 'br' && !close) {
    if (!silent) state.push('hardbreak', 'br', 0);
  } else {
    if (!Object.hasOwn(inlineHtml, name) || selfClosing) return false;
    const tag = inlineHtml[name];
    if (!silent) {
      const token = state.push(`${tag}_${close ? 'close' : 'open'}`, tag, 0);
      token.nesting = close ? -1 : 1;
    }
  }
  state.pos += match[0].length;
  return true;
});

markdown.core.ruler.before('inline', 'block_attributes', state => {
  for (const [index, token] of state.tokens.entries()) {
    if (token.type !== 'inline' || index === 0) continue;
    const opener = state.tokens[index - 1];
    if (!['heading_open', 'paragraph_open'].includes(opener.type)) continue;
    const suffix = /\s+\{([^{}\n]{1,240})\}\s*$/u.exec(token.content);
    if (!suffix) continue;
    const attributes = suffix[1].trim().split(/\s+/u);
    if (!attributes.every(attribute => /^[#.][\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}_-]*$/u.test(attribute))) continue;
    const ids = attributes.filter(attribute => attribute.startsWith('#'));
    if (ids.length > 1) continue;
    if (ids[0]) opener.attrSet('id', `md-${ids[0].slice(1)}`);
    for (const attribute of attributes) if (attribute.startsWith('.')) opener.attrJoin('class', `md-class-${attribute.slice(1)}`);
    token.content = token.content.slice(0, suffix.index);
  }
});

// Accept relative image references without enabling relative or unsafe link navigation.
markdown.inline.ruler.before('image', 'relative_image', (state, silent) => {
  if (state.src.slice(state.pos, state.pos + 2) !== '![') return false;
  const image = /^!\[([^\]\n]*)\]\((?:<([^>]+)>|([^\s()]+))\)/.exec(state.src.slice(state.pos));
  if (!image || !localImage.test(image[2] ?? image[3])) return false;
  if (!silent) {
    const token = state.push('image', 'img', 0);
    token.content = image[1];
    token.attrSet('src', image[2] ?? image[3]);
  }
  state.pos += image[0].length;
  return true;
});

markdown.inline.ruler.before('emphasis', 'mark', (state, silent) => {
  if (state.src.slice(state.pos, state.pos + 2) !== '==') return false;
  const end = state.src.indexOf('==', state.pos + 2);
  if (end <= state.pos + 2 || end >= state.posMax || state.src.slice(state.pos + 2, end).includes('\n')) return false;
  if (!silent) {
    state.push('mark_open', 'mark', 1);
    const token = state.push('text', '', 0);
    token.content = state.src.slice(state.pos + 2, end);
    state.push('mark_close', 'mark', -1);
  }
  state.pos = end + 2;
  return true;
});

markdown.core.ruler.after('inline', 'task_checkboxes', state => {
  for (let index = 2; index < state.tokens.length; index++) {
    const content = state.tokens[index];
    if (content.type !== 'inline' || state.tokens[index - 1].type !== 'paragraph_open' || state.tokens[index - 2].type !== 'list_item_open') continue;
    const first = content.children?.[0];
    const marker = first?.type === 'text' ? /^\[([ xX])\]\s+/.exec(first.content) : null;
    if (!first || !marker) continue;
    first.content = first.content.slice(marker[0].length);
    const checkbox = new state.Token('task_checkbox', 'input', 0);
    checkbox.content = marker[1].toLowerCase() === 'x' ? 'x' : ' ';
    content.children!.unshift(checkbox);
  }
});

markdown.renderer.rules.task_checkbox = (tokens, index) =>
  `<input type="checkbox" disabled${tokens[index].content === 'x' ? ' checked' : ''} aria-label="Task"> `;

export type ImageData = { mime: string; encoded: string };
type MarkdownEnv = { images?: Record<string, ImageData> };
markdown.renderer.rules.image = (tokens, index, _options, environment) => {
  const image = tokens[index];
  const label = image.content.trim();
  const href = String(image.attrGet('src') ?? '');
  const loaded = (environment as MarkdownEnv | undefined)?.images?.[href];
  const escape = markdown.utils.escapeHtml;
  if (loaded && /^image\/(png|jpeg|gif|webp)$/.test(loaded.mime)) {
    return `<img alt="${escape(label)}" src="data:${loaded.mime};base64,${escape(loaded.encoded)}">`;
  }
  return `<button type="button" data-preview-image="${escape(href)}" title="Load image">${escape(label ? `[Image: ${label}]` : '[Image]')}</button>`;
};
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  const token = tokens[index];
  token.attrSet('rel', 'noopener noreferrer');
  return renderer.renderToken(tokens, index, options);
};

export type Heading = { id: string; text: string; level: number };
markdown.core.ruler.push('table_of_contents', state => {
  const headings: Heading[] = [];
  const ids = new Set<string>();
  for (const [index, token] of state.tokens.entries()) {
    const heading = token.type === 'heading_open';
    const explicitId = token.attrGet('id');
    if (!heading && !explicitId) continue;
    const text = heading ? state.tokens[index + 1].children?.map(child => child.content).join('') ?? '' : '';
    const slug = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'heading';
    const base = explicitId ? String(explicitId) : `md-${slug}`;
    let id = base;
    for (let suffix = 2; ids.has(id); suffix++) id = `${base}-${suffix}`;
    token.attrSet('id', id);
    ids.add(id);
    if (heading) headings.push({ id, text, level: Number(token.tag.slice(1)) });
  }
  for (let index = state.tokens.length - 2; index > 0; index--) {
    const token = state.tokens[index];
    if (token.type !== 'inline' || token.content.trim() !== '[TOC]' || state.tokens[index - 1].type !== 'paragraph_open' || state.tokens[index + 1].type !== 'paragraph_close') continue;
    const toc = new state.Token('table_of_contents', 'nav', 0);
    toc.meta = { headings };
    state.tokens.splice(index - 1, 3, toc);
  }
});

markdown.renderer.rules.table_of_contents = (tokens, index) => {
  const escape = markdown.utils.escapeHtml;
  const links = (tokens[index].meta!.headings as Heading[]).map(({ id, text, level }) =>
    `<li class="toc-level-${level}"><a href="#${escape(id)}">${escape(text)}</a></li>`).join('');
  return `<nav aria-label="Table of Contents"><ul class="markdown-toc">${links}</ul></nav>`;
};

export function markdownHtml(text: string, images?: MarkdownEnv['images']): string {
  return markdown.render(text, { images });
}

export function isMarkdown(name: string): boolean {
  return /\.(md|markdown)$/i.test(name);
}

export function markdownTokens(text: string) {
  return markdown.parse(text, {});
}
