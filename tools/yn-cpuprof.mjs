#!/usr/bin/env node
/* ============================================================================
   yn-cpuprof.mjs — CPU profile the game under a throttle factor
   ----------------------------------------------------------------------------
   Starts the CDP profiler, runs the game for N seconds with CPU throttling, then
   reports the top functions by SELF time. This is how we find what is actually
   eating the frame budget on a low-end device, instead of guessing.

   Usage: node tools/yn-cpuprof.mjs [--url ...] [--throttle 4] [--seconds 5]
                                    [--out reports/yn/cpuprof]
   ========================================================================== */
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };

const URL = arg('url', 'http://127.0.0.1:8884/game.html');
const THROTTLE = Number(arg('throttle', 4));
const SECONDS = Number(arg('seconds', 5));
const OUT = resolve(arg('out', join(HERE, '..', 'reports', 'yn', 'cpuprof')));

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const cdp = await page.context().newCDPSession(page);

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.evaluate(async () => {
  const t0 = performance.now();
  while (performance.now() - t0 < 90000) {
    if (window.__viBoot && window.__viBoot.isReady && window.__viBoot.isReady()) return;
    await new Promise(r => setTimeout(r, 250));
  }
});
await page.waitForTimeout(3000);

// start the game so it is actually simulating
await page.keyboard.press('Enter');
await page.waitForTimeout(2500);

if (THROTTLE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
await page.waitForTimeout(SECONDS * 1000);
const { profile } = await cdp.send('Profiler.stop');

/* ---- aggregate self time per function ---- */
const byId = new Map();
for (const n of profile.nodes) byId.set(n.id, n);
const self = new Map();
const total = profile.samples.length;
for (const id of profile.samples) {
  const n = byId.get(id);
  if (!n) continue;
  const cf = n.callFrame;
  const key = `${cf.functionName || '(anonymous)'}  ${cf.url ? cf.url.split('/').pop() : ''}:${cf.lineNumber + 1}`;
  self.set(key, (self.get(key) || 0) + 1);
}
const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 28);

console.log(`\n=== CPU profile · ${THROTTLE}x throttle · ${SECONDS}s · ${total} samples ===\n`);
console.log('  self%   function');
console.log('  ' + '-'.repeat(78));
for (const [k, v] of rows) {
  const pct = ((v / total) * 100).toFixed(1).padStart(5);
  console.log(`  ${pct}%  ${k.slice(0, 74)}`);
}

await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'cpuprof.json'), JSON.stringify({ throttle: THROTTLE, seconds: SECONDS, total, rows }, null, 2));
console.log(`\n  wrote ${join(OUT, 'cpuprof.json')}\n`);

await browser.close();
