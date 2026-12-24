import path from 'node:path';
import MarkdownIt from 'markdown-it';
import GithubSlugger from 'github-slugger';
import sanitizeHtml from 'sanitize-html';
import { route } from './shared.mjs';

function plain(inline) {
  return (inline.children || [])
    .map((token) => token.type === 'html_inline' ? '' : token.content)
    .join('')
    .trim();
}

export function parseDocument(source, file) {
  const md = new MarkdownIt({ html: true, linkify: true });
  const env = {};
  const tokens = md.parse(source, env);
  const slugger = new GithubSlugger();
  const rowSlugger = new GithubSlugger();
  const sections = [{ id: '', title: '文档概览', tokens: [], entries: [], headings: [] }];
  let section = sections[0];
  let row = null;
  let inCell = false;
  let cell = '';
  let title = path.posix.basename(file, path.posix.extname(file));

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'heading_open') {
      const text = plain(tokens[i + 1]);
      const id = slugger.slug(text);
      token.attrSet('id', id);
      if (token.tag === 'h1') title = text;
      if (token.tag === 'h2' && token.level === 0) {
        section = { id, title: text, tokens: [], entries: [], headings: [] };
        sections.push(section);
      }
      section.headings.push({ id, title: text });
    }
    section.tokens.push(token);
    if (token.type === 'tr_open') row = { token, cells: [] };
    if (token.type === 'td_open') {
      inCell = true;
      cell = '';
    }
    if (token.type === 'inline' && inCell) cell += plain(token);
    if (token.type === 'td_close') {
      inCell = false;
      row.cells.push(cell);
    }
    if (token.type === 'tr_close' && row) {
      if (row.cells[0]?.trim()) {
        const anchor = `tool-${rowSlugger.slug(row.cells[0])}`;
        row.token.attrSet('id', anchor);
        section.entries.push({ title: row.cells[0], text: row.cells.slice(1).join(' '), anchor });
      }
      row = null;
    }
  }
  if (file === 'README.md' && title === 'README') title = 'Awesome Tools';
  return { file, title, sections, md, env };
}

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function rewriteUrl(href, file, documents, repository, branch) {
  const base = new URL(`https://source.invalid/${file.split('/').map(encodeURIComponent).join('/')}`);
  const url = new URL(href, base);
  let target;
  if (url.origin === base.origin) {
    target = decode(url.pathname.slice(1)) || 'README.md';
  } else if (url.hostname === 'github.com') {
    const aliases = [repository, 'YSGStudyHards/Awesome-Tools'];
    for (const alias of aliases) {
      const root = `/${alias}`;
      if (url.pathname === root || url.pathname === `${root}/` ||
          url.pathname === `${root}/tree/${branch}`) {
        target = 'README.md';
      } else if (url.pathname.startsWith(`${root}/blob/${branch}/`)) {
        target = decode(url.pathname.slice(`${root}/blob/${branch}/`.length));
      }
    }
  }
  if (target && documents.has(target)) {
    const doc = documents.get(target);
    const anchor = decode(url.hash.slice(1));
    const section = doc.sections.find((item) =>
      item.headings.some((heading) => heading.id === anchor) ||
      item.entries.some((entry) => entry.anchor === anchor));
    return route(target, section?.id, anchor);
  }
  if (url.origin === base.origin) {
    return `./raw/${url.pathname.slice(1)}${url.search}${url.hash}`;
  }
  return href;
}

export function renderDocument(document, documents, repository, branch) {
  const { md, env, file } = document;
  const rewrite = (url) => rewriteUrl(url, file, documents, repository, branch);
  const defaultLink = md.renderer.rules.link_open ||
    ((tokens, index, options, env, renderer) => renderer.renderToken(tokens, index, options));
  md.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    tokens[index].attrSet('href', rewrite(tokens[index].attrGet('href')));
    return defaultLink(tokens, index, options, env, renderer);
  };
  const defaultImage = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, index, options, env, renderer) => {
    const src = tokens[index].attrGet('src');
    tokens[index].attrSet('src', rewrite(src));
    tokens[index].attrSet('loading', 'lazy');
    return defaultImage(tokens, index, options, env, renderer);
  };

  const sections = document.sections.map((section) => {
    const html = sanitizeHtml(md.renderer.render(section.tokens, md.options, env), {
      allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'details', 'summary', 'del'],
      allowedAttributes: {
        ...sanitizeHtml.defaults.allowedAttributes,
        '*': ['id', 'class'],
        a: ['href', 'title', 'name', 'rel', 'target'],
        img: ['src', 'alt', 'title', 'width', 'height', 'loading', 'align', 'referrerpolicy', 'decoding'],
        th: ['align'], td: ['align'],
      },
      transformTags: {
        a: (tagName, attributes) => ({
          tagName,
          attribs: {
            ...attributes,
            href: attributes.href?.startsWith('?doc=') || attributes.href?.startsWith('./raw/')
              ? attributes.href : rewrite(attributes.href || ''),
            rel: 'noopener noreferrer',
          },
        }),
        img: (tagName, attributes) => ({
          tagName,
          attribs: {
            ...attributes,
            src: attributes.src?.startsWith('./raw/') ? attributes.src : rewrite(attributes.src || ''),
            loading: 'lazy',
            decoding: 'async',
            // Image hosts such as mdnice and cnblogs reject cross-site referers (hotlink protection).
            referrerpolicy: 'no-referrer',
          },
        }),
      },
    });
    return {
      id: section.id, title: section.title, html,
      entries: section.entries, headings: section.headings,
    };
  });
  return { file, title: document.title, summary: summarize(sections), sections };
}

function summarize(sections) {
  for (const section of sections) {
    for (const [, paragraph] of section.html.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
      const text = sanitizeHtml(paragraph, { allowedTags: [], allowedAttributes: {} })
        .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      if (text.length >= 20) return text.length > 150 ? `${text.slice(0, 150)}…` : text;
    }
  }
  return '';
}

export function searchEntries(documents) {
  return documents.flatMap((doc) => doc.sections.flatMap((section) => [
    {
      id: `${doc.file}:${section.id}`,
      title: section.title, category: doc.title, doc: doc.file,
      section: section.id, anchor: section.id,
      text: sanitizeHtml(section.html, { allowedTags: [], allowedAttributes: {} }),
    },
    ...section.entries.map((entry) => ({
      ...entry, id: `${doc.file}:${entry.anchor}`,
      category: section.title, doc: doc.file, section: section.id,
    })),
  ]));
}
