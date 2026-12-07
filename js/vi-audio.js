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
  let reverbSend = null, convolver = null;
  const beds = {};          // district key -> { gain, filter, src }
  let currentKey = null;
  let oneShotTimer = 0;

  /* ---------- surface detection for foley ----------
   * The game fires one generic footstep for every surface. Sand, pavement, grass and
   * asphalt all sound completely different, and the player crosses between them constantly.
   */
  function surfaceAt(x, z) {
    if (z > 290) return 'sand';
    try {
      if (typeof gY === 'function' && gY(x, z) > 0.1) return 'pavement';
    } catch (e) {}
    try {
      const L = window.VI_MAPX && window.VI_MAPX.lawn;
      if (L) for (let i = 0; i < L.length; i++) {
        const r = L[i];
        if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) return 'grass';
      }
    } catch (e) {}
    return 'asphalt';
  }

  // per-surface footstep character: [noiseHz, noiseVol, thudHz, thudVol, dur]
  const STEP = {
    asphalt:  { nf: 900,  nv: 0.20, tf: 95,  tv: 0.16, d: 0.075 },
    pavement: { nf: 1500, nv: 0.24, tf: 130, tv: 0.13, d: 0.065 },
    sand:     { nf: 420,  nv: 0.16, tf: 70,  tv: 0.07, d: 0.11  },
    grass:    { nf: 620,  nv: 0.13, tf: 85,  tv: 0.06, d: 0.10  },
  };

  function footstep(surface, running) {
    if (!started) return;
    const c = STEP[surface] || STEP.asphalt;
    const t = ctx.currentTime;
    const mul = running ? 1.35 : 1.0;
    try {
      // noise transient
      const s = ctx.createBufferSource(); s.buffer = NB; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass';
      f.frequency.value = c.nf * (0.85 + Math.random() * 0.3); f.Q.value = 1.1;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(c.nv * mul, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + c.d);
      s.connect(f); f.connect(g); g.connect(master); if (reverbSend) g.connect(reverbSend);
      s.start(t, Math.random() * 0.8); s.stop(t + c.d + 0.02);
      // low thud
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(c.tf, t);
      o.frequency.exponentialRampToValueAtTime(c.tf * 0.55, t + c.d);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(c.tv * mul, t + 0.008);
      og.gain.exponentialRampToValueAtTime(0.0001, t + c.d * 1.2);
      o.connect(og); og.connect(master);
      o.start(t); o.stop(t + c.d * 1.3);
    } catch (e) {}
  }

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

      // Reverb: a procedurally generated impulse response (noise with exponential decay),
      // fed by a send bus. The wet level per district is set in setDistrict().
      const irLen = Math.floor(ctx.sampleRate * 1.9);
      const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.6);
      }
      convolver = ctx.createConvolver(); convolver.buffer = ir;
      reverbSend = ctx.createGain(); reverbSend.gain.value = 0.18;
      reverbSend.connect(convolver); convolver.connect(master);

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
        src.connect(filter); filter.connect(gain); gain.connect(master); gain.connect(reverbSend);
        src.start(0, Math.random() * 0.9); lfo.start();
        beds[key] = { gain, filter, src, cfg };
      }
      started = true;
      return true;
    } catch (e) { return false; }
  }

  // reverb wet level per district: downtown is an enclosed street canyon, the beach is open
  const WET = { beach: 0.05, marina: 0.10, uptown: 0.12, westside: 0.10, eastbay: 0.20, downtown: 0.26 };

  function setDistrict(key) {
    if (!started || key === currentKey) return;
    currentKey = key;
    const now = ctx.currentTime;
    for (const k in beds) {
      const target = (k === key) ? beds[k].cfg.vol : 0;
      beds[k].gain.gain.cancelScheduledValues(now);
      beds[k].gain.gain.setTargetAtTime(target, now, 1.4);
    }
    if (reverbSend) {
      reverbSend.gain.cancelScheduledValues(now);
      reverbSend.gain.setTargetAtTime(WET[key] != null ? WET[key] : 0.15, now, 1.2);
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
    surfaceAt,
    footstep,
  };

  /* ---------- take over the game's generic footstep ----------
   * game.html fires SFX.step(running) on every stride with no idea what the player is
   * standing on. Replace it with the surface-aware version once audio is live. */
  (function patchFootstep() {
    const tryPatch = () => {
      if (!started) { setTimeout(tryPatch, 500); return; }
      try {
        if (typeof SFX === 'object' && SFX) {
          SFX.step = function (running) {
            let s = 'asphalt';
            try { if (typeof S !== 'undefined' && S && S.pos) s = surfaceAt(S.pos.x, S.pos.z); } catch (e) {}
            footstep(s, !!running);
          };
        }
      } catch (e) {}
    };
    setTimeout(tryPatch, 800);
  })();
})();
