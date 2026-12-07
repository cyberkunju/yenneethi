#!/usr/bin/env node
/* ============================================================================
   build.mjs — production build for YEN NEETHI 2K2VI
   ----------------------------------------------------------------------------
   Produces a deployable `dist/` from the repo:

     - every .js under js/ and tools/ is minified with terser (no mangling of
       top-level names: the game's modules are classic scripts that share globals
       through window, and several read each other's top-level `let`/`const`
       bindings as bare identifiers)
     - every .css is minified (comments + whitespace only)
     - game.html is copied and its ?v= cache-busting tokens are rewritten to a
       content hash, so a deploy can never serve a stale mix of old and new files
     - assets are copied as-is (they are already through the promotion gate)
     - gzip sizes are reported so the real transfer cost is visible

   Usage: node tools/build.mjs [--out dist] [--no-minify]
   ========================================================================== */
import { minify } from 'terser';
import { readFile, writeFile, mkdir, readdir, copyFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, extname, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');

const argv = process.argv.slice(2);
const OUT = resolve(REPO, argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'dist');
const MINIFY = !argv.includes('--no-minify');

/* ---------- helpers ---------- */
const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 8);
const gz = (buf) => gzipSync(buf, { level: 9 }).length;
const fmt = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';

async function walk(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (['node_modules', '.git', 'dist', 'reports', 'assets/raw'].includes(e.name)) continue;
      await walk(p, out);
    } else out.push(p);
  }
  return out;
}

/* ---------- minifiers ---------- */
async function minJs(src, name) {
  const r = await minify(src, {
    // Do NOT mangle top-level names: these are classic scripts sharing globals.
    mangle: { toplevel: false, keep_classnames: true, keep_fnames: false },
    compress: { passes: 2, drop_debugger: true, pure_getters: false, unsafe: false },
    format: { comments: false },
    sourceMap: false,
  });
  if (!r.code) throw new Error('terser produced nothing for ' + name);
  return r.code;
}
function minCss(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>~+])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

/* ---------- build ---------- */
const t0 = Date.now();
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const files = await walk(REPO);
const rows = [];
let rawTotal = 0, outTotal = 0, gzTotal = 0, failed = 0, codeRaw = 0, codeOut = 0;

for (const abs of files) {
  const rel = relative(REPO, abs).replace(/\\/g, '/');
  if (rel.startsWith('.github/') || rel === 'tools/build.mjs' || rel === 'tools/ci-verify.mjs') continue;
  const ext = extname(rel).toLowerCase();
  const dest = join(OUT, rel);
  await mkdir(dirname(dest), { recursive: true });

  const src = await readFile(abs);
  rawTotal += src.length;

  let out = src;
  /* Skip files that are already minified or are third-party vendor builds: terser
     re-minifying three.min.js made it 5 KB LARGER, and the draco decoder is a
     generated blob that gains nothing. */
  const skipMin = /\.min\.js$/i.test(rel) || rel.startsWith('assets/vendor/') || /^js\/drceo_/.test(rel);
  if (MINIFY && ext === '.js' && !skipMin) {
    try { out = Buffer.from(await minJs(src.toString('utf8'), rel)); }
    catch (e) { failed++; console.warn(`  ! ${rel}: ${e.message} — copied unminified`); }
  } else if (MINIFY && ext === '.css') {
    out = Buffer.from(minCss(src.toString('utf8')));
  }
  await writeFile(dest, out);
  outTotal += out.length;
  gzTotal += gz(out);
  const isCode = (ext === '.js' || ext === '.css' || ext === '.html') && !skipMin;
  if (isCode) { codeRaw += src.length; codeOut += out.length; }
  if (ext === '.js' || ext === '.css' || ext === '.html') {
    rows.push({ rel, raw: src.length, out: out.length, gz: gz(out) });
  }
}

/* ---------- rewrite cache-busting tokens in game.html ---------- */
const htmlPath = join(OUT, 'game.html');
let html = await readFile(htmlPath, 'utf8');
let rewrites = 0;
html = html.replace(/(src|href)="([^"?]+)\?v=[^"]*"/g, (m, attr, path) => {
  const f = join(OUT, path.replace(/^\.?\//, ''));
  try {
    const buf = readFileSync(f);
    rewrites++;
    return `${attr}="${path}?v=${hash(buf)}"`;
  } catch { return m; }
});
await writeFile(htmlPath, html);

/* ---------- report ---------- */
rows.sort((a, b) => b.out - a.out);
console.log('\n  file'.padEnd(46) + 'raw'.padStart(10) + 'min'.padStart(10) + 'gzip'.padStart(10));
console.log('  ' + '-'.repeat(74));
for (const r of rows.slice(0, 14)) {
  console.log('  ' + r.rel.padEnd(44) + fmt(r.raw).padStart(10) + fmt(r.out).padStart(10) + fmt(r.gz).padStart(10));
}
if (rows.length > 14) console.log(`  … ${rows.length - 14} more`);

const pct = rawTotal ? ((1 - outTotal / rawTotal) * 100).toFixed(1) : '0';
const codePct = codeRaw ? ((1 - codeOut / codeRaw) * 100).toFixed(1) : '0';
console.log('\n  ' + '-'.repeat(74));
console.log(`  total        ${fmt(rawTotal).padStart(10)}${fmt(outTotal).padStart(10)}${fmt(gzTotal).padStart(10)}`);
console.log(`  code only    ${fmt(codeRaw).padStart(10)}${fmt(codeOut).padStart(10)}`);
console.log(`  code minified ${codePct}% smaller · whole tree ${pct}% smaller (assets dominate) · gzip ${((1 - gzTotal / rawTotal) * 100).toFixed(1)}% smaller than raw`);
console.log(`  ${rewrites} cache-busting tokens rewritten to content hashes`);
if (failed) console.log(`  ${failed} file(s) could not be minified (copied as-is)`);
console.log(`  built ${OUT} in ${Date.now() - t0} ms\n`);
