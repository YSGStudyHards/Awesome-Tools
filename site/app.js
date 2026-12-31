import MiniSearch from 'minisearch';
import { categoryGroupFor, categoryGroups, route, searchOptions } from './shared.mjs';

const $ = (selector) => document.querySelector(selector);
const escape = (text) => String(text).replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const cleanTitle = (title) => title.replace(/^[^\p{L}\p{N}]+/u, '');
const emoji = (title) => title.match(/^[^\p{L}\p{N}]+/u)?.[0].trim() || '▤';
const main = $('#main');
const dialog = $('#search-dialog');
const documentCache = new Map();
const hotKeywords = ['AI 编程', 'Docker', '截图', '数据库', 'Markdown', 'PDF', 'Git', 'SSH'];
let manifest;
let searchIndex;
let searchPromise;
let routeVersion = 0;
let selectedResult = -1;
let searchTimer;

const settingDefaults = { theme: 'system', accent: 'emerald', font: 'md', view: 'cards' };

function preference(key, fallback) {
  try { return localStorage.getItem(`awesome-tools-${key}`) || fallback; }
  catch { return fallback; }
}

function applySetting(key, value, save = true) {
  const root = document.documentElement;
  if (key === 'theme') {
    root.dataset.theme = value === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : value;
  } else {
    root.dataset[key] = value;
  }
  if (save) {
    try { localStorage.setItem(`awesome-tools-${key}`, value); }
    catch (error) { console.warn('无法保存外观偏好', error); }
  }
  document.querySelectorAll(`[data-setting="${key}"] button`).forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset.value === value)));
  const brand = getComputedStyle(root).getPropertyValue('--brand').trim();
  if (brand) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', brand);
}

async function loadJSON(url) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`加载 ${url} 失败（HTTP ${response.status}）`);
  return response.json();
}

function reportError(container, error) {
  console.error(error);
  container.innerHTML = `<div class="error-state"><h2>内容暂时无法加载</h2><p>${escape(error.message)}</p><button class="primary-button" id="retry-load">重新加载</button></div>`;
  $('#retry-load')?.addEventListener('click', () => location.reload());
}

function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('#menu-toggle').setAttribute('aria-expanded', String(open));
  $('#menu-toggle').setAttribute('aria-label', open ? '关闭分类导航' : '打开分类导航');
  $('#sidebar-backdrop').hidden = !open;
  if (open) $('#nav-filter').focus();
}

function renderSidebar(filter = '') {
  const query = filter.trim().toLowerCase();
  const params = new URLSearchParams(location.search);
  const currentDoc = params.get('doc');
  const currentSection = params.get('section') || '';
  $('#sidebar-content').innerHTML = manifest.documents.map((doc) => {
    const items = doc.sections.filter((section) =>
      `${doc.title} ${doc.file} ${section.title}`.toLowerCase().includes(query));
    if (!items.length) return '';
    return `<div class="nav-group"><p class="nav-group-label">${escape(doc.title)} <span>${items.length}</span></p>${items.map((section) =>
      `<a class="nav-item ${currentDoc === doc.file && currentSection === section.id ? 'active' : ''}" ${currentDoc === doc.file && currentSection === section.id ? 'aria-current="page"' : ''} href="${escape(route(doc.file, section.id))}">
        <span class="nav-icon">${escape(emoji(section.title))}</span><span>${escape(cleanTitle(section.title))}</span>${section.count ? `<small>${section.count}</small>` : ''}
      </a>`).join('')}</div>`;
  }).join('') || '<p class="muted empty-nav">没有匹配的分类。试试全文搜索。</p>';
}

function footer() {
  const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(manifest.updated));
  return `<footer class="footer"><span><span class="status-dot"></span> 自动同步仓库 · 文档更新于 ${escape(date)}</span><span>原始文档，原汁原味 <span aria-hidden="true">↗</span></span></footer>`;
}

function totals(docs = manifest.documents) {
  const categories = docs.flatMap((doc) => doc.sections.filter((section) => section.count));
  return { categories: categories.length, tools: categories.reduce((n, section) => n + section.count, 0) };
}

function searchPanel(tools) {
  return `<div class="search-panel"><button class="search-box" data-search-query=""><span class="search-box-icon" aria-hidden="true">⌕</span><span>搜索 ${tools} 款工具、用途或关键词…</span><kbd>Ctrl K</kbd></button>
    <div class="hot-tags"><span>热门</span>${hotKeywords.map((word) => `<button data-search-query="${escape(word)}">${escape(word)}</button>`).join('')}</div></div>`;
}

function docHero(doc, metadata) {
  const { categories, tools } = totals([metadata]);
  const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(manifest.updated));
  const chips = metadata.sections.filter((section) => section.count);
  return `<section class="doc-hero"><div class="eyebrow"><span class="status-dot"></span> ${escape(doc.file)} · 自动同步</div>
      <h1>${escape(doc.title)}</h1>${doc.summary ? `<p class="doc-summary">${escape(doc.summary)}</p>` : ''}
      <div class="doc-stats">${categories ? `<span><b>${categories}</b> 个分类</span>` : ''}${tools ? `<span><b>${tools}</b> 款工具</span>` : ''}<span>更新于 ${escape(date)}</span></div>
      ${tools ? searchPanel(tools) : ''}</section>
    ${chips.length ? `<section class="quick-nav" aria-label="快速跳转分类"><p class="quick-title">快速跳转 <span>${chips.length}</span></p><div class="chip-grid">${chips.map((section) =>
      `<a class="chip" href="${escape(route(doc.file, section.id))}"><span>${escape(emoji(section.title))}</span>${escape(cleanTitle(section.title))}<small>${section.count}</small></a>`).join('')}</div></section>` : ''}
    <div class="content-divider"><span>原文内容</span></div>`;
}

function attachImageFallbacks() {
  main.querySelectorAll('.markdown-body img').forEach((img) => {
    const original = img.getAttribute('src') || '';
    const onError = () => {
      // Hotlink-protected hosts may reject even referer-less requests; retry once through a public image proxy.
      if (!img.dataset.proxied && /^https?:\/\//i.test(original)) {
        img.dataset.proxied = 'true';
        img.src = `https://wsrv.nl/?url=${encodeURIComponent(original)}`;
        return;
      }
      img.removeEventListener('error', onError);
      const insideLink = img.closest('a');
      const fallback = document.createElement(insideLink ? 'span' : 'a');
      fallback.className = 'image-fallback';
      fallback.textContent = img.alt ? `图片「${img.alt}」暂时无法加载，点击查看原图 ↗` : '图片暂时无法加载，点击查看原图 ↗';
      if (!insideLink) {
        fallback.href = original;
        fallback.target = '_blank';
        fallback.rel = 'noopener noreferrer';
      }
      img.replaceWith(fallback);
    };
    img.addEventListener('error', onError);
  });
}

function attachToolFilter(section) {
  const heading = main.querySelector('.markdown-body h2');
  if (!heading || !section.entries.length) return;
  const bar = document.createElement('div');
  bar.className = 'tool-filter';
  bar.innerHTML = `<span aria-hidden="true">⌕</span><input type="search" placeholder="在「${escape(cleanTitle(section.title))}」中筛选 ${section.entries.length} 款工具…" aria-label="筛选本分类工具"><span class="tool-filter-count" role="status"></span><span class="view-switch" data-setting="view" role="group" aria-label="工具展示方式"><button data-value="cards" title="卡片视图">▦ 卡片</button><button data-value="table" title="表格视图">☰ 表格</button></span>`;
  bar.querySelectorAll('[data-setting] button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.value === document.documentElement.dataset.view));
    button.addEventListener('click', () => applySetting('view', button.dataset.value));
  });
  heading.after(bar);
  const rows = [...main.querySelectorAll('.markdown-body tbody tr')];
  const input = bar.querySelector('input');
  const count = bar.querySelector('.tool-filter-count');
  let empty;
  input.addEventListener('input', () => {
    const query = input.value.trim().toLowerCase();
    let shown = 0;
    rows.forEach((row) => {
      const match = row.id && row.textContent.toLowerCase().includes(query);
      row.hidden = Boolean(query) && !match;
      if (query && match) shown++;
    });
    count.textContent = query ? `${shown} / ${section.entries.length}` : '';
    if (!empty) {
      empty = document.createElement('p');
      empty.className = 'filter-empty-row';
      main.querySelector('.table-scroll')?.after(empty);
    }
    empty.hidden = !query || shown > 0;
    empty.innerHTML = `本分类没有匹配「${escape(input.value.trim())}」的工具。<button data-search-query="${escape(input.value.trim())}">在全部工具中搜索 →</button>`;
  });
}

function home() {
  const categories = manifest.documents.flatMap((doc) =>
    doc.sections.filter((section) => section.count).map((section) => ({ ...section, doc: doc.file })));
  const tools = categories.reduce((count, category) => count + category.count, 0);
  main.innerHTML = `<div class="home-page">
    <section class="hero">
      <div class="hero-copy"><div class="eyebrow"><span class="status-dot"></span> THE DEVELOPER'S TOOLBOX</div>
        <h1>发现好工具，<br><span>把时间留给创造。</span></h1>
        <p>为开发者整理的效率工具与实用资源。<br>从灵感到实现，让每一步都更从容。</p>
        ${searchPanel(tools)}
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="orbit orbit-one"></div><div class="orbit orbit-two"></div>
        <div class="floating-badge badge-code">&lt;/&gt;</div><div class="floating-badge badge-command">⌘</div>
        <div class="tool-window"><div class="window-bar"><span></span><span></span><span></span><small>your next great idea</small></div>
          <div class="window-content"><div class="window-prompt"><span>❯</span> awesome find --inspiration</div><div class="window-line"><b>✓</b> 好用的工具 <span>found</span></div><div class="window-line"><b>✓</b> 高效的工作流 <span>ready</span></div><div class="window-line"><b>✓</b> 更多创造的时间 <span>unlocked</span></div><div class="window-bottom"><span>BUILD SOMETHING AWESOME</span><b>▊</b></div></div>
        </div><div class="art-label"><span>✦</span> Less searching. More creating.</div>
      </div>
    </section>
    <section class="stats" aria-label="工具库统计"><div><strong>${tools}<span>+</span></strong><span>实用工具与资源</span></div><div><strong>${categories.length}</strong><span>工具分类</span></div><div><strong>${manifest.documents.length}</strong><span>原始文档</span></div><div class="sync-stat"><span class="sync-icon">↻</span><div><strong>持续生长</strong><span>随仓库更新自动同步</span></div></div></section>
    <section id="categories" class="category-section"><div class="section-heading"><div><div class="eyebrow">EXPLORE THE COLLECTION</div><h2>你的下一个效率利器</h2><p>按使用场景筛选，快速找到合适的工具分类。</p></div><span class="count-label">${categories.length} 个分类，任你探索</span></div>
      <div class="category-toolbar"><div class="filter-tabs" aria-label="按使用场景筛选"><button class="selected" data-filter="all" aria-pressed="true">全部分类 <small>${categories.length}</small></button>${categoryGroups.filter((group) => group.id !== 'other').map((group) => {
        const count = categories.filter((category) => categoryGroupFor(category.title).id === group.id).length;
        return count ? `<button data-filter="${group.id}" aria-pressed="false">${escape(group.label)} <small>${count}</small></button>` : '';
      }).join('')}</div><button class="inline-search" id="home-search">⌕ 搜索所有工具 <span>↗</span></button></div>
      <div class="category-grid">${categories.map((category, i) => {
        const group = categoryGroupFor(category.title);
        return `<a class="category-card" data-group="${group.id}" href="${escape(route(category.doc, category.id))}"><div class="card-top"><span class="category-icon tone-${i % 5}">${escape(emoji(category.title))}</span><span class="card-count">${category.count} 款工具</span></div><h3>${escape(cleanTitle(category.title))}</h3><p>${escape(category.preview.join(' · '))}</p><div class="card-bottom"><span class="category-group-label">${escape(group.label)}</span><span>浏览分类 <b aria-hidden="true">↗</b></span></div></a>`;
      }).join('')}</div>
      <p class="filter-empty" hidden>这个分组暂时没有分类，请浏览全部分类。</p>
    </section>
    <section class="source-banner"><div class="source-symbol" aria-hidden="true">⌘</div><div><h2>一份文档，始终保持同步。</h2><p>所有内容直接来自仓库。分类、工具与搜索索引随每次更新自动生成。</p></div><a class="secondary-button" href="${escape(route('README.md'))}">查看原始内容 <span>→</span></a></section>
    ${footer()}</div>`;
  $('#home-search').addEventListener('click', () => openSearch());
  document.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => {
    document.querySelectorAll('[data-filter]').forEach((tab) => {
      tab.classList.toggle('selected', tab === button);
      tab.setAttribute('aria-pressed', String(tab === button));
    });
    let count = 0;
    document.querySelectorAll('.category-card').forEach((card) => {
      card.hidden = button.dataset.filter !== 'all' && card.dataset.group !== button.dataset.filter;
      if (!card.hidden) count++;
    });
    $('.filter-empty').hidden = count !== 0;
  }));
}

async function reader(file, sectionId, version) {
  const metadata = manifest.documents.find((doc) => doc.file === file);
  if (!metadata) {
    main.innerHTML = '<div class="error-state"><h1>找不到这份文档</h1><p>文档可能已被移动或删除，请从左侧导航重新选择。</p><a class="primary-button" href="?">返回工具库</a></div>';
    return;
  }
  if (!documentCache.has(file)) documentCache.set(file, await loadJSON(metadata.asset));
  if (version !== routeVersion) return;
  const doc = documentCache.get(file);
  const section = doc.sections.find((item) => item.id === sectionId);
  if (!section) {
    main.innerHTML = `<div class="error-state"><h1>找不到这个分类</h1><p>分类可能已更名，请从最新目录选择。</p><a class="primary-button" href="${escape(route(file))}">阅读文档</a></div>`;
    return;
  }
  const sections = sectionId ? [section] : doc.sections;
  const index = doc.sections.indexOf(section);
  const previous = doc.sections[index - 1];
  const next = doc.sections[index + 1];
  const title = sectionId ? cleanTitle(section.title) : doc.title;
  document.title = title === 'Awesome Tools' ? 'Awesome Tools · 文档概览' : `${title} · Awesome Tools`;
  const outlines = sectionId
    ? [...section.headings.slice(1), ...section.entries.map((entry) => ({ id: entry.anchor, title: entry.title }))]
    : doc.sections.filter((item) => item.id).map((item) => ({ id: item.id, title: cleanTitle(item.title) }));
  const sourceUrl = `https://github.com/${manifest.repository}/blob/${manifest.branch}/${file.split('/').map(encodeURIComponent).join('/')}`;
  main.innerHTML = `<div class="reader-layout"><div class="reader-column"><div class="breadcrumbs"><a href="?">工具库</a><span>/</span><a href="${escape(route(file))}">${escape(doc.title)}</a>${sectionId ? `<span>/</span><span>${escape(title)}</span>` : ''}</div>
    <div class="article-meta"><span><span class="status-dot"></span> ${escape(file)}${section.entries.length && sectionId ? ` · ${section.entries.length} 款工具` : ''}</span><a href="${escape(sourceUrl)}" target="_blank" rel="noopener noreferrer">查看仓库原文 ↗</a></div>
    ${sectionId ? '' : docHero(doc, metadata)}
    <article class="markdown-body">${sections.map((item) => item.html).join('')}</article>
    <nav class="article-pagination" aria-label="相邻分类">${previous ? `<a href="${escape(route(file, previous.id))}"><small>← 上一分类</small><strong>${escape(cleanTitle(previous.title))}</strong></a>` : '<span></span>'}${next ? `<a href="${escape(route(file, next.id))}"><small>下一分类 →</small><strong>${escape(cleanTitle(next.title))}</strong></a>` : '<span></span>'}</nav>
    ${footer()}</div><aside class="outline" aria-label="本页目录"><p>${sectionId && section.entries.length ? '本页工具' : '本页目录'} <span>${outlines.length}</span></p><nav>${outlines.map((item) => `<a href="#${encodeURIComponent(item.id)}">${escape(item.title)}</a>`).join('')}</nav><a class="back-top" href="#main">↑ 回到顶部</a></aside></div>`;
  document.querySelectorAll('.markdown-body table').forEach((table) => {
    const wrapper = document.createElement('div');
    wrapper.className = table.querySelector('tbody tr[id]') ? 'table-scroll tool-cards' : 'table-scroll';
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', '工具列表，可横向滚动');
    table.before(wrapper);
    wrapper.append(table);
  });
  attachImageFallbacks();
  if (sectionId) attachToolFilter(section);
}

function scrollToAnchor() {
  if (!location.hash) return;
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const target = document.getElementById(id);
  if (target) {
    target.scrollIntoView({ block: 'start' });
    target.classList.add('anchor-highlight');
    setTimeout(() => target.classList.remove('anchor-highlight'), 1800);
  }
}

async function renderRoute() {
  if (!manifest) return;
  const version = ++routeVersion;
  setMenu(false);
  renderSidebar($('#nav-filter').value);
  const params = new URLSearchParams(location.search);
  main.setAttribute('aria-busy', 'true');
  try {
    if (params.has('doc')) {
      await reader(params.get('doc'), params.get('section') || '', version);
    } else {
      document.title = 'Awesome Tools · 发现好工具，专注创造';
      home();
    }
    if (version === routeVersion) {
      main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      requestAnimationFrame(scrollToAnchor);
    }
  } catch (error) {
    if (version === routeVersion) reportError(main, error);
  } finally {
    if (version === routeVersion) main.removeAttribute('aria-busy');
  }
}

async function ensureSearch() {
  if (!searchPromise) {
    searchPromise = loadJSON(manifest.search).then((data) => {
      searchIndex = MiniSearch.loadJS(data, searchOptions);
    }).catch((error) => { searchPromise = null; throw error; });
  }
  return searchPromise;
}

async function openSearch(query) {
  if (!manifest) return;
  if (!dialog.open) dialog.showModal();
  if (typeof query === 'string') $('#search-input').value = query;
  $('#search-input').focus();
  $('#search-status').textContent = '正在加载全文索引…';
  try {
    await ensureSearch();
    runSearch();
  } catch (error) {
    console.error(error);
    $('#search-status').textContent = `搜索索引加载失败，请关闭后重试：${error.message}`;
  }
}

function highlight(text, terms) {
  const escaped = escape(text);
  const patterns = terms.map((term) => escape(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean);
  return patterns.length ? escaped.replace(new RegExp(patterns.join('|'), 'gi'), (match) => `<mark>${match}</mark>`) : escaped;
}

function excerpt(text, terms) {
  const condensed = text.replace(/\s+/g, ' ');
  const lower = condensed.toLowerCase();
  const positions = terms.map((term) => lower.indexOf(term.toLowerCase())).filter((index) => index >= 0);
  const position = positions.length ? Math.min(...positions) : 0;
  const start = position > 35 ? position - 35 : 0;
  return `${start ? '…' : ''}${condensed.slice(start, start + 145)}${condensed.length > start + 145 ? '…' : ''}`;
}

function runSearch() {
  if (!searchIndex) return;
  const query = $('#search-input').value.trim();
  selectedResult = -1;
  if (!query) {
    $('#search-results').innerHTML = `<div class="search-empty"><span>⌕</span><h3>好工具，从一次搜索开始</h3><p>搜索覆盖工具名称、详细介绍和全部文档内容</p><div class="hot-tags centered">${hotKeywords.map((word) => `<button data-search-query="${escape(word)}">${escape(word)}</button>`).join('')}</div></div>`;
    $('#search-status').textContent = '输入关键词，或从热门搜索开始。';
    return;
  }
  const terms = query.split(/\s+/).filter(Boolean);
  const results = searchIndex.search(query);
  $('#search-status').textContent = results.length ? `找到 ${results.length} 项结果${results.length > 50 ? '，显示前 50 项；输入更多关键词可缩小范围' : ''}` : '没有找到相关内容，请尝试更短的关键词。';
  $('#search-results').innerHTML = results.slice(0, 50).map((result) =>
    `<a class="search-result" href="${escape(route(result.doc, result.section, result.anchor))}"><span class="result-category">${escape(result.category)} <span>↗</span></span><strong>${highlight(result.title, terms)}</strong><p>${highlight(excerpt(result.text, terms), terms)}</p></a>`).join('');
}

$('#search-open').addEventListener('click', () => openSearch());
$('#search-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
$('#search-input').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 100);
});
$('#search-input').addEventListener('keydown', (event) => {
  const results = [...document.querySelectorAll('.search-result')];
  if (!results.length) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    selectedResult = selectedResult < 0
      ? (event.key === 'ArrowDown' ? 0 : results.length - 1)
      : (selectedResult + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    results.forEach((result, i) => result.classList.toggle('selected', i === selectedResult));
    results[selectedResult].scrollIntoView({ block: 'nearest' });
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    results[Math.max(0, selectedResult)].click();
  }
});
$('#menu-toggle').addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
$('#sidebar-backdrop').addEventListener('click', () => setMenu(false));
$('#nav-filter').addEventListener('input', (event) => renderSidebar(event.target.value));
document.querySelectorAll('[data-setting] button').forEach((button) => button.addEventListener('click', () =>
  applySetting(button.parentElement.dataset.setting, button.dataset.value)));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (preference('theme', 'system') === 'system') applySetting('theme', 'system', false);
});
let progressFrame;
window.addEventListener('scroll', () => {
  if (progressFrame) return;
  progressFrame = requestAnimationFrame(() => {
    progressFrame = 0;
    const max = document.documentElement.scrollHeight - innerHeight;
    $('#read-progress').style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  });
}, { passive: true });
document.addEventListener('keydown', (event) => {
  const editing = event.target instanceof HTMLElement &&
    (event.target.matches('input, textarea, select') || event.target.isContentEditable);
  if ((event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !editing)) {
    event.preventDefault();
    openSearch();
  }
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) {
    setMenu(false);
    $('#menu-toggle').focus();
  }
});
document.addEventListener('click', (event) => {
  const searchButton = event.target.closest('[data-search-query]');
  if (searchButton) {
    event.preventDefault();
    openSearch(searchButton.dataset.searchQuery);
    return;
  }
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a');
  if (!link || link.target || link.hasAttribute('download')) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin || url.pathname !== location.pathname) return;
  event.preventDefault();
  if (dialog.open) dialog.close();
  const samePage = url.search === location.search;
  history.pushState(null, '', url);
  if (samePage) {
    setMenu(false);
    if (url.hash) scrollToAnchor(); else window.scrollTo(0, 0);
  } else {
    renderRoute();
  }
});
window.addEventListener('popstate', renderRoute);
window.addEventListener('hashchange', scrollToAnchor);

try {
  manifest = await loadJSON('./site.json');
  Object.keys(settingDefaults).forEach((key) => applySetting(key, preference(key, settingDefaults[key]), false));
  await renderRoute();
} catch (error) {
  reportError(main, error);
}
