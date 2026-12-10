/* ============================================================================
   VI SCORE · T3-2 dynamic mission score
   ----------------------------------------------------------------------------
   An adaptive score that reacts to what the player is doing. Three layers, each
   with its own gain, crossfaded by game state:

     PAD      always on, very quiet. A slow detuned drone on the current chord.
     PULSE    fades in while driving or sprinting. Eighth-note bass + soft kick.
     TENSION  fades in with wanted heat and during missions. Minor-second cluster,
              driving toms, a rising semitone ostinato.

   The score deliberately stays OUT of the way of the radio: it ducks to silence
   while the player is in a car with the radio on, because two pieces of music at
   once is worse than either alone.

   Everything is synthesised from oscillators and the shared noise buffer, so it
   costs no assets and no network. Scheduling uses the same look-ahead pattern as
   the radio: a timer wakes every 100 ms and queues any notes due in the next
   250 ms, so timing does not depend on frame rate.
   ========================================================================== */
(function () {
  'use strict';

  if (typeof window === 'undefined') return;

  var ctx = null, bus = null, layers = null, timer = null;
  var nextT = 0, step = 0;
  var state = { pad: 0, pulse: 0, tension: 0, muted: false, level: 0 };

  /* D minor-ish, four bars, one chord per bar. Root MIDI numbers. */
  var PROG = [
    { root: 50, third: 3, fifth: 7 },   // Dm
    { root: 46, third: 4, fifth: 7 },   // Bb
    { root: 43, third: 4, fifth: 7 },   // G
    { root: 45, third: 3, fifth: 7 }    // Am
  ];
  var BPM = 84;
  var STEP = 60 / BPM / 4;              // sixteenth note

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function ensure() {
    if (ctx) return true;
    try {
      /* Do NOT create the AudioContext here. Chrome refuses to start one before a
         user gesture and logs a warning on every attempt, and this runs every
         frame — that was 11 warnings per load. Wait until another module has
         already created and resumed the shared context, then attach to it. */
      if (typeof AC === 'undefined' || !AC) return false;
      if (AC.state !== 'running') return false;
      ctx = AC;
      bus = ctx.createGain();
      bus.gain.value = 0.0;
      bus.connect(ctx.destination);     // -> master bus limiter

      function layer(v) {
        var g = ctx.createGain();
        g.gain.value = v;
        g.connect(bus);
        return g;
      }
      layers = { pad: layer(0), pulse: layer(0), tension: layer(0) };

      nextT = ctx.currentTime + 0.1;
      timer = setInterval(schedule, 100);
      return true;
    } catch (e) {
      console.warn('vi-score: init failed', e);
      return false;
    }
  }

  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  function tone(dest, type, freq, t, dur, peak, attack, cutoff) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    var n = o;
    if (cutoff) {
      var f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(cutoff, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(140, cutoff * 0.3), t + dur);
      o.connect(f); n = f;
    }
    n.connect(g); g.connect(dest);
    env(g, t, attack, peak, dur);
    o.start(t); o.stop(t + attack + dur + 0.05);
    return o;
  }

  function noiseHit(dest, t, dur, peak, hp) {
    if (typeof NB === 'undefined' || !NB) return;
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = NB;
    f.type = 'highpass'; f.frequency.value = hp;
    s.connect(f); f.connect(g); g.connect(dest);
    env(g, t, 0.002, peak, dur);
    s.start(t, Math.random() * 0.4); s.stop(t + dur + 0.05);
  }

  function playStep(t, s) {
    var bar = Math.floor(s / 16) % PROG.length;
    var b = s % 16;
    var ch = PROG[bar];
    var r = ch.root;

    /* PAD — one long chord per bar, two detuned saws per note. */
    if (b === 0) {
      [r, r + ch.third, r + ch.fifth].forEach(function (m) {
        [-7, 7].forEach(function (det) {
          var o = tone(layers.pad, 'sawtooth', mtof(m + 12), t, STEP * 15, 0.05, 0.9, 1200);
          o.detune.value = det;
        });
      });
    }

    /* PULSE — eighth-note bass, soft kick on the beat. */
    if (b % 2 === 0) {
      tone(layers.pulse, 'triangle', mtof(r - 12), t, STEP * 1.7, 0.30, 0.006, 700);
    }
    if (b === 0 || b === 8) {
      var k = tone(layers.pulse, 'sine', 130, t, 0.30, 0.55, 0.002);
      k.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    }
    if (b === 4 || b === 12) noiseHit(layers.pulse, t, 0.10, 0.10, 6000);

    /* TENSION — minor-second cluster, toms, rising semitone ostinato. */
    if (b === 0) {
      tone(layers.tension, 'sawtooth', mtof(r + 1), t, STEP * 15, 0.045, 0.7, 900);
      tone(layers.tension, 'sawtooth', mtof(r + 13), t, STEP * 15, 0.030, 0.7, 900);
    }
    if (b === 0 || b === 6 || b === 10) {
      var tom = tone(layers.tension, 'sine', 96, t, 0.22, 0.42, 0.002);
      tom.frequency.exponentialRampToValueAtTime(58, t + 0.14);
    }
    if (b % 4 === 2) noiseHit(layers.tension, t, 0.05, 0.09, 8000);
    /* ostinato climbs a semitone each bar, resetting every four */
    if (b % 2 === 1) {
      var oct = 24 + (bar % 4) * 1;
      tone(layers.tension, 'square', mtof(r + oct), t, STEP * 0.8, 0.035, 0.004, 3200);
    }
  }

  function schedule() {
    if (!ctx) return;
    var horizon = ctx.currentTime + 0.25;
    var guard = 0;
    while (nextT < horizon && guard++ < 64) {
      playStep(nextT, step);
      step++;
      nextT += STEP;
    }
  }

  /* ---- state ------------------------------------------------------------
     Read the game every frame and ease the three layer gains toward targets.
     Everything is smoothed with setTargetAtTime so a wanted level jumping from
     0 to 3 does not slam the mix. */
  var prevTick = window.__viceTick;
  window.__viceTick = function (dt, tm) {
    if (prevTick) { try { prevTick(dt, tm); } catch (e) { console.warn(e); } }
    if (!ensure()) return;

    var inCar = false, radioOn = false, heat = 0, speed = 0, mission = false;
    try {
      if (typeof S !== 'undefined' && S) {
        inCar = !!S.inCar;
        heat = S.heat || 0;
        if (S.vel && S.vel.length) speed = S.vel.length();
      }
      radioOn = inCar && (window.__viceRadioVol == null || window.__viceRadioVol > 0.02);
      mission = !!(window.__viMissions && window.__viMissions.getActive && window.__viMissions.getActive());
    } catch (e) {}

    /* The score yields to the radio: two pieces of music at once is worse than
       either alone. It also stays silent while paused or in a menu. */
    var muted = radioOn || (typeof on !== 'undefined' && !on);
    var tPad = muted ? 0 : 0.55;
    var tPulse = muted ? 0 : Math.min(1, speed / 18) * 0.85;
    var tTension = muted ? 0 : Math.min(1, (heat / 3) * 0.7 + (mission ? 0.45 : 0));

    var now = ctx.currentTime;
    var tBus = muted ? 0 : 0.5;
    if (Math.abs(tPad - state.pad) > 0.004) { layers.pad.gain.setTargetAtTime(tPad, now, 1.2); state.pad = tPad; }
    if (Math.abs(tPulse - state.pulse) > 0.008) { layers.pulse.gain.setTargetAtTime(tPulse, now, 0.6); state.pulse = tPulse; }
    if (Math.abs(tTension - state.tension) > 0.005) { layers.tension.gain.setTargetAtTime(tTension, now, 0.8); state.tension = tTension; }
    if (muted !== state.muted) { bus.gain.setTargetAtTime(tBus, now, 0.5); state.muted = muted; }
  };

  window.__viScore = {
    getState: function () { return state; },
    setLevel: function (v) { if (bus) bus.gain.setTargetAtTime(Math.max(0, Math.min(1, v)), ctx.currentTime, 0.2); },
    stop: function () { if (timer) { clearInterval(timer); timer = null; } if (bus) bus.gain.value = 0; }
  };
})();
