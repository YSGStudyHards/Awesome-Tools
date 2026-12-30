import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import MiniSearch from 'minisearch';
import { parseDocument, renderDocument, rewriteUrl, searchEntries } from '../content.mjs';
import { categoryGroupFor, route, searchOptions } from '../shared.mjs';

const repository = 'YSGStudyHards/Awesome-Tools';
const fixture = `# Tools

Intro with [guide](guides/中文.md#安装) and [download](assets/example.zip).

## 🤖AI 工具

| 工具 | 介绍 | 地址 |
| --- | --- | --- |
| Cursor | AI 编程编辑器 | https://cursor.com |
| 截图助手 | 支持滚动截屏和文字识别 | https://example.com |
| | | |

## 🤖AI 工具

Repeated heading.

\`\`\`md
## Not a category
\`\`\`
`;

function render(source = fixture, file = 'README.md', extra = []) {
  const parsed = parseDocument(source, file);
  const documents = new Map([[file, parsed], ...extra.map(([name, text]) => [name, parseDocument(text, name)])]);
  return { result: renderDocument(parsed, documents, repository, 'main'), documents };
}

test('derives sections, stable GitHub anchors and nonempty tools without treating fenced code as headings', () => {
  const { result } = render();
  assert.deepEqual(result.sections.map((section) => section.id), ['', 'ai-工具', 'ai-工具-1']);
  assert.equal(result.sections[1].entries.length, 2);
  assert.match(result.sections[1].html, /<tr id="tool-cursor">/);
  assert.match(result.sections[1].html, /<td><\/td>/);
  assert.match(result.sections[2].html, /## Not a category/);
});

test('discovers newly added documents and rewrites nested Markdown and raw asset paths', () => {
  const { result, documents } = render(fixture, 'README.md', [['guides/中文.md', '# Guide\n\n## 安装\nHello']]);
  assert.match(result.sections[0].html, /href="\?doc=guides%2F/);
  const target = rewriteUrl('../README.md#ai-工具', 'guides/中文.md', documents, repository, 'main');
  assert.equal(target, route('README.md', 'ai-工具', 'ai-工具'));
  assert.equal(rewriteUrl('../assets/a%20b.png', 'guides/中文.md', documents, repository, 'main'), './raw/assets/a%20b.png');
  assert.match(result.sections[0].html, /\.\/raw\/assets\/example.zip/);
});

test('upstream README navigation stays on site while external resources remain external', () => {
  const { documents } = render();
  assert.equal(rewriteUrl('https://github.com/YSGStudyHards/Awesome-Tools/tree/main?tab=readme-ov-file#ai-工具', 'README.md', documents, repository, 'main'), route('README.md', 'ai-工具', 'ai-工具'));
  assert.equal(rewriteUrl('https://github.com/YSGStudyHards/Awesome-Tools/issues', 'README.md', documents, repository, 'main'), 'https://github.com/YSGStudyHards/Awesome-Tools/issues');
  assert.equal(rewriteUrl('https://example.com/tool', 'README.md', documents, repository, 'main'), 'https://example.com/tool');
});

test('reference links, inline HTML images and code survive safe rendering without executable HTML', () => {
  const source = '## 安全\n\n[链接][ref]\n\n[ref]: https://example.com\n\n<img src="assets/a.png" width="50%" onerror="alert(1)">\n\n<script>alert(1)</script>\n\n`<script>`';
  const { result } = render(source);
  const html = result.sections[1].html;
  assert.match(html, /href="https:\/\/example.com"/);
  assert.match(html, /src=".\/raw\/assets\/a.png"/);
  assert.match(html, /width="50%"/);
  assert.match(html, /referrerpolicy="no-referrer"/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /onerror|<script>/);
});

test('document summary uses the first substantial paragraph', () => {
  const { result } = render('![](https://example.com/a.png)\n\n## 前言\n\n短句\n\n这是一段足够长的项目介绍文字，用于在概览页中展示项目简介。');
  assert.equal(result.summary, '这是一段足够长的项目介绍文字，用于在概览页中展示项目简介。');
});

test('serialized search finds Chinese descriptions and English names with correct deep links', () => {
  const { result } = render();
  const index = new MiniSearch(searchOptions);
  index.addAll(searchEntries([result]));
  const restored = MiniSearch.loadJS(JSON.parse(JSON.stringify(index)), searchOptions);
  assert.equal(restored.search('Cursor')[0].title, 'Cursor');
  const matches = restored.search('滚动截屏');
  assert.ok(matches.some((item) => item.title === '截图助手'));
  const tool = matches.find((item) => item.title === '截图助手');
  assert.equal(tool.doc, 'README.md');
  assert.equal(tool.section, 'ai-工具');
  assert.equal(tool.anchor, 'tool-截图助手');
  assert.equal(restored.search('nonexistentXYZ987').length, 0);
});

test('all existing source bytes remain unchanged and every populated table row is represented', async () => {
  const file = new URL('../../README.md', import.meta.url);
  const before = await readFile(file);
  const { result } = render(before.toString('utf8'));
  const entries = result.sections.flatMap((section) => section.entries);
  const sourceNames = before.toString('utf8').split('\n')
    .filter((line) => /^\|\s*[^|\s]/.test(line))
    .map((line) => line.split('|')[1].trim())
    .filter((name) => !/^:?-+:?$/.test(name) && name !== '工具名称');
  assert.equal(entries.length, sourceNames.length);
  assert.deepEqual(entries.map((entry) => entry.title), sourceNames);
  assert.ok(entries.some((entry) => entry.title === 'GitHub Copilot'));
  for (const section of result.sections.filter((section) => section.count)) {
    assert.notEqual(categoryGroupFor(section.title).id, 'other', `Uncategorized section: ${section.title}`);
  }
  assert.deepEqual(await readFile(file), before);
});
