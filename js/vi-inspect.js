/* ============================================================================
 * vi-inspect.js — the agent's eyes.
 *
 * Implements the `window.__INSPECT__` contract from AGENTS.md §3 so every frame can be
 * graded from a named viewpoint with real numbers instead of guesses.
 *
 * Why this exists: the previous development session shipped 13 phases of "visually
 * verified" work while being unable to read its own screenshots, and its draw-call probe
 * always reported `1` because `renderer.info` is reset by every composer pass. This module
 * fixes both: it instruments the RenderPass so draw calls are real, and it exposes
 * deterministic viewpoints so the same frame can be captured twice.
 *
 * Loads after vi-world.js (needs the composer) and vi-perf.js (needs getStats).
 * ========================================================================== */
(function () {
  'use strict';
  if (typeof scene === 'undefined' || typeof cam === 'undefined') return;

  const W = window.__viWorld || null;
  const P = window.__viPerf || null;

  /* ---------- 1. Real draw-call telemetry ----------
   * EffectComposer calls renderer.render() once per pass and three.js resets
   * renderer.info at the start of every render() call, so reading info.render.calls after
   * composer.render() always yields the final fullscreen-quad pass: 1 call, 1 triangle.
   * Wrapping the scene RenderPass and resetting info immediately before it gives the true
   * scene cost. */
  const stats = { sceneCalls: 0, sceneTris: 0, postCalls: 0, postTris: 0 };
  let instrumented = false;

  function instrumentComposer() {
    const composer = W && W.composer;
    if (!composer || !composer.passes || !composer.passes.length) return false;
    const rp = composer.passes[0];
    if (!rp || typeof rp.render !== 'function') return false;
    if (rp.__inspected) { instrumented = true; return true; }
    const orig = rp.render.bind(rp);
    rp.render = function (renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
      renderer.info.reset();
      orig(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      stats.sceneCalls = renderer.info.render.calls;
      stats.sceneTris = renderer.info.render.triangles;
    };
    rp.__inspected = true;
    // total across the whole frame, post passes included
    const origComposerRender = composer.render.bind(composer);
    composer.render = function () {
      const r = origComposerRender();
      stats.postCalls = Math.max(0, ren.info.render.calls - stats.sceneCalls);
      stats.postTris = Math.max(0, ren.info.render.triangles - stats.sceneTris);
      return r;
    };
    instrumented = true;
    return true;
  }

  /* ---------- 2. Viewpoints ----------
   * Each viewpoint is a player position + facing yaw. The chase camera follows the player,
   * so this is enough to reproduce the same frame deterministically. */
  const VIEWPOINTS = {
    hero:          { pos: [6, 0, 33],    yaw: Math.PI,        note: 'title car, front three-quarter' },
    street_level:  { pos: [0, 0, 34],    yaw: Math.PI,        note: 'downtown street, eye level' },
    closeup_car:   { pos: [9.2, 0, 27],  yaw: -Math.PI / 2,  note: 'beside the hero car' },
    neon_wall:     { pos: [16.6, 0, 25], yaw: Math.PI * 0.75, note: 'shopfront neon' },
    beach:         { pos: [0, 0, 250],   yaw: Math.PI,        note: 'south beach / stage approach' },
    stage:         { pos: [0, 0, 306],   yaw: Math.PI,        note: 'YEN NEETHI main stage' },
    port:          { pos: [420, 0, -120], yaw: Math.PI * 0.5, note: 'port of vice' },
    overview:      { pos: [0, 0, 34],    yaw: Math.PI,        note: 'downtown, wide' },
  };

  /* ---------- 2b. Landmark camera locks (T1-2 modular building kit) ----------
   * The six authored landmark towers are 26-105 m tall and sit inside a dense
   * 40-90 m block, so no ground-level chase-camera position has a clear line of
   * sight to them (verified: 48 candidate ring positions, 0 clear). These locks
   * pin the camera to an aerial three-quarter pose instead, which is both the
   * only unobstructed angle and a repeatable one. */
  const LANDMARK_CAMS = {
    landmark_artdeco: { pos: [-89, 175, -18], look: [-89, 40, -89], fov: 46, note: 'art-deco tower, aerial 3/4' },
    landmark_glass:   { pos: [89, 210, -18],  look: [89, 52, -89],  fov: 46, note: 'glass curtain-wall tower, aerial 3/4' },
    landmark_midrise: { pos: [-63, 78, 152],  look: [-63, 14, 89],  fov: 46, note: 'Miami deco mid-rise, aerial 3/4' },
    landmark_row:     { pos: [0, 260, 230],   look: [0, 20, 0],     fov: 52, note: 'whole skyline with all landmarks' },
  };

  function applyViewpoint(name) {
    const v = VIEWPOINTS[name];
    if (!v) {
      // landmark camera locks are a separate mechanism: pin the camera, skip the chase rig
      const L = LANDMARK_CAMS[name];
      if (!L) return false;
      window.__viCamLock = { pos: L.pos, look: L.look, fov: L.fov, showPlayer: false, frames: 100000 };
      return true;
    }
    if (typeof S !== 'undefined' && S && S.pos) {
      S.pos.set(v.pos[0], v.pos[1], v.pos[2]);
      if (typeof S.yaw === 'number') S.yaw = v.yaw;
      if (typeof S.pitch === 'number') S.pitch = 0;
      if (typeof S.inCar !== 'undefined') S.inCar = null;
    }
    if (typeof pl !== 'undefined' && pl && pl.position) pl.position.set(v.pos[0], v.pos[1], v.pos[2]);
    // snap the chase camera so the very next frame is already framed correctly
    if (typeof cam !== 'undefined' && cam && cam.position) {
      cam.position.set(v.pos[0] - Math.sin(v.yaw) * 4.2, v.pos[1] + 2.1, v.pos[2] - Math.cos(v.yaw) * 4.2);
      cam.lookAt(v.pos[0], v.pos[1] + 1.5, v.pos[2]);
    }
    return true;
  }

  /* ---------- 3. State control ---------- */
  const state = { timeOfDay: 'dusk', rain: false, exposure: 1.22 };

  function setState(partial) {
    if (!partial) return state;
    if (typeof partial.exposure === 'number') {
      state.exposure = partial.exposure;
      if (W && W.setExposure) W.setExposure(partial.exposure);
    }
    if (partial.timeOfDay) {
      state.timeOfDay = partial.timeOfDay;
      if (W && W.setTimeOfDay) W.setTimeOfDay(partial.timeOfDay);
    }
    if (typeof partial.rain === 'boolean') {
      state.rain = partial.rain;
      if (W && W.setRain) W.setRain(partial.rain);
    }
    return state;
  }

  /* ---------- 4. Stats ---------- */
  function getStats() {
    instrumentComposer();   // re-attach if the composer was rebuilt by a settings change
    const base = (P && P.getStats) ? P.getStats() : {};
    const mem = (ren && ren.info && ren.info.memory) ? ren.info.memory : {};
    const progs = (ren && ren.info && ren.info.programs) ? ren.info.programs.length : 0;
    let meshes = 0, skinned = 0, lights = 0, objects = 0;
    if (typeof scene !== 'undefined' && scene) {
      scene.traverse(o => { objects++; if (o.isMesh) meshes++; if (o.isSkinnedMesh) skinned++; if (o.isLight) lights++; });
    }
    return {
      fps: base.fps || 0,
      frameMs: base.emaMs || 0,
      drawCalls: stats.sceneCalls,
      triangles: stats.sceneTris,
      postDrawCalls: stats.postCalls,
      geometries: mem.geometries || 0,
      textures: mem.textures || 0,
      programs: progs,
      memoryMB: Math.round(((mem.geometries || 0) * 0.05 + (mem.textures || 0) * 0.8)),
      pixelRatio: base.pr || 1,
      hwTier: base.hwTier || 'unknown',
      gpu: base.gpuStr || 'unknown',
      post: base.post || 'unknown',
      shadowsOn: !!base.shadowsOn,
      objects, meshes, skinned, lights,
      preset: base.preset || 'unknown',
      cpuMs: base.cpuMs || 0,
      shadowCadence: base.shadowCadence || 0,
      shadowSize: base.shadowSize || 0,
      batchStats: base.batchStats || null,
      state: { ...state },
    };
  }

  /* ---------- 5. Screenshot readiness ---------- */
  function screenshotReady() {
    return new Promise(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  }

  /* ---------- 6. Ready promise ---------- */
  const ready = new Promise(resolve => {
    const t0 = performance.now();
    const tick = () => {
      if (window.__viBoot && window.__viBoot.isReady && window.__viBoot.isReady()) {
        instrumentComposer();
        resolve();
      } else if (performance.now() - t0 > 30000) {
        instrumentComposer();
        resolve();
      } else {
        setTimeout(tick, 120);
      }
    };
    tick();
  });

  /* ---------- 7. Public surface ---------- */
  window.__INSPECT__ = {
    ready,
    viewpoints: Object.keys(VIEWPOINTS).concat(Object.keys(LANDMARK_CAMS)),
    viewpointInfo: VIEWPOINTS,
    landmarkCams: LANDMARK_CAMS,
    teleport(name) {
      const ok = applyViewpoint(name);
      if (ok) return screenshotReady();
      return Promise.resolve(false);
    },
    /* Pin the camera to an exact pose for one evidence shot. The game's chase rig
       is skipped while the lock is active (see __viCamLock in game.html). */
    lockCam(pos, look, opts) {
      window.__viCamLock = Object.assign({ pos, look, fov: 58, showPlayer: false, frames: 900 }, opts || {});
      return screenshotReady();
    },
    unlockCam() { window.__viCamLock = null; },
    setState,
    getStats,
    screenshotReady,
    // escape hatch for ad-hoc probing
    _stats: stats,
    _instrument: instrumentComposer,
  };

  // keep trying to instrument until the composer exists
  const iv = setInterval(() => { if (instrumentComposer()) clearInterval(iv); }, 250);
  setTimeout(() => clearInterval(iv), 20000);
})();
