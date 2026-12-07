/* ============================================================================
 * vi-input.js — gamepad support and accessibility toggles (T4-1).
 *
 * The game only ever read keyboard, mouse and touch. This module polls the Gamepad API
 * each frame and drives the SAME input surfaces the rest of the game already uses, so no
 * gameplay code had to change:
 *   - left stick  -> touchInput.joyX/joyY/joyMag (the analog path the touch HUD uses)
 *   - right stick -> synthetic mousemove events with movementX/movementY (the look path)
 *   - buttons     -> the same `keys` map the keyboard writes
 *   - triggers    -> S.fire / handbrake
 *
 * Also exposes accessibility toggles: colour-blind HUD palettes and a camera-shake /
 * motion reduction switch.
 *
 * Exposes window.__viInput. Disable with ?vi-off=input.
 * ========================================================================== */
(function () {
  'use strict';
  if (/[?&]vi-off=[^&]*\binput\b/.test(location.search)) return;

  const DEAD = 0.18;
  let padIndex = -1;
  let lastButtons = [];
  let lookX = 0, lookY = 0;
  let enabled = true;

  // Xbox-style standard mapping -> the game's key codes
  const BTN = {
    0: 'Space',       // A  jump
    1: 'KeyF',        // B  enter / exit vehicle
    2: 'KeyR',        // X  reload
    3: 'KeyQ',        // Y  weapon wheel
    4: 'KeyC',        // LB camera
    5: 'KeyJ',        // RB switch character
    6: 'KeyE',        // LT steal / interact
    8: 'KeyM',        // Back map
    9: 'Escape',      // Start pause
    10: 'ShiftLeft',  // LS click sprint
    11: 'KeyB',       // RS click dance / emote
    12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight',
  };

  function dz(v) { return Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD); }

  function poll() {
    if (!enabled || !navigator.getGamepads) return;
    let pad = null;
    try {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) if (pads[i] && pads[i].connected) { pad = pads[i]; break; }
    } catch (e) { return; }
    if (!pad) { padIndex = -1; return; }
    if (padIndex !== pad.index) { padIndex = pad.index; lastButtons = []; }

    // ---- left stick -> analog movement (same surface the touch joystick writes) ----
    try {
      if (typeof touchInput === 'object' && touchInput) {
        const lx = dz(pad.axes[0] || 0), ly = dz(pad.axes[1] || 0);
        const mag = Math.min(1, Math.hypot(lx, ly));
        if (mag > 0) {
          touchInput.joyX = lx; touchInput.joyY = ly; touchInput.joyMag = mag; touchInput.active = true;
        } else if (touchInput.active) {
          touchInput.joyX = touchInput.joyY = touchInput.joyMag = 0; touchInput.active = false;
        }
      }
    } catch (e) {}

    // ---- right stick -> synthetic mouse look ----
    try {
      const rx = dz(pad.axes[2] || 0), ry = dz(pad.axes[3] || 0);
      lookX = rx; lookY = ry;
      if (rx || ry) {
        const ev = new MouseEvent('mousemove', {
          bubbles: true, cancelable: true,
          movementX: rx * 26, movementY: ry * 26,
        });
        window.dispatchEvent(ev);
      }
    } catch (e) {}

    // ---- buttons -> keys map (edge-triggered so held buttons do not spam) ----
    try {
      if (typeof keys === 'object' && keys) {
        for (const idx in BTN) {
          const b = pad.buttons[idx];
          const down = !!(b && (b.pressed || b.value > 0.5));
          if (down !== !!lastButtons[idx]) {
            keys[BTN[idx]] = down;
            lastButtons[idx] = down;
          }
        }
      }
    } catch (e) {}

    // ---- triggers ----
    try {
      if (typeof S === 'object' && S) {
        const rt = pad.buttons[7] ? pad.buttons[7].value : 0;
        if (rt > 0.4 && !S.inCar) S.fire = true;
        else if (rt <= 0.4 && S.fire && !S.inCar) S.fire = false;
      }
    } catch (e) {}
  }

  /* ---------- accessibility ---------- */
  const CB_MODES = {
    off: '',
    deuteranopia: 'hue-rotate(-18deg) saturate(1.15)',
    protanopia: 'hue-rotate(22deg) saturate(1.1)',
    tritanopia: 'hue-rotate(160deg) saturate(1.05)',
  };
  let cbMode = 'off';
  let reduceMotion = false;

  function setColourBlind(mode) {
    cbMode = CB_MODES[mode] ? mode : 'off';
    const hud = document.getElementById('vi-hud');
    if (hud) hud.style.filter = CB_MODES[cbMode] || '';
    try { localStorage.setItem('vi-cb', cbMode); } catch (e) {}
    return cbMode;
  }
  function setReduceMotion(on) {
    reduceMotion = !!on;
    try { localStorage.setItem('vi-reduce-motion', reduceMotion ? '1' : '0'); } catch (e) {}
    // the game reads this to damp camera shake and speed FOV kick
    window.__viReduceMotion = reduceMotion;
    return reduceMotion;
  }
  try {
    const cb = localStorage.getItem('vi-cb'); if (cb) setColourBlind(cb);
    if (localStorage.getItem('vi-reduce-motion') === '1') setReduceMotion(true);
  } catch (e) {}

  /* ---------- per-frame ---------- */
  const prev = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try { poll(); } catch (e) { console.warn('vi input', e); }
  };

  window.__viInput = {
    get connected() { return padIndex >= 0; },
    get look() { return { x: lookX, y: lookY }; },
    setEnabled(v) { enabled = !!v; },
    setColourBlind,
    setReduceMotion,
    get colourBlind() { return cbMode; },
    get reduceMotion() { return reduceMotion; },
  };
})();
