/* ============================================================================
 * vi-audio.js — district ambience and one-shot life.
 *
 * The game had a single flat noise bed plus engine/siren/gun synthesis, so every part of
 * the city sounded the same. This module gives each district its own ambience bed and
 * crossfades between them as the player moves, plus occasional one-shots (gulls on the
 * beach, horns at the port, distant traffic downtown).
 *
 * Everything is synthesised from one shared noise buffer — no audio assets, no downloads.
 * Audio only starts after a user gesture, matching the rest of the game.
 *
 * Exposes window.__viAudio. Disable with ?vi-off=audio.
 * ========================================================================== */
(function () {
  'use strict';
  if (typeof ac !== 'function') return;
  if (/[?&]vi-off=[^&]*\baudio\b/.test(location.search)) return;

  let ctx = null, master = null, started = false;
  const beds = {};          // district key -> { gain, filter, src }
  let currentKey = null;
  let oneShotTimer = 0;

  // district key -> bed character
  const BEDS = {
    beach:    { type: 'lowpass',  freq: 420,  q: 0.7, vol: 0.30, lfo: 0.11, lfoAmt: 0.16 },  // surf
    marina:   { type: 'bandpass', freq: 760,  q: 1.1, vol: 0.16, lfo: 0.23, lfoAmt: 0.10 },  // lapping water
    uptown:   { type: 'lowpass',  freq: 620,  q: 0.6, vol: 0.13, lfo: 0.07, lfoAmt: 0.06 },  // park
    westside: { type: 'lowpass',  freq: 300,  q: 0.5, vol: 0.08, lfo: 0.05, lfoAmt: 0.04 },  // quiet residential
    eastbay:  { type: 'bandpass', freq: 1250, q: 0.9, vol: 0.15, lfo: 0.17, lfoAmt: 0.09 },  // traffic
    downtown: { type: 'lowpass',  freq: 520,  q: 0.8, vol: 0.20, lfo: 0.13, lfoAmt: 0.10 },  // city hum
  };

  function districtKey(x, z) {
    if (z > 290) return 'beach';
    if (z > 110) return 'marina';
    if (z < -110) return 'uptown';
    if (x < -110) return 'westside';
    if (x > 110) return 'eastbay';
    return 'downtown';
  }

  function build() {
    if (started) return true;
    try {
      // ac() lazily creates the AudioContext AND the shared noise buffer (NB), so it must
      // be called before NB is read — at module load time NB is still undefined.
      ctx = ac();
      if (!ctx || ctx.state === 'suspended' || typeof NB === 'undefined' || !NB) return false;
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      for (const key in BEDS) {
        const cfg = BEDS[key];
        const src = ctx.createBufferSource();
        src.buffer = NB; src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = cfg.type; filter.frequency.value = cfg.freq; filter.Q.value = cfg.q;
        const gain = ctx.createGain(); gain.gain.value = 0;
        // slow amplitude drift so the bed never sounds like a static hiss
        const lfo = ctx.createOscillator(); lfo.frequency.value = cfg.lfo;
        const lfoGain = ctx.createGain(); lfoGain.gain.value = cfg.lfoAmt;
        lfo.connect(lfoGain); lfoGain.connect(gain.gain);
        src.connect(filter); filter.connect(gain); gain.connect(master);
        src.start(0, Math.random() * 0.9); lfo.start();
        beds[key] = { gain, filter, src, cfg };
      }
      started = true;
      return true;
    } catch (e) { return false; }
  }

  function setDistrict(key) {
    if (!started || key === currentKey) return;
    currentKey = key;
    const now = ctx.currentTime;
    for (const k in beds) {
      const target = (k === key) ? beds[k].cfg.vol : 0;
      beds[k].gain.gain.cancelScheduledValues(now);
      beds[k].gain.gain.setTargetAtTime(target, now, 1.4);
    }
  }

  // occasional one-shots that make a district feel inhabited
  function oneShot(key) {
    if (!started) return;
    const t = ctx.currentTime;
    try {
      if (key === 'beach' && Math.random() < 0.55) {
        // gull: two quick descending chirps
        for (let i = 0; i < 2; i++) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'sawtooth';
          o.frequency.setValueAtTime(1500 + Math.random() * 500, t + i * 0.16);
          o.frequency.exponentialRampToValueAtTime(900, t + i * 0.16 + 0.12);
          g.gain.setValueAtTime(0.0001, t + i * 0.16);
          g.gain.exponentialRampToValueAtTime(0.035, t + i * 0.16 + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.16 + 0.14);
          o.connect(g); g.connect(master); o.start(t + i * 0.16); o.stop(t + i * 0.16 + 0.16);
        }
      } else if ((key === 'marina' || key === 'eastbay') && Math.random() < 0.35) {
        // distant boat / truck horn
        const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = 'sawtooth'; o.frequency.value = 150 + Math.random() * 60;
        f.type = 'lowpass'; f.frequency.value = 700;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.05, t + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
        o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + 1.0);
      } else if (key === 'uptown' && Math.random() < 0.4) {
        // birdsong
        for (let i = 0; i < 3; i++) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'sine';
          const f0 = 2200 + Math.random() * 900;
          o.frequency.setValueAtTime(f0, t + i * 0.1);
          o.frequency.exponentialRampToValueAtTime(f0 * 1.35, t + i * 0.1 + 0.05);
          g.gain.setValueAtTime(0.0001, t + i * 0.1);
          g.gain.exponentialRampToValueAtTime(0.022, t + i * 0.1 + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.1 + 0.08);
          o.connect(g); g.connect(master); o.start(t + i * 0.1); o.stop(t + i * 0.1 + 0.1);
        }
      } else if (key === 'downtown' && Math.random() < 0.3) {
        // distant car horn
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'square'; o.frequency.value = 380 + Math.random() * 90;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.028, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
        o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.35);
      }
    } catch (e) {}
  }

  /* ---------- per-frame ---------- */
  const prev = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try {
      if (!started) {
        // Never touch the AudioContext before a real user gesture — calling ac() early makes
        // Chrome log an autoplay warning on every retry. Wait for activation, then build.
        if (navigator.userActivation && navigator.userActivation.hasBeenActive) build();
        return;
      }
      if (typeof S === 'undefined' || !S || !S.pos) return;
      setDistrict(districtKey(S.pos.x, S.pos.z));
      oneShotTimer -= dt;
      if (oneShotTimer <= 0) {
        oneShotTimer = 3.5 + Math.random() * 6.5;
        oneShot(currentKey || 'downtown');
      }
    } catch (e) { console.warn('vi audio', e); }
  };

  window.__viAudio = {
    get started() { return started; },
    get district() { return currentKey; },
    setMasterVolume(v) { if (master) master.gain.value = Math.max(0, Math.min(1.5, v)); },
    districtKey,
  };
})();
