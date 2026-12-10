/* VI WEAPONS — 8-Slot GTA VI Arsenal, Real 3D Weapon GLBs, Radial Wheel & Homing RPG (Phase 5 §2.2)
 *
 * 8 Weapons (slots 1–8, hold Tab or Q for 8-segment SVG Radial Weapon Wheel at 0.25x slow-mo):
 *   1. Pistol        — hitscan, 34 dmg, 12 rounds
 *   2. SMG (VX-9)    — rapid full-auto, 38 dmg, 30 rounds
 *   3. Shotgun       — 9 pellets, 5° cone, falloff after 12 m, 8 rounds
 *   4. Assault Rifle — 3-round tactical burst, 44 dmg, 30 rounds
 *   5. Sniper        — 4x/6x scope optic, 1-shot headshot (95 body / 330 head), 5 rounds
 *   6. Minigun       — 1.0 s rotary spin-up + spinning 6-barrel cluster, 0.04 s rate, slows walk
 *   7. Grenade       — thrown parabolic arc (g=18), ground/wall bounces, 2.5 s fuse, 9 m blast
 *   8. Homing RPG-X  — 60 m/s guided missile, 6° cone 1.0 s lock-on to cars or police helicopter, 9 m blast
 *
 * Exposes window.__viWeapons. Opt-out via ?vi-off=weapons.
 */
(() => {
  'use strict';
  if (typeof THREE === 'undefined' || typeof scene === 'undefined' || typeof gun === 'undefined' || /[?&]vi-off=[^&]*weapons/.test(location.search)) return;

  const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const D = () => window.__viDrive;
  const P = () => window.__viPolice;
  const hudState = () => (window.__viHud ? __viHud.state : { started: true, menuOpen: false, mapOpen: false });

  /* ---------- 1. Crisp SVG Silhouettes for HUD & Radial Wheel ---------- */
  const ICONS = {
    pistol: `<svg viewBox="0 0 120 48"><path d="M26 15 H86 V23 H74 L70 28 H56 L49 42 H37 L42 26 H28 Z" fill="currentColor"/><rect x="86" y="16.5" width="7" height="4" fill="currentColor"/></svg>`,
    smg: `<svg viewBox="0 0 120 48"><path d="M10 18 H68 L74 14 H94 V21 H114 V25 H94 V29 H76 L72 34 H58 L54 44 H45 L49 32 H34 L28 43 H18 L24 30 H10 Z" fill="currentColor"/><rect x="44" y="9" width="22" height="6" rx="1.5" fill="currentColor"/></svg>`,
    shotgun: `<svg viewBox="0 0 120 48"><path d="M6 26 L22 18 H114 V23 H88 V28 H56 L50 26 H34 L18 38 H8 Z" fill="currentColor"/><rect x="64" y="23" width="22" height="6" rx="2" fill="currentColor"/></svg>`,
    rifle: `<svg viewBox="0 0 120 48"><path d="M6 19 H28 L34 15 H78 L84 18 H114 V22 H84 L78 27 H68 L72 42 H60 L56 28 H46 L40 40 H31 L36 28 H22 L12 34 H6 Z" fill="currentColor"/><rect x="45" y="10" width="20" height="4.5" rx="1" fill="currentColor"/></svg>`,
    sniper: `<svg viewBox="0 0 120 48"><path d="M4 21 H26 L32 18 H72 V20 H116 V23 H72 L66 28 H56 L58 37 H48 L46 28 H36 L30 39 H22 L26 28 H14 L8 35 H4 Z" fill="currentColor"/><path d="M38 11 H70 V16 H38 Z M68 10 H77 V17 H68 Z" fill="currentColor"/></svg>`,
    minigun: `<svg viewBox="0 0 120 48"><rect x="14" y="14" width="38" height="18" rx="3" fill="currentColor"/><rect x="20" y="32" width="26" height="11" rx="4" fill="currentColor"/><path d="M18 14 V8 H38 V14" fill="none" stroke="currentColor" stroke-width="3"/><rect x="52" y="16" width="62" height="3" fill="currentColor"/><rect x="52" y="21.5" width="62" height="3" fill="currentColor"/><rect x="52" y="27" width="62" height="3" fill="currentColor"/><rect x="70" y="14.5" width="5" height="17" fill="currentColor"/><rect x="96" y="14.5" width="5" height="17" fill="currentColor"/></svg>`,
    grenade: `<svg viewBox="0 0 120 48"><ellipse cx="60" cy="29" rx="13" ry="15" fill="currentColor"/><rect x="54" y="8" width="12" height="7" rx="1.5" fill="currentColor"/><path d="M66 10 H76 L79 25" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/><circle cx="49" cy="11" r="4" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>`,
    rpg: `<svg viewBox="0 0 120 48"><rect x="14" y="16" width="76" height="13" rx="2" fill="currentColor"/><path d="M90 14 L112 22.5 L90 31 Z" fill="currentColor"/><rect x="34" y="29" width="9" height="14" rx="1.5" fill="currentColor"/><rect x="64" y="29" width="8" height="10" rx="1.5" fill="currentColor"/><rect x="8" y="14" width="6" height="17" rx="1" fill="currentColor"/></svg>`
  };

  /* ---------- 2. 8 Weapon Definitions ---------- */
  const DEFS = [
    {
      id: 'pistol', slot: 1, name: '9mm Tactical Pistol', short: 'PISTOL', cat: 'SIDEARM',
      model: 'assets/models/weapons/pistol.glb', kind: 'hitscan', auto: false,
      dmg: 34, headMult: 3.0, mag: 12, res: 96, low: 3, cd: 0.22, reload: 1.15,
      spread: 0.0042, recoil: 0.18, pitchKick: 0.014, speedScale: 1.0, hasScope: false,
      gripR: [0, -0.045, -0.055], gripL: [0.015, -0.05, -0.015], muz: [0, 0.042, 0.135],
      scale: 1.12, posOff: [0, 0.01, 0.04]
    },
    {
      id: 'smg', slot: 2, name: 'VX-9 Tactical SMG', short: 'SMG', cat: 'SUBMACHINE GUN',
      model: 'assets/models/weapons/smg.glb', kind: 'hitscan', auto: true,
      dmg: 38, headMult: 3.15, mag: 30, res: 210, low: 7, cd: 0.092, reload: 1.5,
      spread: 0.0075, recoil: 0.24, pitchKick: 0.0105, speedScale: 1.0, hasScope: false, scopeZoom: 4.0,
      gripR: [0, -0.042, -0.055], gripL: [0, -0.028, 0.14], muz: [0, 0.036, 0.30],
      scale: 1.04, posOff: [0, 0.01, 0.04]
    },
    {
      id: 'shotgun', slot: 3, name: 'M870 Pump Shotgun', short: 'SHOTGUN', cat: '12-GAUGE PUMP',
      model: 'assets/models/weapons/shotgun.glb', kind: 'shotgun', auto: false,
      pellets: 9, coneDeg: 5.0, falloffStart: 12, falloffEnd: 40,
      dmg: 24, headMult: 1.85, mag: 8, res: 48, low: 2, cd: 0.72, reload: 1.9,
      spread: 0.004, recoil: 0.56, pitchKick: 0.038, speedScale: 0.96, hasScope: false,
      gripR: [0, -0.038, -0.20], gripL: [0, -0.015, 0.17], muz: [0, 0.036, 0.46],
      scale: 1.0, posOff: [0, 0.015, 0.06]
    },
    {
      id: 'rifle', slot: 4, name: 'MK-18 Assault Rifle', short: 'ASSAULT RIFLE', cat: '3-ROUND BURST',
      model: 'assets/models/weapons/rifle.glb', kind: 'burst', auto: true,
      burstCount: 3, burstRate: 0.068,
      dmg: 44, headMult: 2.8, mag: 30, res: 180, low: 6, cd: 0.26, reload: 1.65,
      spread: 0.004, recoil: 0.20, pitchKick: 0.010, speedScale: 0.95, hasScope: false,
      gripR: [0, -0.048, -0.10], gripL: [0, -0.012, 0.19], muz: [0, 0.028, 0.46],
      scale: 1.0, posOff: [0, 0.015, 0.06]
    },
    {
      id: 'sniper', slot: 5, name: 'M24 Marksman Sniper', short: 'SNIPER', cat: '6× OPTIC · 1-SHOT HEAD',
      model: 'assets/models/weapons/sniper.glb', kind: 'hitscan', auto: false,
      dmg: 95, headMult: 3.5, mag: 5, res: 35, low: 1, cd: 1.15, reload: 2.2,
      spread: 0.0004, recoil: 0.65, pitchKick: 0.044, speedScale: 0.90, hasScope: true, scopeZoom: 6.0,
      gripR: [0, -0.055, -0.15], gripL: [0, -0.012, 0.18], muz: [0, 0.022, 0.60],
      scale: 1.0, posOff: [0, 0.015, 0.05]
    },
    {
      id: 'minigun', slot: 6, name: 'M134 Rotary Minigun', short: 'MINIGUN', cat: '1500 RPM · SPIN-UP',
      model: 'assets/models/weapons/minigun.glb', kind: 'minigun', auto: true,
      spinUpSec: 1.0,
      dmg: 28, headMult: 2.2, mag: 200, res: 600, low: 40, cd: 0.04, reload: 2.8,
      spread: 0.016, recoil: 0.12, pitchKick: 0.0042, speedScale: 0.58, hasScope: false,
      gripR: [0, -0.01, -0.30], gripL: [0, 0.16, -0.06], muz: [0, 0.02, 0.60],
      scale: 0.96, posOff: [0, -0.10, 0.06]
    },
    {
      id: 'grenade', slot: 7, name: 'M67 Frag Grenade', short: 'GRENADE', cat: '2.5s FUSE · 9m BLAST',
      model: 'assets/models/weapons/grenade.glb', kind: 'grenade', auto: false,
      fuseSec: 2.5, throwSpeed: 19, gravity: 18, blastR: 9.0,
      dmg: 180, headMult: 1.0, mag: 1, res: 8, low: 0, cd: 0.75, reload: 0.45,
      spread: 0, recoil: 0.15, pitchKick: 0.012, speedScale: 1.0, hasScope: false,
      gripR: [0, -0.01, 0.0], gripL: [0.06, -0.12, -0.08], muz: [0, 0.04, 0.10],
      scale: 1.15, posOff: [0.02, -0.02, -0.02]
    },
    {
      id: 'rpg', slot: 8, name: 'RPG-X Homing Launcher', short: 'HOMING RPG', cat: '6° LOCK-ON · 9m BLAST',
      model: 'assets/models/weapons/rpg.glb', kind: 'rpg', auto: false,
      missileSpeed: 60, lockConeDeg: 6.0, lockSec: 1.0, blastR: 9.0,
      dmg: 460, headMult: 1.0, mag: 1, res: 10, low: 0, cd: 1.4, reload: 2.4,
      spread: 0, recoil: 0.85, pitchKick: 0.055, speedScale: 0.84, hasScope: false,
      gripR: [0, -0.13, 0.02], gripL: [0, -0.09, 0.28], muz: [0, 0.05, 0.58],
      scale: 0.95, posOff: [0.06, 0.09, 0.0]
    }
  ];

  // Per-weapon live ammo state
  const SLOT_STATE = DEFS.map(d => ({ ammo: d.mag, res: d.res }));
  let activeIdx = 1; // start on VX-9 SMG (matches default start)
  let burstLeft = 0, burstTimer = 0;
  let semiLocked = false;
  let spinT = 0, barrelAng = 0;

  /* ---------- 3. Hide legacy procedural gun meshes & load 3D Weapon GLBs ---------- */
  const KEEP_NODES = new Set([gripR, gripL, laserOrigin, muz, gunMag]);
  for (const ch of gun.children) {
    if (ch === gunMag) ch.visible = false;
    else if (!KEEP_NODES.has(ch)) ch.visible = false;
  }
  const wpnRoot = new THREE.Group();
  wpnRoot.name = 'viWeaponModels';
  gun.add(wpnRoot);

  const MODELS = {};
  let loadedModelCount = 0;
  let minigunBarrel = null;
  let rocketTpl = null;
  let grenadeTpl = null;

  function loadAllModels() {
    if (typeof THREE.GLTFLoader === 'undefined') return;
    const ld = new THREE.GLTFLoader();
    if (THREE.DRACOLoader) {
      const dl = window.__viDracoShared();
      dl
      ld.setDRACOLoader(dl);
    }
    const env = typeof CAR_ENV !== 'undefined' ? CAR_ENV : null;
    for (const def of DEFS) {
      ld.load(def.model, gl => {
        const m = gl.scene;
        m.traverse(o => {
          if (o.isMesh) {
            o.castShadow = true;
            if (o.material) {
              if (env && !o.material.envMap) o.material.envMap = env;
              o.material.envMapIntensity = 1.05;
            }
          }
        });
        m.scale.setScalar(def.scale || 1);
        if (def.posOff) m.position.set(def.posOff[0], def.posOff[1], def.posOff[2]);
        m.visible = (DEFS[activeIdx].id === def.id);
        wpnRoot.add(m);
        MODELS[def.id] = m;
        loadedModelCount++;
        if (def.id === 'minigun') minigunBarrel = m.getObjectByName('Barrel') || null;
        if (def.id === 'grenade') grenadeTpl = m.clone(true);
      }, undefined, () => { loadedModelCount++; });
    }
    ld.load('assets/models/weapons/rocket.glb', gl => {
      const m = gl.scene;
      m.traverse(o => { if (o.isMesh && o.material && env && !o.material.envMap) o.material.envMap = env; });
      rocketTpl = m;
    }, undefined, () => {});
  }
  loadAllModels();

  /* ---------- 4. Per-Weapon Synthesized Audio ---------- */
  let mgOsc = null, mgGain = null;
  function updateMinigunWhine(frac) {
    if (typeof ac !== 'function' || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
    try {
      const a = ac();
      if (!mgOsc && frac > 0.02) {
        mgOsc = a.createOscillator(); mgGain = a.createGain();
        const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 480; f.Q.value = 2.5;
        mgOsc.type = 'sawtooth'; mgOsc.frequency.value = 95; mgGain.gain.value = 0;
        mgOsc.connect(f); f.connect(mgGain); mgGain.connect(a.destination); mgOsc.start();
      }
      if (mgOsc && mgGain) {
        const now = a.currentTime;
        mgOsc.frequency.setTargetAtTime(95 + frac * 310, now, 0.04);
        mgGain.gain.setTargetAtTime(frac > 0.02 ? frac * 0.045 : 0, now, 0.04);
      }
    } catch (e) {}
  }

  function playWeaponSFX(id) {
    try {
      if (id === 'pistol') { noise(0.11, 2400, 0.34); tone(210, 0.08, 0.16, 'triangle', 72); }
      else if (id === 'smg') { SFX.shot(); }
      else if (id === 'shotgun') {
        noise(0.28, 720, 0.58); noise(0.16, 2200, 0.34); tone(120, 0.22, 0.34, 'sawtooth', 36);
        setTimeout(() => { try { tone(520, 0.05, 0.08, 'square', 380); setTimeout(() => tone(640, 0.05, 0.08, 'square', 490), 90); } catch (e) {} }, 260);
      }
      else if (id === 'rifle') { noise(0.14, 1850, 0.42); tone(175, 0.10, 0.22, 'sawtooth', 62); }
      else if (id === 'sniper') { noise(0.36, 1250, 0.65); tone(135, 0.32, 0.38, 'sawtooth', 34); }
      else if (id === 'minigun') { noise(0.065, 1150, 0.34); tone(145, 0.05, 0.18, 'sawtooth', 55); }
      else if (id === 'grenade') { tone(360, 0.09, 0.08, 'sine', 180); }
      else if (id === 'rpg') { noise(0.45, 580, 0.55); tone(190, 0.38, 0.28, 'sawtooth', 58); }
    } catch (e) {}
  }

  /* ---------- 5. Equip Weapon & Sync IK / Scope / HUD ---------- */
  function equip(idxOrId, silent) {
    let idx = typeof idxOrId === 'number' ? idxOrId : DEFS.findIndex(d => d.id === idxOrId);
    if (idx < 0 || idx >= DEFS.length) return;
    // Save outgoing ammo
    SLOT_STATE[activeIdx].ammo = S.ammo;
    SLOT_STATE[activeIdx].res = S.res;

    activeIdx = idx;
    const def = DEFS[activeIdx];
    S.ammo = SLOT_STATE[activeIdx].ammo;
    S.res = SLOT_STATE[activeIdx].res;
    S.rel = 0; S.cd = 0.08;
    burstLeft = 0; spinT = 0; updateMinigunWhine(0);
    if (UI.relRing) UI.relRing.classList.remove('show');

    // Swap visible 3D GLB inside `gun`
    for (const d of DEFS) {
      if (MODELS[d.id]) MODELS[d.id].visible = (d.id === def.id);
    }
    // Reposition anatomical IK sockets for vi-character.js
    gripR.position.set(def.gripR[0], def.gripR[1], def.gripR[2]);
    gripL.position.set(def.gripL[0], def.gripL[1], def.gripL[2]);
    muz.position.set(def.muz[0], def.muz[1], def.muz[2]);
    laserOrigin.position.set(def.muz[0] + 0.025, def.muz[1], def.muz[2] * 0.6);

    // Scope & walk speed scale
    S.hasScope = !!def.hasScope;
    if (def.scopeZoom) S.scopeZoom = def.scopeZoom;
    const zLbl = document.getElementById('scope-zoom-lbl');
    if (zLbl) zLbl.textContent = def.id === 'sniper' ? `${S.scopeZoom.toFixed(1)}x MARKSMAN` : `${S.scopeZoom.toFixed(1)}x ACOG`;
    window.__viSpeedScale = def.speedScale || 1.0;

    // Update HUD + legacy weapon card
    if (window.__viHud && __viHud.setWeapon) __viHud.setWeapon(ICONS[def.id], def.name, def.low);
    if (typeof updAmmoUI === 'function') updAmmoUI();
    const wName = document.querySelector('#wpn-card .wpn-name');
    if (wName) wName.textContent = def.name.toUpperCase();
    if (!silent) {
      try { tone(620, 0.045, 0.05, 'triangle', 480); } catch (e) {}
      if (typeof showMsg === 'function') showMsg(`EQUIPPED: ${def.name.toUpperCase()}`, 1.3);
    }
  }

  /* ---------- 6. Unified Hitscan Bullet + Shotgun + Helicopter/Vehicle Damage ---------- */
  const _camPos = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _muzPos = new THREE.Vector3();

  function recordKill(q, isHead, cause) {
    q.dead = 0.001;
    q.fallRoll = rnd(-0.45, 0.45);
    S.kills++;
    if (isHead) S.headshots++;
    S.streak++;
    S.streakT = 7.5;
    if (!q.cop && window.__viOnCivKill) window.__viOnCivKill(q, cause || 'shot');
    else if (!q.cop) { S.heat = Math.min(6, Math.max(S.heat, Math.ceil(S.kills / 2))); S.heatDecay = 22.0; }

    const pts = (isHead ? 250 : 100) * Math.min(5, S.streak);
    S.score += pts;
    if (UI.kills) UI.kills.textContent = S.kills;
    if (UI.hs) UI.hs.textContent = S.headshots;
    if (UI.score) UI.score.textContent = S.score.toLocaleString();
    if (typeof updateStars === 'function') updateStars();

    if (isHead) {
      SFX.headshot(); triggerHitmarker('hs'); addPopup(`HEADSHOT +${pts}`, true); pushFeed('🎯 HEADSHOT TAKEDOWN', pts, true);
    } else {
      SFX.takedown(); triggerHitmarker('kill'); addPopup(`TAKEDOWN +${pts}`, false); pushFeed('⚡ NEON COAST TAKEDOWN', pts, false);
    }
  }

  function fireSingleRay(def, spreadRad, pelletMode) {
    cam.updateMatrixWorld();
    cam.getWorldPosition(_camPos);
    let sx, sy;
    if (pelletMode) {
      // Uniform cone spread (5° cone for shotgun)
      const r = Math.sqrt(Math.random()) * spreadRad;
      const a = Math.random() * Math.PI * 2;
      sx = Math.cos(a) * r; sy = Math.sin(a) * r;
    } else {
      sx = rnd(-spreadRad, spreadRad); sy = rnd(-spreadRad, spreadRad);
    }
    _dir.set(sx, sy, -1).applyQuaternion(cam.quaternion).normalize();

    ray.set(_camPos, _dir); ray.near = 0.5; ray.far = 420;
    const hit = (typeof fastRaycastTargets === 'function') ? fastRaycastTargets(ray) : ray.intersectObjects(targets, true)[0];
    const end = hit ? hit.point.clone() : _camPos.clone().addScaledVector(_dir, 300);

    muz.getWorldPosition(_muzPos);
    const tl = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([_muzPos.clone(), end]),
      new THREE.LineBasicMaterial({ color: def.id === 'minigun' ? 0xffbb55 : 0xffe0a0, transparent: true, blending: THREE.AdditiveBlending })
    );
    tl.life = def.id === 'sniper' ? 0.11 : 0.06;
    scene.add(tl); tracers.push(tl);

    if (!hit) return;
    const k = kindOf(hit.object);
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);

    if (k && k.userData.kind === 'heli') {
      const dmg = def.dmg * (def.id === 'sniper' ? 1.5 : 1.0);
      if (P() && P().damageHeli) P().damageHeli(dmg, hit.point);
      triggerHitmarker('body');
      SFX.hit();
      return;
    }

    if (k && k.userData.kind === 'car') {
      const car = allCars.find(c => c.g === k);
      if (car && D() && D().damage) {
        D().damage(car, def.dmg * (def.id === 'minigun' ? 0.25 : 0.14), hit.point.x, hit.point.y, hit.point.z, 0, 0);
        if (car.isPolice && P()) P().raise(Math.max(2, S.heat || 0), 'Shots fired at an NCPD cruiser!');
      }
      SFX.hit();
      return;
    }

    if (k && k.userData.kind === 'npc') {
      const q = k.userData.npc;
      if (!q.dead) {
        const isHead = (hit.point.y - q.g.position.y) >= 1.44;
        let dmg = def.dmg * (isHead ? def.headMult : 1.0);
        if (def.falloffStart && hit.distance > def.falloffStart) {
          const f = clampN((hit.distance - def.falloffStart) / (def.falloffEnd - def.falloffStart), 0, 1);
          dmg *= (1 - f * 0.75);
        }
        q.hp -= dmg; q.panic = 8.0; q.flinch = 0.35;
        if (q.hp <= 0) {
          recordKill(q, isHead, 'shot');
        } else if (!pelletMode || Math.random() < 0.35) {
          SFX.flesh(); triggerHitmarker('body'); addPopup(`-${Math.round(dmg)}`, false);
        }
        const cnt = pelletMode ? 2 : 7;
        for (let i = 0; i < cnt; i++) {
          const s = new THREE.Mesh(sg, isHead && i % 2 === 0 ? smSpark : smBlood);
          s.position.copy(hit.point);
          s.v = n.clone().multiplyScalar(rnd(1, 3.6)).add(new THREE.Vector3(rnd(-1.8, 1.8), rnd(0.4, 2.8), rnd(-1.8, 1.8)));
          s.life = rnd(0.24, 0.44); scene.add(s); sparks.push(s);
        }
      }
      return;
    }

    // World impact decal + sparks
    if (!pelletMode || Math.random() < 0.35) {
      SFX.hit();
      if (!k || k.userData.kind !== 'traffic') {
        const dc = decals[dI++ % decals.length];
        dc.position.copy(hit.point).addScaledVector(n, 0.03);
        dc.lookAt(hit.point.clone().add(n)); dc.rotateZ(rnd(0, 6)); dc.visible = true;
      }
    }
    const sc = pelletMode ? 2 : 6;
    for (let i = 0; i < sc; i++) {
      const s = new THREE.Mesh(sg, smSpark);
      s.position.copy(hit.point);
      s.v = n.clone().multiplyScalar(rnd(1, 4)).add(new THREE.Vector3(rnd(-2, 2), rnd(0, 3), rnd(-2, 2)));
      s.life = rnd(0.22, 0.45); scene.add(s); sparks.push(s);
    }
  }

  function muzzleEffects(def) {
    muz.getWorldPosition(_muzPos);
    flashL.position.copy(_muzPos);
    flashL.intensity = def.id === 'sniper' || def.id === 'shotgun' ? 9.5 : 6.5;
    spr.position.copy(_muzPos);
    spr.scale.setScalar(def.id === 'minigun' ? rnd(0.7, 1.1) : rnd(0.45, 0.85));
    spr.visible = true;
    S.flash = 0.048;
    S.pitch += def.pitchKick;
    S.yaw += rnd(-0.004, 0.004);
    S.aimT = 0.85;
    S.recoil = Math.min(1, S.recoil + def.recoil);
    S.gunKick = 1.0;
    if (P() && P().state) P().state.shotsT = 1.2;
    npcs.forEach(n => {
      if (!n.dead && Math.hypot(n.g.position.x - S.pos.x, n.g.position.z - S.pos.z) < 42) n.panic = 6.5;
    });
  }

  /* ---------- 7. Explosions (Shared by Grenade & Homing RPG) ---------- */
  function explodeAt(x, y, z, radius, isRPG) {
    const R = radius || 9.0;
    // Full 3D Volumetric Fireball + Expanding Shockwave + Turbulent Fire/Smoke/Sparks + Firelight + Boom!
    if (D() && D().triggerExplosion) {
      D().triggerExplosion(x, y, z, R, { big: !!isRPG || R >= 8.5 });
    } else if (D() && D().emit) {
      for (let i = 0; i < 28; i++) D().emit(D().fireMat, x, y + 0.5, z, rnd(-13, 13), rnd(1, 11), rnd(-13, 13), rnd(1.3, 3.0), rnd(0.45, 0.9), 1.5);
      for (let i = 0; i < 20; i++) D().emit(D().smokeDark || D().smokeMat, x, y + 1.0, z, rnd(-6, 6), rnd(2.2, 6.5), rnd(-6, 6), rnd(2.2, 3.8), rnd(2.6, 3.8), 0.9);
      const dCam = Math.hypot(x - cam.position.x, y - cam.position.y, z - cam.position.z);
      if (D().state) D().state.shake = Math.min(2.4, D().state.shake + 1.7 * Math.max(0, 1 - dCam / 70));
      if (D().boom) D().boom(Math.max(0.15, 1 - dCam / 140));
    } else if (typeof noise === 'function') {
      noise(0.55, 220, 0.7);
    }

    // Transient flash light
    flashL.position.set(x, y + 1.5, z); flashL.intensity = 18; S.flash = 0.18;

    // Damage / kill NPCs in blast radius (civilian kills trigger mass-kill tracker!)
    for (const n of npcs) {
      if (n.dead) continue;
      const dx = n.g.position.x - x, dz = n.g.position.z - z, dd = Math.hypot(dx, dz, (n.g.position.y + 0.9) - y);
      if (dd < R) {
        n.dead = 0.001; n.hp = 0; n.ragdoll = true;
        const k = (R - dd) * 2.2;
        n.vx = dx / (dd + 0.1) * k; n.vz = dz / (dd + 0.1) * k; n.vy = 4.2 + k * 0.45;
        n.spinX = -6; n.spinY = 2.5; n.spinZ = 3.2; n.fallRoll = 0.4;
        S.kills++;
        if (UI.kills) UI.kills.textContent = S.kills;
        if (!n.cop && window.__viOnCivKill) window.__viOnCivKill(n, 'explosion');
        pushFeed('💥 EXPLOSIVE TAKEDOWN', 150, false);
      }
    }

    // Damage police officers on foot
    if (P() && P().state && P().state.foot) {
      for (const o of P().state.foot) {
        if (o.dead) continue;
        const dx = o.g.position.x - x, dz = o.g.position.z - z, dd = Math.hypot(dx, dz);
        if (dd < R) {
          o.dead = 0.001; o.hp = 0;
          const k = (R - dd) * 2.2;
          o.vx = dx / (dd + 0.1) * k; o.vz = dz / (dd + 0.1) * k; o.vy = 5 + k * 0.3;
        }
      }
    }

    // Damage / explode cars in blast radius
    for (const c of allCars) {
      const dd = Math.hypot(c.g.position.x - x, c.g.position.z - z);
      if (dd < R && D()) {
        const dmg = (1 - dd / R) * 65 + 22;
        D().damage(c, dmg, x, y, z, 0, 0);
        if (dd < R * 0.65 && c._ph && c._ph.health < 450) D().explode(c);
      }
    }

    // Damage police helicopter if within 13 m of blast
    if (P() && P().state && P().state.heli && !P().state.heli.dying) {
      const hp = P().state.heli.g.position;
      const dh = Math.hypot(hp.x - x, (hp.y + 1.5) - y, hp.z - z);
      if (dh < R + 4.5) P().damageHeli(460, hp);
    }

    // Self-damage if player stands right on the blast
    const pd = Math.hypot(S.pos.x - x, (S.y + 0.9) - y, S.pos.z - z);
    if (pd < R * 0.85) {
      const hurt = (1 - pd / (R * 0.85)) * 75;
      const ab = Math.min(S.armor, hurt * 0.5); S.armor -= ab; S.hp = Math.max(0, S.hp - (hurt - ab));
    }

    if (P() && P().onExplosion) P().onExplosion(x, z);
  }

  /* ---------- 8. Pooled Projectiles (Grenades + Homing RPG Missiles) ---------- */
  const PROJS = [];
  const grFallbackGeo = new THREE.SphereGeometry(0.065, 10, 8);
  const grFallbackMat = new THREE.MeshStandardMaterial({ color: 0x3b5234, metalness: 0.35, roughness: 0.55 });
  const rktFallbackGeo = new THREE.CylinderGeometry(0.045, 0.055, 0.48, 10).rotateX(Math.PI / 2);
  const rktFallbackMat = new THREE.MeshStandardMaterial({ color: 0x4b5c42, metalness: 0.45, roughness: 0.4 });
  const ledGeo = new THREE.SphereGeometry(0.025, 6, 6);

  function spawnGrenade() {
    cam.updateMatrixWorld();
    cam.getWorldPosition(_camPos);
    _dir.set(0, 0.18, -1).applyQuaternion(cam.quaternion).normalize();
    muz.getWorldPosition(_muzPos);

    const g = new THREE.Group();
    g.userData.__dynamic = true; g.userData.__fx = true;
    const m = grenadeTpl ? grenadeTpl.clone(true) : new THREE.Mesh(grFallbackGeo, grFallbackMat);
    g.add(m);
    const led = new THREE.Mesh(ledGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 0.25, 0.2) }));
    led.position.y = 0.09; g.add(led);
    g.position.copy(_muzPos).addScaledVector(_dir, 0.4);
    scene.add(g);

    const def = DEFS[6];
    PROJS.push({
      type: 'grenade', g, led,
      vel: _dir.clone().multiplyScalar(def.throwSpeed).add(S.vel.clone().multiplyScalar(0.35)),
      life: def.fuseSec, age: 0, sparkT: 0, blastR: def.blastR, gravity: def.gravity
    });
  }

  function spawnMissile(lockedTarget) {
    cam.updateMatrixWorld();
    cam.getWorldPosition(_camPos);
    _dir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    muz.getWorldPosition(_muzPos);

    const g = new THREE.Group();
    g.userData.__dynamic = true; g.userData.__fx = true;
    const m = rocketTpl ? rocketTpl.clone(true) : new THREE.Mesh(rktFallbackGeo, rktFallbackMat);
    g.add(m);
    const glow = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.75, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 1.85, 0.45), transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.position.z = -0.58; g.add(glow);
    g.position.copy(_muzPos).addScaledVector(_dir, 0.65);
    g.lookAt(g.position.clone().add(_dir));
    scene.add(g);

    const def = DEFS[7];
    PROJS.push({
      type: 'rpg', g,
      vel: _dir.clone().multiplyScalar(def.missileSpeed),
      speed: def.missileSpeed,
      target: lockedTarget || null,
      life: 6.0, age: 0, smokeT: 0, blastR: def.blastR
    });
  }

  const _stepNext = new THREE.Vector3();
  const _toTgt = new THREE.Vector3();
  const _segDir = new THREE.Vector3();

  function stepProjectiles(dt) {
    for (let i = PROJS.length - 1; i >= 0; i--) {
      const p = PROJS[i];
      p.age += dt;
      p.life -= dt;

      if (p.type === 'grenade') {
        p.vel.y -= p.gravity * dt;
        const nx = p.g.position.x + p.vel.x * dt;
        const ny = p.g.position.y + p.vel.y * dt;
        const nz = p.g.position.z + p.vel.z * dt;
        // Ground bounce
        const flr = (typeof gY === 'function' ? gY(nx, nz) : 0) + 0.08;
        if (ny <= flr) {
          p.g.position.y = flr;
          if (Math.abs(p.vel.y) > 1.8) {
            p.vel.y = -p.vel.y * 0.45;
            p.vel.x *= 0.72; p.vel.z *= 0.72;
            try { tone(920, 0.03, 0.04, 'triangle', 600); } catch (e) {}
          } else {
            p.vel.y = 0; p.vel.x *= 0.85; p.vel.z *= 0.85;
          }
        } else {
          p.g.position.y = ny;
        }
        // Building wall bounce
        let hitWall = false;
        for (const c of cols) {
          if (c.length >= 6 && (ny > c[5] || ny < c[4])) continue;
          if (nx > c[0] - 0.15 && nx < c[1] + 0.15 && nz > c[2] - 0.15 && nz < c[3] + 0.15) {
            hitWall = true; break;
          }
        }
        if (hitWall) {
          p.vel.x *= -0.5; p.vel.z *= -0.5;
          try { tone(840, 0.03, 0.04, 'triangle', 520); } catch (e) {}
        } else {
          p.g.position.x = nx; p.g.position.z = nz;
        }
        p.g.rotation.x += dt * 7; p.g.rotation.z += dt * 5;
        // Blinking LED + live fuse spark trail so thrown grenades are unmistakable in flight!
        const blinkHz = p.life < 0.8 ? 16 : 6;
        p.led.visible = Math.sin(p.age * blinkHz * Math.PI) > 0;
        p.sparkT -= dt;
        if (p.sparkT <= 0 && D() && D().emit) {
          p.sparkT = 0.055;
          D().emit(D().sparkMat || D().fireMat, p.g.position.x, p.g.position.y + 0.08, p.g.position.z, rnd(-0.6, 0.6), rnd(0.4, 1.4), rnd(-0.6, 0.6), 0.16, 0.22, -0.4);
        }

        if (p.life <= 0) {
          const pos = p.g.position;
          scene.remove(p.g); PROJS.splice(i, 1);
          explodeAt(pos.x, pos.y, pos.z, p.blastR, false);
        }
      } else if (p.type === 'rpg') {
        // Homing guidance toward locked car or helicopter
        if (p.target) {
          const tp = p.target.getPos();
          if (tp) {
            _toTgt.copy(tp).sub(p.g.position);
            const distToTgt = _toTgt.length();
            if (distToTgt < 4.4) {
              // Direct / proximity air-burst detonation!
              scene.remove(p.g); PROJS.splice(i, 1);
              explodeAt(tp.x, tp.y, tp.z, p.blastR, true);
              continue;
            }
            _toTgt.normalize();
            const curDir = p.vel.clone().normalize();
            curDir.lerp(_toTgt, Math.min(1, dt * 10.0)).normalize();
            p.vel.copy(curDir).multiplyScalar(p.speed);
          }
        }

        const stepLen = p.vel.length() * dt;
        _segDir.copy(p.vel).normalize();
        _stepNext.copy(p.g.position).addScaledVector(p.vel, dt);

        // Segment raycast vs targets + ground + buildings
        let boomPos = null;
        ray.set(p.g.position, _segDir); ray.near = 0.05; ray.far = stepLen + 0.5;
        const rh = (typeof fastRaycastTargets === 'function') ? fastRaycastTargets(ray) : ray.intersectObjects(targets, true)[0];
        if (rh) boomPos = rh.point.clone();
        if (!boomPos) {
          const flr = typeof gY === 'function' ? gY(_stepNext.x, _stepNext.z) : 0;
          if (_stepNext.y <= flr + 0.15) boomPos = new THREE.Vector3(_stepNext.x, flr + 0.15, _stepNext.z);
        }
        if (!boomPos) {
          for (const c of cols) {
            if (c.length >= 6 && (_stepNext.y > c[5] || _stepNext.y < c[4])) continue;
            if (_stepNext.x > c[0] && _stepNext.x < c[1] && _stepNext.z > c[2] && _stepNext.z < c[3]) {
              boomPos = _stepNext.clone(); break;
            }
          }
        }

        if (boomPos || p.life <= 0) {
          const bp = boomPos || p.g.position.clone();
          if (window.__viLights && window.__viLights.fxPoint) window.__viLights.fxPoint.intensity = 0;
          scene.remove(p.g); PROJS.splice(i, 1);
          explodeAt(bp.x, bp.y, bp.z, p.blastR, true);
          continue;
        }

        p.g.position.copy(_stepNext);
        p.g.lookAt(_stepNext.clone().add(_segDir));
        // Drive permanent pooled FX PointLight along live missile (zero shader recompile!)
        if (window.__viLights && window.__viLights.fxPoint) {
          window.__viLights.fxPoint.color.setHex(0xff8822);
          window.__viLights.fxPoint.position.copy(_stepNext);
          window.__viLights.fxPoint.distance = 22;
          window.__viLights.fxPoint.intensity = 9;
        }
        // Dense blazing rocket exhaust + curling white-grey contrail smoke!
        p.smokeT -= dt;
        if (p.smokeT <= 0 && D() && D().emit) {
          p.smokeT = 0.016;
          D().emit(D().smokeMat, p.g.position.x, p.g.position.y, p.g.position.z, rnd(-0.7, 0.7), rnd(0.2, 1.1), rnd(-0.7, 0.7), 0.92, 1.35, 0.72);
          D().emit(D().fireMat, p.g.position.x, p.g.position.y, p.g.position.z, rnd(-0.4, 0.4), rnd(-0.2, 0.4), rnd(-0.4, 0.4), 0.68, 0.22, 1.0);
        }
      }
    }
  }

  /* ---------- 9. Homing RPG Lock-On Scanner & Screen-Space Diamond HUD ---------- */
  const lockBox = document.createElement('div');
  lockBox.id = 'vi-lockbox';
  lockBox.innerHTML = `<div class="lb-dia"></div><div class="lb-lbl">LOCKING</div>`;
  const lockStyle = document.createElement('style');
  lockStyle.textContent = `
  #vi-lockbox{position:fixed;z-index:35;pointer-events:none;display:none;transform:translate(-50%,-50%)}
  #vi-lockbox .lb-dia{width:46px;height:46px;border:2px solid #ffd23f;transform:rotate(45deg);box-shadow:0 0 14px rgba(255,210,63,.55);transition:border-color .12s,transform .12s}
  #vi-lockbox.locked .lb-dia{border-color:#ff2a3c;border-width:3px;transform:rotate(45deg) scale(.84);box-shadow:0 0 22px rgba(255,42,60,.85)}
  #vi-lockbox .lb-lbl{margin-top:10px;text-align:center;font:800 11px/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:1.8px;color:#ffd23f;text-shadow:0 1px 6px rgba(0,0,0,.9)}
  #vi-lockbox.locked .lb-lbl{color:#ff3b4d}`;
  document.head.appendChild(lockStyle);
  document.body.appendChild(lockBox);

  const LOCK = { target: null, t: 0, locked: false, beepT: 0 };
  const _proj = new THREE.Vector3();
  const _camFwd = new THREE.Vector3();

  function updateRpgLock(dt) {
    const def = DEFS[activeIdx];
    const hs = hudState();
    if (def.id !== 'rpg' || S.inCar || !hs.started || hs.menuOpen || hs.mapOpen) {
      LOCK.target = null; LOCK.t = 0; LOCK.locked = false; lockBox.style.display = 'none';
      return;
    }

    cam.updateMatrixWorld();
    cam.getWorldPosition(_camPos);
    _camFwd.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    const cosLimit = Math.cos(def.lockConeDeg * Math.PI / 180);

    // Gather lockable candidates: police helicopter + all living cars within 220 m
    let best = null, bestDot = cosLimit;
    const consider = (id, label, getPos) => {
      const p = getPos(); if (!p) return;
      _toTgt.copy(p).sub(_camPos);
      const dist = _toTgt.length();
      if (dist < 4 || dist > 220) return;
      _toTgt.divideScalar(dist);
      const dot = _toTgt.dot(_camFwd);
      if (dot > bestDot) { bestDot = dot; best = { id, label, getPos, dist }; }
    };

    if (P() && P().state && P().state.heli && !P().state.heli.dying && !P().state.heli.leaving) {
      const h = P().state.heli;
      consider('heli', 'AIR ONE', () => (P().state.heli === h && !h.dying) ? new THREE.Vector3(h.g.position.x, h.g.position.y + 1.5, h.g.position.z) : null);
    }
    for (let i = 0; i < allCars.length; i++) {
      const c = allCars[i];
      if (!c || (c._ph && c._ph.dead)) continue;
      consider('car-' + i, c.isPolice ? 'NCPD CRUISER' : 'VEHICLE', () => (c && c.g && !(c._ph && c._ph.dead)) ? new THREE.Vector3(c.g.position.x, c.g.position.y + 0.9, c.g.position.z) : null);
    }

    if (best) {
      if (LOCK.target && LOCK.target.id === best.id) LOCK.t = Math.min(def.lockSec, LOCK.t + dt);
      else { LOCK.target = best; LOCK.t = dt; LOCK.locked = false; }
      LOCK.locked = LOCK.t >= def.lockSec;

      const wp = LOCK.target.getPos();
      _proj.copy(wp).project(cam);
      if (_proj.z < 1) {
        const sx = (_proj.x * 0.5 + 0.5) * innerWidth;
        const sy = (-_proj.y * 0.5 + 0.5) * innerHeight;
        lockBox.style.left = sx.toFixed(1) + 'px';
        lockBox.style.top = sy.toFixed(1) + 'px';
        lockBox.style.display = 'block';
        lockBox.classList.toggle('locked', LOCK.locked);
        lockBox.querySelector('.lb-lbl').textContent = LOCK.locked
          ? `LOCKED · ${LOCK.target.label}`
          : `LOCKING ${Math.round((LOCK.t / def.lockSec) * 100)}%`;
      } else {
        lockBox.style.display = 'none';
      }

      LOCK.beepT -= dt;
      if (LOCK.beepT <= 0 && typeof tone === 'function') {
        LOCK.beepT = LOCK.locked ? 0.16 : 0.34;
        tone(LOCK.locked ? 1320 : 880, LOCK.locked ? 0.08 : 0.05, 0.045, 'square');
      }
    } else {
      if (LOCK.target) {
        LOCK.t = Math.max(0, LOCK.t - dt * 0.6);
        if (LOCK.t <= 0) { LOCK.target = null; LOCK.locked = false; }
      }
      LOCK.locked = false;
      lockBox.style.display = 'none';
    }
  }

  /* ---------- 10. Core Fire / Reload Dispatch ---------- */
  function fireWeapon() {
    if (S.inCar || S.rel > 0 || wheelOpen) return;
    const def = DEFS[activeIdx];
    if (!def.auto && semiLocked) return;
    if (S.cd > 0) return;
    if (S.ammo <= 0) {
      SFX.click(); S.cd = 0.3; reloadWeapon(); return;
    }

    // Minigun requires 1.0 s rotary spin-up before first bullet leaves the barrel
    if (def.kind === 'minigun') {
      if (spinT < def.spinUpSec) return;
    }

    if (!def.auto) semiLocked = true;

    if (def.kind === 'grenade') {
      S.ammo--; S.cd = def.cd;
      playWeaponSFX('grenade');
      spawnGrenade();
      SLOT_STATE[activeIdx].ammo = S.ammo;
      if (typeof updAmmoUI === 'function') updAmmoUI();
      if (S.ammo === 0 && S.res > 0) reloadWeapon();
      return;
    }

    if (def.kind === 'rpg') {
      S.ammo--; S.cd = def.cd;
      playWeaponSFX('rpg');
      muzzleEffects(def);
      spawnMissile(LOCK.locked ? LOCK.target : null);
      SLOT_STATE[activeIdx].ammo = S.ammo;
      if (typeof updAmmoUI === 'function') updAmmoUI();
      if (S.ammo === 0 && S.res > 0) reloadWeapon();
      return;
    }

    if (def.kind === 'shotgun') {
      S.ammo--; S.cd = def.cd;
      playWeaponSFX('shotgun');
      muzzleEffects(def);
      const coneRad = def.coneDeg * Math.PI / 180;
      for (let i = 0; i < def.pellets; i++) fireSingleRay(def, coneRad, true);
      SLOT_STATE[activeIdx].ammo = S.ammo;
      if (typeof updAmmoUI === 'function') updAmmoUI();
      return;
    }

    if (def.kind === 'burst') {
      // Trigger a snappy 3-round burst
      fireBurstRound(def);
      burstLeft = Math.min(def.burstCount - 1, S.ammo);
      burstTimer = def.burstRate;
      S.cd = def.cd;
      return;
    }

    // Standard hitscan (pistol, smg, sniper, minigun)
    S.ammo--; S.cd = def.cd;
    playWeaponSFX(def.id);
    muzzleEffects(def);
    const scopedNow = S.rmb && S.hasScope && S.rel <= 0;
    const sp = (scopedNow ? 0.0003 : S.rmb ? def.spread * 0.45 : def.spread) + S.vel.length() * (scopedNow ? 0.0002 : 0.001) + S.recoil * (scopedNow ? 0.001 : 0.0038);
    fireSingleRay(def, sp, false);
    SLOT_STATE[activeIdx].ammo = S.ammo;
    if (typeof updAmmoUI === 'function') updAmmoUI();
  }

  function fireBurstRound(def) {
    if (S.ammo <= 0) return;
    S.ammo--;
    playWeaponSFX(def.id);
    muzzleEffects(def);
    const sp = (S.rmb ? def.spread * 0.45 : def.spread) + S.vel.length() * 0.0009 + S.recoil * 0.0032;
    fireSingleRay(def, sp, false);
    SLOT_STATE[activeIdx].ammo = S.ammo;
    if (typeof updAmmoUI === 'function') updAmmoUI();
  }

  function reloadWeapon() {
    const def = DEFS[activeIdx];
    if (S.inCar || S.rel > 0 || S.ammo >= def.mag || S.res <= 0) return;
    S.rel = def.reload;
    SFX.reload();
    if (UI.relRing) UI.relRing.classList.add('show');
    if (typeof showMsg === 'function') showMsg(`RELOADING ${def.short}…`, def.reload);
  }

  function finishReload() {
    const def = DEFS[activeIdx];
    const n = Math.min(def.mag - S.ammo, S.res);
    S.ammo += n; S.res -= n;
    SLOT_STATE[activeIdx].ammo = S.ammo;
    SLOT_STATE[activeIdx].res = S.res;
    if (UI.relRing) UI.relRing.classList.remove('show');
    if (typeof updAmmoUI === 'function') updAmmoUI();
  }

  /* ---------- 11. GTA VI 8-Segment SVG Radial Weapon Wheel (Tab / Q Hold + 0.25x Slow-Mo) ---------- */
  const wheelCss = document.createElement('style');
  wheelCss.textContent = `
  #vi-wheel{position:fixed;inset:0;z-index:52;display:none;align-items:center;justify-content:center;
    background:radial-gradient(circle at center,rgba(10,12,20,.42) 0%,rgba(6,8,14,.74) 100%);
    backdrop-filter:blur(4px);user-select:none}
  #vi-wheel.open{display:flex;animation:viWheelIn .14s ease-out both}
  @keyframes viWheelIn{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:scale(1)}}
  #vi-wheel .vw-wrap{position:relative;width:min(440px,86vw);height:min(440px,86vw)}
  #vi-wheel svg.vw-svg{width:100%;height:100%;overflow:visible;filter:drop-shadow(0 16px 38px rgba(0,0,0,.65))}
  #vi-wheel .vw-wedge{fill:rgba(16,19,28,.82);stroke:rgba(255,255,255,.16);stroke-width:1.4;transition:fill .1s,stroke .1s;cursor:pointer}
  #vi-wheel .vw-wedge.sel{fill:url(#vwSelGrad);stroke:#ff9a4a;stroke-width:2.4}
  #vi-wheel .vw-slot{position:absolute;transform:translate(-50%,-50%);pointer-events:none;
    display:flex;flex-direction:column;align-items:center;gap:2px;color:rgba(235,240,248,.82);transition:color .1s,transform .1s}
  #vi-wheel .vw-slot.sel{color:#fff;transform:translate(-50%,-50%) scale(1.12)}
  #vi-wheel .vw-slot svg{width:54px;height:22px}
  #vi-wheel .vw-slot .vw-num{font:800 10px/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:1px;opacity:.65}
  #vi-wheel .vw-slot .vw-am{font:700 11px/1 Inter,sans-serif;letter-spacing:.3px;opacity:.92}
  #vi-wheel .vw-hub{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:154px;height:154px;
    border-radius:50%;background:rgba(12,15,24,.94);border:1.5px solid rgba(255,255,255,.18);
    display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:12px;pointer-events:none;
    box-shadow:inset 0 0 24px rgba(255,95,140,.14)}
  #vi-wheel .vw-cat{font:800 10px/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:2px;color:#ff8b5e;text-transform:uppercase}
  #vi-wheel .vw-name{margin-top:5px;font:800 17px/1.05 "Barlow Condensed",Oswald,sans-serif;letter-spacing:1.2px;color:#fff;text-transform:uppercase}
  #vi-wheel .vw-ammo{margin-top:6px;font:700 14px/1 Inter,sans-serif;color:#f6f8fc}
  #vi-wheel .vw-ammo small{color:rgba(255,255,255,.55);font-weight:600}
  #vi-wheel .vw-hint{margin-top:7px;font:600 9.5px/1.2 Inter,sans-serif;letter-spacing:.8px;color:rgba(255,255,255,.48);text-transform:uppercase}`;
  document.head.appendChild(wheelCss);

  const wheelEl = document.createElement('div');
  wheelEl.id = 'vi-wheel';

  // Build 8 SVG wedges (360 / 8 = 45° each, centered at top = slot 1 going clockwise)
  const R_OUT = 198, R_IN = 84, CX = 200, CY = 200;
  function wedgePath(i) {
    const a0 = (-90 - 22.5 + i * 45) * Math.PI / 180;
    const a1 = (-90 + 22.5 + i * 45) * Math.PI / 180;
    const x0 = CX + Math.cos(a0) * R_OUT, y0 = CY + Math.sin(a0) * R_OUT;
    const x1 = CX + Math.cos(a1) * R_OUT, y1 = CY + Math.sin(a1) * R_OUT;
    const x2 = CX + Math.cos(a1) * R_IN,  y2 = CY + Math.sin(a1) * R_IN;
    const x3 = CX + Math.cos(a0) * R_IN,  y3 = CY + Math.sin(a0) * R_IN;
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${R_OUT} ${R_OUT} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} A ${R_IN} ${R_IN} 0 0 0 ${x3.toFixed(1)} ${y3.toFixed(1)} Z`;
  }

  let wedgesSvg = `<defs><linearGradient id="vwSelGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="rgba(255,66,146,0.78)"/><stop offset="100%" stop-color="rgba(255,146,64,0.78)"/></linearGradient></defs>`;
  let slotsHtml = '';
  for (let i = 0; i < DEFS.length; i++) {
    wedgesSvg += `<path class="vw-wedge" data-i="${i}" d="${wedgePath(i)}"/>`;
    const ang = (-90 + i * 45) * Math.PI / 180;
    const rMid = (R_OUT + R_IN) * 0.5;
    const px = 50 + (Math.cos(ang) * rMid / 400) * 100;
    const py = 50 + (Math.sin(ang) * rMid / 400) * 100;
    slotsHtml += `<div class="vw-slot" data-i="${i}" style="left:${px.toFixed(2)}%;top:${py.toFixed(2)}%"><span class="vw-num">${i + 1}</span>${ICONS[DEFS[i].id]}<span class="vw-am"></span></div>`;
  }

  wheelEl.innerHTML = `<div class="vw-wrap">
    <svg class="vw-svg" viewBox="0 0 400 400">${wedgesSvg}</svg>
    ${slotsHtml}
    <div class="vw-hub">
      <div class="vw-cat"></div>
      <div class="vw-name"></div>
      <div class="vw-ammo"></div>
      <div class="vw-hint">0.25× SLOW-MO · RELEASE TO EQUIP</div>
    </div>
  </div>`;
  document.body.appendChild(wheelEl);

  const wedgeEls = [...wheelEl.querySelectorAll('.vw-wedge')];
  const slotEls = [...wheelEl.querySelectorAll('.vw-slot')];
  const hubCat = wheelEl.querySelector('.vw-cat');
  const hubName = wheelEl.querySelector('.vw-name');
  const hubAmmo = wheelEl.querySelector('.vw-ammo');

  let wheelOpen = false;
  let wheelSel = activeIdx;
  let wheelVecX = 0, wheelVecY = -1;

  function renderWheel() {
    SLOT_STATE[activeIdx].ammo = S.ammo;
    SLOT_STATE[activeIdx].res = S.res;
    for (let i = 0; i < DEFS.length; i++) {
      const sel = i === wheelSel;
      wedgeEls[i].classList.toggle('sel', sel);
      slotEls[i].classList.toggle('sel', sel);
      slotEls[i].querySelector('.vw-am').textContent = `${SLOT_STATE[i].ammo}/${SLOT_STATE[i].res}`;
    }
    const d = DEFS[wheelSel], st = SLOT_STATE[wheelSel];
    hubCat.textContent = d.cat;
    hubName.textContent = d.name;
    hubAmmo.innerHTML = `${st.ammo} <small>/ ${st.res}</small>`;
  }

  function openWheel() {
    if (wheelOpen || S.inCar) return;
    const hs = hudState();
    if (!hs.started || hs.menuOpen || hs.mapOpen) return;
    wheelOpen = true;
    wheelSel = activeIdx;
    const ang = (-90 + wheelSel * 45) * Math.PI / 180;
    wheelVecX = Math.cos(ang) * 40; wheelVecY = Math.sin(ang) * 40;
    window.__viTimeScale = 0.25;
    S.fire = false;
    renderWheel();
    wheelEl.classList.add('open');
    try { tone(420, 0.05, 0.04, 'sine', 540); } catch (e) {}
  }

  function closeWheel(commit) {
    if (!wheelOpen) return;
    wheelOpen = false;
    window.__viTimeScale = 1.0;
    wheelEl.classList.remove('open');
    if (commit && wheelSel !== activeIdx) equip(wheelSel);
  }

  function selectWheelSlot(i) {
    const idx = ((i % DEFS.length) + DEFS.length) % DEFS.length;
    if (idx !== wheelSel) {
      wheelSel = idx;
      renderWheel();
      try { tone(740, 0.025, 0.03, 'triangle'); } catch (e) {}
    }
  }

  // Click wedge when unlocked
  wedgeEls.forEach(w => {
    w.addEventListener('mouseenter', () => { if (wheelOpen) selectWheelSlot(+w.dataset.i); });
    w.addEventListener('mousedown', e => { if (wheelOpen) { e.stopPropagation(); selectWheelSlot(+w.dataset.i); closeWheel(true); } });
  });

  /* ---------- 12. Input Listeners (Tab / Q Wheel, 1–8 Hotkeys, Scroll, Pointer-Lock Mouse Aim) ---------- */
  addEventListener('keydown', e => {
    const hs = hudState();
    if (!hs.started || hs.menuOpen || hs.mapOpen) return;
    // Open weapon wheel on Tab or Q while on foot
    if ((e.code === 'Tab' || e.code === 'KeyQ') && !S.inCar) {
      e.preventDefault();
      if (e.code === 'KeyQ') e.stopImmediatePropagation(); // don't cycle radio while on foot
      if (!wheelOpen) openWheel();
      return;
    }
    // 1–8 instant weapon hotkeys on foot
    if (!S.inCar && /^Digit[1-8]$/.test(e.code)) {
      const idx = (+e.code.slice(5)) - 1;
      if (wheelOpen) selectWheelSlot(idx);
      else equip(idx);
    }
  }, true);

  addEventListener('keyup', e => {
    if ((e.code === 'Tab' || e.code === 'KeyQ') && wheelOpen) {
      e.preventDefault();
      closeWheel(true);
    }
  }, true);

  addEventListener('mousemove', e => {
    if (!wheelOpen) return;
    e.stopImmediatePropagation(); // freeze camera look while aiming the wheel
    if (document.pointerLockElement) {
      wheelVecX = clampN(wheelVecX + (e.movementX || 0), -110, 110);
      wheelVecY = clampN(wheelVecY + (e.movementY || 0), -110, 110);
    } else {
      wheelVecX = e.clientX - innerWidth * 0.5;
      wheelVecY = e.clientY - innerHeight * 0.5;
    }
    if (Math.hypot(wheelVecX, wheelVecY) > 18) {
      const deg = ((Math.atan2(wheelVecY, wheelVecX) * 180 / Math.PI) + 90 + 22.5 + 360) % 360;
      selectWheelSlot(Math.floor(deg / 45) % DEFS.length);
    }
  }, true);

  addEventListener('wheel', e => {
    if (!wheelOpen) return;
    e.preventDefault(); e.stopImmediatePropagation();
    selectWheelSlot(wheelSel + (e.deltaY > 0 ? 1 : -1));
  }, { capture: true, passive: false });

  addEventListener('mouseup', e => { if (e.button === 0) semiLocked = false; });

  /* ---------- 13. Per-Frame Tick (Minigun Spin, Burst Fire, Projectiles, RPG Lock-On) ---------- */
  const prevTick = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prevTick) { try { prevTick(dt, tt); } catch (e) { console.warn(e); } }
    try { tick(dt); } catch (e) { console.warn('vi-weapons', e); }
  };

  function tick(dt) {
    if (S.inCar && wheelOpen) closeWheel(false);
    const def = DEFS[activeIdx];

    // 3-round burst queue for Assault Rifle
    if (burstLeft > 0 && !S.inCar && S.rel <= 0) {
      burstTimer -= dt;
      if (burstTimer <= 0) {
        burstLeft--;
        burstTimer = def.burstRate;
        fireBurstRound(def);
      }
    }

    // Minigun rotary spin-up & spinning 6-barrel cluster
    if (def.id === 'minigun' && !S.inCar && !wheelOpen) {
      const wantsSpin = (S.fire || S.rmb) && S.rel <= 0 && S.ammo > 0;
      if (wantsSpin) spinT = Math.min(def.spinUpSec, spinT + dt);
      else spinT = Math.max(0, spinT - dt * 1.35);
      const frac = clampN(spinT / def.spinUpSec, 0, 1);
      if (minigunBarrel && frac > 0.01) {
        barrelAng += dt * (4 + frac * 28);
        minigunBarrel.rotation.z = barrelAng;
      }
      updateMinigunWhine(frac);
    } else if (spinT > 0) {
      spinT = 0; updateMinigunWhine(0);
    }

    // Update active grenades & homing RPG missiles
    stepProjectiles(dt);

    // Update RPG homing lock-on scanner + HUD diamond
    updateRpgLock(dt);
  }

  function restoreSlotState(savedSlots, savedActiveId) {
    if (Array.isArray(savedSlots)) {
      for (const item of savedSlots) {
        const idx = DEFS.findIndex(d => d.id === item.id);
        if (idx >= 0) {
          SLOT_STATE[idx].ammo = typeof item.ammo === 'number' ? item.ammo : DEFS[idx].mag;
          SLOT_STATE[idx].res = typeof item.res === 'number' ? item.res : DEFS[idx].res;
        }
      }
    }
    const idx = savedActiveId ? DEFS.findIndex(d => d.id === savedActiveId) : 1;
    equip(idx >= 0 ? idx : 1, true);
  }
  function resetAllWeapons() {
    for (let i = 0; i < DEFS.length; i++) {
      SLOT_STATE[i].ammo = DEFS[i].mag;
      SLOT_STATE[i].res = DEFS[i].res;
    }
    equip(1, true);
  }

  // Initialize default weapon (VX-9 SMG) silently so GLBs & IK sockets sync right away
  equip(1, true);

  window.__viWeapons = {
    DEFS,
    equip,
    fire: fireWeapon,
    reload: reloadWeapon,
    finishReload,
    openWheel,
    closeWheel,
    selectWheelSlot,
    explodeAt,
    restoreSlotState,
    resetAllWeapons,
    getLoadedCount: () => loadedModelCount,
    getActive: () => DEFS[activeIdx],
    getActiveIndex: () => activeIdx,
    getSlotState: () => {
      SLOT_STATE[activeIdx].ammo = S.ammo;
      SLOT_STATE[activeIdx].res = S.res;
      return SLOT_STATE.map((s, i) => ({ id: DEFS[i].id, ammo: s.ammo, res: s.res }));
    },
    getProjectiles: () => PROJS,
    getLockState: () => ({ target: LOCK.target && LOCK.target.label, t: LOCK.t, locked: LOCK.locked }),
    isWheelOpen: () => wheelOpen,
    getMinigunSpin: () => spinT
  };
})();
