/* VI BOOT — Real-Asset Movie Loader Gate (stays up until cars, protagonists, weapons, crowd & shaders are rendered)
 * Exposes window.__viBoot = { isReady, getProgress }.
 */
(() => {
  'use strict';
  const loader = document.getElementById('vi-loader');
  if (!loader) return;
  const pctEl = document.getElementById('vl-pct');
  const msgEl = document.getElementById('vl-msg');
  const fillEl = document.getElementById('vl-fill');
  const tipK = document.getElementById('vl-tip-k');
  const tipT = document.getElementById('vl-tip-t');

  const TIPS = [
    ['PROTAGONIST SELECT', 'Click Lucy or Jason directly beside the red Ferrari on the title screen — or press J anytime on foot to switch.'],
    ['WEAPON WHEEL', 'Hold Tab or Q on foot to open the 8-slot slow-motion weapon wheel, or press 1–8 for instant swap.'],
    ['CARJACKING', 'Press F or E next to any moving public Ferrari to pull the driver out onto the street and take the wheel.'],
    ['WANTED ESCALATION', 'Three or more civilian kills within 20 seconds triggers a 5★ Mass Casualty alert with lethal NCPD units and Air One.'],
    ['LOCAL SAVE SYSTEM', 'Progress auto-saves in your browser. Open Pause → Game to manage manual save slots, load, or start a fresh run.']
  ];
  let tipIdx = 0;
  const tipTimer = setInterval(() => {
    tipIdx = (tipIdx + 1) % TIPS.length;
    if (tipK) tipK.textContent = TIPS[tipIdx][0];
    if (tipT) tipT.textContent = TIPS[tipIdx][1];
  }, 3600);

  let ready = false;
  let shownPct = 6;
  let settledFrames = 0;
  const t0 = performance.now();
  const MAX_WAIT_MS = 14000;

  function assess() {
    const elapsed = performance.now() - t0;
    const carsOk = typeof heroCar !== 'undefined' && !!heroCar && typeof CAR_TEMPLATE !== 'undefined' && !!CAR_TEMPLATE;
    const charsOk = !!(window.__viChar && __viChar.state && __viChar.state.ready);
    const crowdOk = !!(window.__viCrowd && __viCrowd.state && __viCrowd.state.ready);
    const wpnsOk = !window.__viWeapons || !__viWeapons.getLoadedCount || __viWeapons.getLoadedCount() >= 6;
    const driversOk = !window.__viDrivers || __viDrivers.isReady();
    // Wait for async landmarks/street/nature (soft 5s cap so optional GLBs never stall boot)
    const propsSoft = elapsed >= 5000;
    const bldsOk = propsSoft || !window.__viBuildings || !__viBuildings.isReady || __viBuildings.isReady();
    const streetOk = propsSoft || !window.__viStreet || !__viStreet.isReady || __viStreet.isReady();
    const natureOk = propsSoft || !window.__viNature || !__viNature.isReady || __viNature.isReady();

    let target = 12;
    let stage = 'BUILDING NEON COAST SKYLINE';
    if (carsOk) { target += 22; stage = 'POLISHING FERRARI FLEET'; }
    if (charsOk) { target += 22; stage = 'RIGGING LUCY & JASON'; }
    if (wpnsOk) { target += 14; stage = 'LOADING 8-SLOT ARSENAL'; }
    if (crowdOk) { target += 16; stage = 'POPULATING STREETS & STAGE'; }
    if (driversOk && bldsOk && streetOk && natureOk) { target += 12; stage = 'COMPILING SHADERS & LIGHTING'; }

    const allLoaded = carsOk && charsOk && crowdOk && wpnsOk && driversOk && bldsOk && streetOk && natureOk;
    if (allLoaded) {
      if (settledFrames === 1 && window.__viPerf) {
        try { __viPerf.runStaticBatch(); } catch (e) { console.warn('static batch', e); }
      }
      if (settledFrames === 2 && window.__viPerf) {
        try { __viPerf.warmCompile(); } catch (e) { console.warn('warm compile', e); }
      }
      settledFrames++;
      stage = settledFrames < 3 ? 'OPTIMIZING CITY GEOMETRY & SHADERS' : 'FINALIZING RENDER PIPELINE';
    }
    const done = (allLoaded && settledFrames >= 6 && elapsed >= 900) || elapsed >= MAX_WAIT_MS;
    return { target: done ? 100 : Math.min(98, target), stage, done };
  }

  function step() {
    if (ready) return;
    const a = assess();
    shownPct += (a.target - shownPct) * 0.18;
    if (a.done) shownPct = 100;
    const p = Math.round(shownPct);
    if (pctEl) pctEl.textContent = `LOADING ${p}%`;
    if (msgEl) msgEl.textContent = a.done ? 'READY · WELCOME TO NEON COAST' : a.stage;
    if (fillEl) fillEl.style.width = p + '%';

    if (a.done) {
      ready = true;
      clearInterval(tipTimer);
      document.body.classList.remove('vi-booting');
      // Subtle pause at 100% so GPU frames are warm before smooth cinema fade
      setTimeout(() => {
        loader.classList.add('done');
        window.dispatchEvent(new CustomEvent('vi-boot-ready'));
      }, 220);
      return;
    }
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);

  window.__viBoot = { isReady: () => ready, getProgress: () => Math.round(shownPct) };
})();
