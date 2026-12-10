/* vi-telemetry.js — opt-in field diagnostics (?ynlog=1). INERT unless the URL
 * carries ynlog=1: beacons fps/governor/error snapshots to /api/log every 5s and
 * shows a small on-screen chip. Zero footprint in normal play. */
(function () {
  'use strict';
  try {
    if (new URLSearchParams(location.search).get('ynlog') !== '1') return;
  } catch (e) { return; }

  var errs = [];
  function cap() { if (errs.length > 40) errs.shift(); }
  window.addEventListener('error', function (e) { errs.push({ t: 'err', m: String(e.message || '').slice(0, 160), at: Math.round(performance.now() / 1000) }); cap(); });
  window.addEventListener('unhandledrejection', function (e) { errs.push({ t: 'rej', m: String(e.reason || '').slice(0, 160), at: Math.round(performance.now() / 1000) }); cap(); });

  var frames = [];
  var last = performance.now();
  (function raf(now) {
    var dt = now - last; last = now;
    if (dt > 0 && dt < 5000) frames.push(dt);
    requestAnimationFrame(raf);
  })(last);

  function pct(arr, p) {
    if (!arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    return +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1);
  }
  function gov() { try { return (window.__viPerf && __viPerf.getStats) ? __viPerf.getStats() : {}; } catch (e) { return {}; } }
  function stats() { try { return (window.__INSPECT__ && __INSPECT__.getStats) ? __INSPECT__.getStats() : {}; } catch (e) { return {}; } }

  function snapshot() {
    var g = gov(), st = stats();
    return {
      ts: new Date().toISOString(),
      fpsWin: { n: frames.length, p50: pct(frames, 0.5), p95: pct(frames, 0.95), p99: pct(frames, 0.99), max: frames.length ? Math.round(Math.max.apply(null, frames)) : 0 },
      gov: { preset: g.preset, pr: g.pr, post: g.post, panic: g.panicLevel, ema: g.emaMs, dispFps: g.fps, cpuMs: g.cpuMs, tier: g.hwTier, gpu: g.gpuStr, shadowCad: g.shadowCadence, shadowSize: g.shadowSize, shadowsOn: g.shadowsOn, batched: g.batched },
      stats: { calls: st.drawCalls, tris: st.triangles, progs: st.programs, tex: st.textures, objects: st.objects, preset: st.preset, pr: st.pixelRatio },
      heapMB: (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null),
      errs: errs.slice(-6),
    };
  }
  function send(kind) {
    var payload;
    try { payload = JSON.stringify(kind ? { kind: kind, snap: snapshot() } : { kind: 'ynlog', snap: snapshot() }); } catch (e) { return; }
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/api/log', new Blob([payload], { type: 'application/json' }));
      else fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function () {});
    } catch (e) {}
    frames = [];
  }

  var gpu = '';
  try {
    var c = document.createElement('canvas');
    var gl = c.getContext('webgl2') || c.getContext('webgl');
    var ex = gl && gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ex ? String(gl.getParameter(ex.UNMASKED_RENDERER_WEBGL)) : (gl ? String(gl.getParameter(gl.RENDERER)) : '');
  } catch (e) {}
  try {
    var first = JSON.stringify({
      kind: 'ynlog-start',
      dev: {
        ua: navigator.userAgent.slice(0, 140), gpu: gpu.slice(0, 110), dpr: window.devicePixelRatio,
        screen: screen.width + 'x' + screen.height, cores: navigator.hardwareConcurrency || null,
        memGB: navigator.deviceMemory || null, touch: ('ontouchstart' in window),
      },
      ts: new Date().toISOString(),
    });
    if (navigator.sendBeacon) navigator.sendBeacon('/api/log', new Blob([first], { type: 'application/json' }));
  } catch (e) {}

  var chip = document.createElement('div');
  chip.setAttribute('style', 'position:fixed;left:8px;top:8px;z-index:99999;background:rgba(0,0,0,.55);color:#7CFC9A;font:11px monospace;padding:4px 8px;border-radius:4px;pointer-events:none;max-width:92vw;white-space:nowrap;overflow:hidden');
  chip.textContent = 'YNLOG …';
  (document.body || document.documentElement).appendChild(chip);
  setInterval(function () {
    var g = gov();
    var recent = frames.slice(-180);
    var fps = recent.length ? Math.round(1000 / (recent.reduce(function (a, b) { return a + b; }, 0) / recent.length)) : 0;
    chip.textContent = 'YNLOG ' + fps + 'fps ' + (g.preset || '?') + ' pr' + (g.pr != null ? (+g.pr).toFixed(2) : '?') + ' ' + (g.post || '?') + ' panic' + (g.panicLevel || 0) + ' ema' + (g.emaMs || '?') + 'ms';
  }, 1000);

  setInterval(function () { send('ynlog'); }, 5000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') send('ynlog'); });
  window.addEventListener('pagehide', function () { send('ynlog'); });
})();
