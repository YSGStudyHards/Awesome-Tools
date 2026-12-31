import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, copyFile, symlink, rm, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import MiniSearch from 'minisearch';
import { searchOptions } from '../shared.mjs';

test('build discovers document changes without publishing the issue template or editing sources', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'awesome-tools-build-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const site = path.join(root, 'site');
  await mkdir(site);
  const originalSite = fileURLToPath(new URL('../', import.meta.url));
  for (const file of ['build.mjs', 'content.mjs', 'shared.mjs', 'app.js', 'index.html', 'style.css', 'favicon.svg']) {
    await copyFile(path.join(originalSite, file), path.join(site, file));
  }
  await symlink(path.join(originalSite, 'node_modules'), path.join(site, 'node_modules'), 'junction');
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  await mkdir(path.join(root, 'docs'));
  await mkdir(path.join(root, 'assets'));
  const readme = Buffer.from('# Tools\r\n\r\n## 示例\r\n\r\n[文档](<docs/新 文档.md>)\r\n');
  const added = Buffer.from('# 新文档\n\n## 使用方法\n\n独特搜索词\n\n![图](../assets/example.svg)\n');
  const image = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  await writeFile(path.join(root, 'README.md'), readme);
  await writeFile(path.join(root, 'docs/新 文档.md'), added);
  await writeFile(path.join(root, 'assets/example.svg'), image);
  await writeFile(path.join(root, 'issue_template.md'), '# Issue template\n\nzztemplateonly\n');
  git('add', 'README.md', 'docs', 'assets', 'issue_template.md');
  git('-c', 'user.name=Docs Test', '-c', 'user.email=docs-test@example.invalid', 'commit', '-qm',
    'Fixture\n\nCo-authored-by: copilot-swe-agent[bot] <198982749+Copilot@users.noreply.github.com>');
  const runBuild = () => execFileSync(process.execPath, [path.join(site, 'build.mjs')], {
    cwd: root, stdio: 'pipe', env: { ...process.env, GITHUB_REPOSITORY: 'YSGStudyHards/Awesome-Tools' },
  });
  runBuild();
  const manifest = JSON.parse(await readFile(path.join(site, 'dist/site.json'), 'utf8'));
  assert.deepEqual(manifest.documents.map((doc) => doc.file), ['README.md', 'docs/新 文档.md']);
  const index = MiniSearch.loadJSON(await readFile(path.join(site, 'dist', manifest.search), 'utf8'), searchOptions);
  assert.equal(index.search('zztemplateonly').length, 0);
  await assert.rejects(readFile(path.join(site, 'dist/raw/issue_template.md')), { code: 'ENOENT' });
  const doc = JSON.parse(await readFile(path.join(site, 'dist', manifest.documents[1].asset), 'utf8'));
  assert.match(doc.sections[1].html, /独特搜索词/);
  assert.match(doc.sections[1].html, /src=".\/raw\/assets\/example.svg"/);
  assert.deepEqual(await readFile(path.join(root, 'README.md')), readme);
  assert.deepEqual(await readFile(path.join(root, 'docs/新 文档.md')), added);
  assert.deepEqual(await readFile(path.join(site, 'dist/raw/README.md')), readme);
  assert.equal(await readFile(path.join(site, 'dist/raw/assets/example.svg'), 'utf8'), image);

  await rename(path.join(root, 'docs/新 文档.md'), path.join(root, 'docs/renamed.md'));
  git('add', 'docs');
  runBuild();
  const renamed = JSON.parse(await readFile(path.join(site, 'dist/site.json'), 'utf8'));
  assert.deepEqual(renamed.documents.map((item) => item.file), ['README.md', 'docs/renamed.md']);
  await assert.rejects(readFile(path.join(site, 'dist/raw/docs/新 文档.md')), { code: 'ENOENT' });

  await rm(path.join(root, 'docs/renamed.md'));
  git('add', 'docs');
  runBuild();
  const deleted = JSON.parse(await readFile(path.join(site, 'dist/site.json'), 'utf8'));
  assert.deepEqual(deleted.documents.map((item) => item.file), ['README.md']);
  await assert.rejects(readFile(path.join(site, 'dist/raw/docs/renamed.md')), { code: 'ENOENT' });
});
