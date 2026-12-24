import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import MiniSearch from 'minisearch';
import { parseDocument, renderDocument, searchEntries } from './content.mjs';
import { searchOptions } from './shared.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const out = path.join(here, 'dist');
const repository = process.env.GITHUB_REPOSITORY || 'YSGStudyHards/Awesome-Tools';
const branch = process.env.DOCS_BRANCH || 'main';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const files = git('ls-files', '-z').split('\0').filter(Boolean);
const contentFiles = files.filter((file) =>
  file !== 'issue_template.md' && !file.startsWith('site/') && !file.startsWith('.github/'));
const markdownFiles = contentFiles.filter((file) => /\.(md|markdown)$/i.test(file));
if (!markdownFiles.includes('README.md')) throw new Error('README.md is required to build the documentation.');

const documents = new Map();
for (const file of markdownFiles) {
  documents.set(file, parseDocument(await readFile(path.join(root, file), 'utf8'), file));
}
const rendered = [...documents.values()].map((doc) =>
  renderDocument(doc, documents, repository, branch));
await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'assets'), { recursive: true });
const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 12);
async function jsonAsset(name, data) {
  const json = JSON.stringify(data);
  const file = `assets/${name}-${hash(json)}.json`;
  await writeFile(path.join(out, file), json);
  return file;
}

const index = new MiniSearch(searchOptions);
index.addAll(searchEntries(rendered));
const manifest = {
  repository, branch,
  revision: git('rev-parse', '--short', 'HEAD'),
  updated: git('log', '-1', '--format=%cI', '--', ...markdownFiles),
  search: await jsonAsset('search', index.toJSON()),
  documents: [],
};
for (const doc of rendered) {
  manifest.documents.push({
    file: doc.file, title: doc.title,
    asset: await jsonAsset(`doc-${hash(doc.file)}`, doc),
    sections: doc.sections.map(({ id, title, entries }) => ({
      id, title, count: entries.length, preview: entries.slice(0, 3).map((entry) => entry.title),
    })),
  });
}
// Raw files are copied byte-for-byte; relative images, downloads and source links remain usable.
for (const file of contentFiles) {
  const target = path.join(out, 'raw', file);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, file), target);
}
await writeFile(path.join(out, 'site.json'), JSON.stringify(manifest));
const bundled = await build({
  entryPoints: [path.join(here, 'app.js')],
  bundle: true, minify: true, format: 'esm', target: 'es2022',
  outdir: path.join(out, 'assets'), entryNames: '[name]-[hash]', metafile: true,
});
const appFile = Object.keys(bundled.metafile.outputs).find((file) => file.endsWith('.js'));
const css = await readFile(path.join(here, 'style.css'));
const cssFile = `assets/style-${hash(css)}.css`;
await writeFile(path.join(out, cssFile), css);
const html = (await readFile(path.join(here, 'index.html'), 'utf8'))
  .replace('__APP__', path.relative(out, path.resolve(appFile)).split(path.sep).join('/'))
  .replace('__STYLE__', cssFile);
await writeFile(path.join(out, 'index.html'), html);
await writeFile(path.join(out, '.nojekyll'), '');
await copyFile(path.join(here, 'favicon.svg'), path.join(out, 'favicon.svg'));
console.log(`Built ${rendered.length} documents, ${manifest.documents.reduce((n, doc) => n + doc.sections.filter((s) => s.count).length, 0)} tool categories, ${rendered.reduce((n, doc) => n + doc.sections.reduce((sum, s) => sum + s.entries.length, 0), 0)} tools.`);
