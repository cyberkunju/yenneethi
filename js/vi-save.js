/* VI SAVE — Full Client-Side Browser Save / Load / Auto-Save / New Game System
 * Stores 1 Auto-Save + 3 Manual Save Slots in localStorage['yn2k2vi_saves_v1'].
 * Zero server required. Exposes window.__viSave.
 */
(() => {
  'use strict';
  if (typeof S === 'undefined') return;
  const KEY = 'yn2k2vi_saves_v1';
  const SLOTS = ['auto', 'slot1', 'slot2', 'slot3'];

  // Subtle GTA-style bottom-right save toast spinner
  const css = document.createElement('style');
  css.textContent = `
  #vi-savetoast{position:fixed;right:26px;bottom:68px;z-index:56;display:flex;align-items:center;gap:9px;
    padding:7px 14px;border-radius:999px;background:rgba(12,14,24,.84);border:1px solid rgba(255,255,255,.16);
    color:rgba(255,255,255,.9);font:700 11px/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:2px;text-transform:uppercase;
    pointer-events:none;opacity:0;transform:translateY(8px);transition:opacity .25s ease,transform .25s ease;backdrop-filter:blur(8px)}
  #vi-savetoast.show{opacity:1;transform:none}
  #vi-savetoast .sp{width:13px;height:13px;border-radius:50%;border:2px solid rgba(255,255,255,.22);border-top-color:#ff9a4a;animation:viSvSpin .75s linear infinite}
  #vi-savetoast.ok .sp{border-color:#4ade80;animation:none}
  @keyframes viSvSpin{to{transform:rotate(360deg)}}`;
  document.head.appendChild(css);
  const toast = document.createElement('div');
  toast.id = 'vi-savetoast';
  toast.innerHTML = `<span class="sp"></span><span class="tx">SAVING…</span>`;
  document.body.appendChild(toast);
  let toastTimer = null;

  function showToast(msg, ok) {
    toast.querySelector('.tx').textContent = msg;
    toast.classList.toggle('ok', !!ok);
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2100);
  }

  function readStore() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeStore(db) {
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e) { return false; }
  }

  function getCash() {
    if (window.__viceGame && typeof __viceGame.getCash === 'function') return __viceGame.getCash();
    const el = document.getElementById('vx-cash');
    if (!el) return 0;
    const n = parseInt(el.textContent.replace(/[^0-9-]/g, ''), 10);
    return isNaN(n) ? 0 : n;
  }

  function snapshot() {
    const px = S.inCar ? S.inCar.g.position.x : S.pos.x;
    const pz = S.inCar ? S.inCar.g.position.z : S.pos.z;
    const py = S.inCar ? 0 : S.y;
    const dist = typeof getDistrictName === 'function'
      ? (getDistrictName(px, pz).split('//')[0] || 'NEON COAST').trim()
      : 'NEON COAST';
    const charKey = (window.__viChar && __viChar.state && __viChar.state.active) || 'lucy';
    return {
      v: 1,
      ts: Date.now(),
      district: dist,
      char: charKey,
      pos: [+px.toFixed(2), +py.toFixed(2), +pz.toFixed(2)],
      yaw: +(S.yaw || 0).toFixed(3),
      face: +(S.face || 0).toFixed(3),
      hp: Math.max(25, Math.round(S.hp || 100)),
      armor: Math.round(S.armor || 0),
      cash: getCash(),
      score: S.score || 0,
      kills: S.kills || 0,
      headshots: S.headshots || 0,
      activeWpn: window.__viWeapons ? __viWeapons.getActive().id : 'smg',
      weapons: window.__viWeapons ? __viWeapons.getSlotState() : null,
      heroCar: (typeof heroCar !== 'undefined' && heroCar)
        ? [+heroCar.g.position.x.toFixed(2), +heroCar.g.position.z.toFixed(2), +heroCar.g.rotation.y.toFixed(3)]
        : null,
      found: window.__viHud && __viHud.getProgress ? __viHud.getProgress().found : [],
      // mission framework progress (current mission + step + completed list)
      mission: window.__viMissions && __viMissions.snapshot ? __viMissions.snapshot() : null
    };
  }

  function save(slotId, silent) {
    slotId = SLOTS.includes(slotId) ? slotId : 'slot1';
    const db = readStore();
    const data = snapshot();
    db[slotId] = data;
    const ok = writeStore(db);
    if (!silent) showToast(ok ? (slotId === 'auto' ? 'AUTO-SAVED' : `SAVED · ${slotId.toUpperCase()}`) : 'SAVE FAILED', ok);
    window.dispatchEvent(new CustomEvent('vi-save-changed'));
    return ok ? data : null;
  }

  function applySnapshot(data) {
    if (!data) return false;
    // Exit any vehicle cleanly first
    if (S.inCar) { S.inCar = null; S.carState = 'foot'; scene.add(pl); }
    if (window.__viPolice && __viPolice.clear) __viPolice.clear();

    // Restore character
    if (data.char && window.__viChar && __viChar.setActive) __viChar.setActive(data.char, true);

    // Restore player transform & stats
    const [rx, ry, rz] = data.pos || [0, 0, 34];
    const gy = typeof gY === 'function' ? gY(rx, rz) : 0;
    S.pos.set(rx, Math.max(gy, ry), rz);
    S.y = Math.max(gy, ry); S.vy = 0; S.vel.set(0, 0, 0); S.ground = true;
    S.yaw = data.yaw || 0; S.face = data.face || Math.PI;
    pl.position.set(rx, S.y, rz); pl.rotation.set(0, S.face, 0);
    S.hp = data.hp || 100; S.armor = data.armor != null ? data.armor : 100;
    S.score = data.score || 0; S.kills = data.kills || 0; S.headshots = data.headshots || 0;
    S.heat = 0;
    gun.visible = true;

    if (typeof UI !== 'undefined') {
      if (UI.kills) UI.kills.textContent = S.kills;
      if (UI.hs) UI.hs.textContent = S.headshots;
      if (UI.score) UI.score.textContent = S.score.toLocaleString();
    }
    if (typeof updateStars === 'function') updateStars();

    // Restore mission framework progress (current mission, step, completed list)
    if (window.__viMissions && __viMissions.restore && data.mission) {
      try { __viMissions.restore(data.mission); } catch (e) { console.warn('mission restore', e); }
    }

    // Restore cash cleanly (direct state set, never lagging behind animated odometer)
    if (window.__viceGame && typeof __viceGame.setCash === 'function') {
      __viceGame.setCash(data.cash || 0);
    } else if (window.__viceGame && __viceGame.pay) {
      const diff = (data.cash || 0) - getCash();
      if (diff !== 0) __viceGame.pay(diff);
    }

    // Restore all 8 weapons' exact ammo & active slot
    if (window.__viWeapons && __viWeapons.restoreSlotState) {
      __viWeapons.restoreSlotState(data.weapons, data.activeWpn);
    }

    // Restore hero Ferrari position
    if (data.heroCar && typeof heroCar !== 'undefined' && heroCar) {
      heroCar.g.position.set(data.heroCar[0], 0, data.heroCar[1]);
      heroCar.g.rotation.y = data.heroCar[2];
      heroCar.vx = heroCar.vz = heroCar.spd = 0;
    }

    // Restore discovered districts
    if (data.found && window.__viHud && __viHud.setProgress) {
      __viHud.setProgress({ found: data.found });
    }
    if (window.__viChar && __viChar.resetAfterRespawn) __viChar.resetAfterRespawn();
    showToast('PROGRESS LOADED', true);
    return true;
  }

  function load(slotId) {
    const db = readStore();
    const data = db[slotId];
    if (!data) return false;
    return applySnapshot(data);
  }

  function getLatestSlot() {
    const db = readStore();
    let bestKey = null, bestTs = 0;
    for (const k of SLOTS) {
      if (db[k] && db[k].ts > bestTs) { bestTs = db[k].ts; bestKey = k; }
    }
    return bestKey;
  }

  function newGame() {
    if (S.inCar) { S.inCar = null; S.carState = 'foot'; scene.add(pl); }
    if (window.__viPolice && __viPolice.clear) __viPolice.clear();
    S.pos.set(0, 0, 34); S.y = 0; S.vy = 0; S.vel.set(0, 0, 0); S.ground = true;
    S.yaw = 0; S.pitch = 0.08; S.face = Math.PI;
    pl.position.set(0, 0, 34); pl.rotation.set(0, Math.PI, 0);
    S.hp = 100; S.armor = 100; S.stam = 100; S.heat = 0;
    S.kills = 0; S.headshots = 0; S.score = 0; S.streak = 0;
    gun.visible = true;
    if (typeof UI !== 'undefined') {
      if (UI.kills) UI.kills.textContent = '0';
      if (UI.hs) UI.hs.textContent = '0';
      if (UI.score) UI.score.textContent = '0';
    }
    if (typeof updateStars === 'function') updateStars();
    if (window.__viceGame && typeof __viceGame.setCash === 'function') {
      __viceGame.setCash(0);
    } else if (window.__viceGame && __viceGame.pay) {
      const cur = getCash();
      if (cur !== 0) __viceGame.pay(-cur);
    }
    if (window.__viWeapons && __viWeapons.resetAllWeapons) __viWeapons.resetAllWeapons();
    if (typeof heroCar !== 'undefined' && heroCar) {
      heroCar.g.position.set(6, 0, 27); heroCar.g.rotation.y = -Math.PI / 2;
      heroCar.vx = heroCar.vz = heroCar.spd = 0;
    }
    if (window.__viHud && __viHud.setProgress) __viHud.setProgress({ found: [] });
    if (window.__viChar && __viChar.resetAfterRespawn) __viChar.resetAfterRespawn();
    showToast('NEW GAME STARTED', true);
    return true;
  }

  function deleteSlot(slotId) {
    const db = readStore();
    delete db[slotId];
    writeStore(db);
    window.dispatchEvent(new CustomEvent('vi-save-changed'));
  }

  function list() {
    const db = readStore();
    return SLOTS.map(id => ({ id, data: db[id] || null }));
  }

  function formatMeta(d) {
    if (!d) return 'Empty slot';
    const dt = new Date(d.ts);
    const time = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const who = (d.char || 'lucy').toUpperCase();
    return `${who} · ${d.district} · $${(d.cash || 0).toLocaleString()} · ${time}`;
  }

  // Auto-save every 45 s during active live gameplay (never while dead or on title screen)
  let autoT = 45;
  const prev = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    const hs = window.__viHud ? __viHud.state : { started: false, menuOpen: true };
    if (hs.started && !hs.menuOpen && S.hp > 20 && !window.__viFateActive) {
      autoT -= (window.__viRawDt || dt);
      if (autoT <= 0) {
        autoT = 45;
        save('auto', false);
      }
    }
  };

  window.__viSave = { save, load, newGame, deleteSlot, list, hasSave: () => !!getLatestSlot(), getLatestSlot, formatMeta };
  setTimeout(() => window.dispatchEvent(new CustomEvent('vi-save-changed')), 0);
})();
