#!/usr/bin/env node
/* ============================================================================
   yn-throttle-sys.mjs — which subsystem eats the frame under CPU throttle?
   ----------------------------------------------------------------------------
   The draw-call A/B showed that removing 72% of the draw calls only moved 4.8 ->
   8.5 fps at 4x throttle, so the bottleneck is a fixed per-frame cost, not draw
   submission. This isolates each subsystem in turn.

   Usage: node tools/yn-throttle-sys.mjs [--throttle 4] [--seconds 3]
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
    return { fps: +((n / (performance.now() - t0)) * 1000).toFixed(1), calls: s.drawCalls };
  }, SECONDS);
  console.log(`  ${label.padEnd(36)} ${String(r.fps).padStart(6)} fps   ${String(r.calls).padStart(4)} calls`);
  return r;
};

console.log(`\n=== subsystem isolation · ${THROTTLE}x CPU throttle ===\n`);
await measure('baseline');

await page.evaluate(() => window.__viWorld.setShadowsEnabled(false));
await measure('shadows off');
await page.evaluate(() => window.__viWorld.setShadowsEnabled(true));

await page.evaluate(() => window.__viWorld.setPostMode('none'));
await measure('post off');
await page.evaluate(() => window.__viWorld.setPostMode('bloom'));

await page.evaluate(() => { window.__viWorld.setShadowsEnabled(false); window.__viWorld.setPostMode('none'); });
await measure('shadows + post off');
await page.evaluate(() => { window.__viWorld.setShadowsEnabled(true); window.__viWorld.setPostMode('bloom'); });

// stop the game tick entirely — isolates simulation cost from render cost
await page.evaluate(() => { window.__abTick = window.__viceTick; window.__viceTick = function () {}; });
await measure('game tick stopped');
await page.evaluate(() => { window.__viceTick = window.__abTick; });

// stop the render entirely — isolates render cost from simulation cost
await page.evaluate(() => {
  const R = eval('ren');
  window.__abRender = R.render.bind(R);
  R.render = function () {};
});
await measure('render stopped');
await page.evaluate(() => { const R = eval('ren'); R.render = window.__abRender; });

await measure('restored');
console.log('');
await browser.close();
