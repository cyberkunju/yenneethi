#!/usr/bin/env node
/* ============================================================================
   yn-throttle-ab.mjs — does reducing draw calls actually help under CPU throttle?
   ----------------------------------------------------------------------------
   Loads the game, applies a CPU throttle, measures a baseline, then hides
   progressively more of the scene and re-measures. If FPS does not move when the
   draw calls halve, the bottleneck is elsewhere and optimising draw calls is a
   waste of time. This is the experiment that decides where to spend effort.

   Usage: node tools/yn-throttle-ab.mjs [--throttle 4] [--seconds 3]
   ========================================================================== */
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const THROTTLE = Number(arg('throttle', 4));
const SECONDS = Number(arg('seconds', 3));
const URL = arg('url', 'http://127.0.0.1:8884/game.html');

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
await page.keyboard.press('Enter');
await page.waitForTimeout(2500);
if (THROTTLE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
await page.waitForTimeout(1500);

const measure = async (label) => {
  const r = await page.evaluate(async (secs) => {
    const t0 = performance.now();
    let n = 0;
    while (performance.now() - t0 < secs * 1000) { await new Promise(r => setTimeout(r, 8)); n++; }
    const s = window.__INSPECT__.getStats();
    return { fps: +((n / (performance.now() - t0)) * 1000).toFixed(1), calls: s.drawCalls, tris: s.triangles };
  }, SECONDS);
  console.log(`  ${label.padEnd(34)} ${String(r.fps).padStart(6)} fps   ${String(r.calls).padStart(4)} calls   ${r.tris} tris`);
  return r;
};

console.log(`\n=== draw-call sensitivity · ${THROTTLE}x CPU throttle ===\n`);
const base = await measure('baseline');

// hide half of the plain meshes (by index parity) — keeps the scene recognisable
await page.evaluate(() => {
  const sc = eval('scene');
  const list = [];
  sc.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && o.visible) list.push(o); });
  window.__abHidden = [];
  list.forEach((o, i) => { if (i % 2 === 0) { window.__abHidden.push(o); o.visible = false; } });
});
const half = await measure('half the meshes hidden');

await page.evaluate(() => {
  const sc = eval('scene');
  sc.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && o.visible) { window.__abHidden.push(o); o.visible = false; } });
});
const none = await measure('all plain meshes hidden');

await page.evaluate(() => { (window.__abHidden || []).forEach(o => { o.visible = true; }); });
const restored = await measure('restored');

console.log(`\n  draw calls ${base.calls} -> ${none.calls} (${Math.round((1 - none.calls / base.calls) * 100)}% fewer)`);
console.log(`  fps        ${base.fps} -> ${none.fps} (${base.fps > 0 ? (((none.fps / base.fps) - 1) * 100).toFixed(1) : 0}% change)\n`);

await browser.close();
