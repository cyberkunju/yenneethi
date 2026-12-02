/* VI POLICE — 6-star wanted system for game.html
 *
 *  - Crimes raise heat: kills (game), shots fired near police, ramming / shooting police,
 *    killing officers, explosions.
 *  - Line-of-sight model: cops see you (cars 75 m, officers 55 m, helicopter cone). Out of sight,
 *    the stars flash and a search area appears on the radar; leave it and stay hidden to lose them.
 *  - Patrol cars use the same tyre/drivetrain physics as the player (vi-drive.js) and route over
 *    the road grid, then switch to direct pursuit / ramming / PIT when they have a clear line.
 *  - Officers deploy from stopped cars, chase on foot, arrest (BUSTED) or shoot (2+ stars).
 *  - 3+ stars: helicopter with searchlight. 4+ stars: roadblocks ahead of you.
 *  - Sirens (two-tone wail / yelp with doppler + stereo pan), dispatch chatter subtitles,
 *    WASTED / BUSTED screens with hospital / police-station respawn and fees.
 * Exposes window.__viPolice.
 */
(() => {
  'use strict';
  if (typeof THREE === 'undefined' || typeof scene === 'undefined' || /[?&]vi-off=[^&]*police/.test(location.search)) return;
  const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const lin = hex => { const c = new THREE.Color(hex); if (c.convertSRGBToLinear) c.convertSRGBToLinear(); return c; };
  const D = () => window.__viDrive;
  const hudState = () => (window.__viHud ? __viHud.state : { started: true, menuOpen: false });

  /* ---------- road graph (Manhattan grid of every street line) ---------- */
  const RLG = []; for (let k = -N - 1; k <= N; k++) RLG.push((k + 0.5) * P);
  const XS = RLG.concat([-330, -450, -570, 316]).sort((a, b) => a - b), ZS = RLG.slice();
  const ZMAX = 298, XMIN = -600, XMAX = 600, ZMIN = -600;
  const nearest = (arr, v) => { let b = arr[0]; for (const a of arr) if (Math.abs(a - v) < Math.abs(b - v)) b = a; return b; };
  function blockedSeg(x0, z0, x1, z1, pad) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / 3);
    for (let i = 1; i < n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      for (const c of cols) {
        if (c.length >= 6 && (c[4] > 1.6 || c[5] < 0.35)) continue;
        if (x > c[0] - pad && x < c[1] + pad && z > c[2] - pad && z < c[3] + pad) return true;
      }
    }
    return false;
  }
  function losClear(x0, z0, x1, z1) { return !blockedSeg(x0, z0, x1, z1, 0); }

  /* ---------- livery + light bar ---------- */
  let dims = null;
  function carDims() {
    if (dims) return dims;
    const src = (typeof CAR_LOD !== 'undefined' && CAR_LOD) || CAR_TEMPLATE;
    const b = new THREE.Box3().setFromObject(src);
    return (dims = { x: Math.max(Math.abs(b.min.x), b.max.x), top: b.max.y, zc: (b.min.z + b.max.z) / 2, len: b.max.z - b.min.z });
  }
  const copPaint = new THREE.MeshStandardMaterial({ color: lin(0x0b0d12), metalness: 0.55, roughness: 0.3, envMap: typeof CAR_ENV !== 'undefined' ? CAR_ENV : null, envMapIntensity: 1.2 });
  copPaint.name = 'Body_Color';
  const doorTex = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#f4f6f8'; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#0b0d12'; g.font = '800 64px "Barlow Condensed", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLICE', 256, 56);
    g.font = '700 22px Inter, Arial, sans-serif'; g.fillText('NEON COAST PD  ·  911', 256, 104);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  })();
  const doorMat = new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.35, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -4 });
  const barBase = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.4, metalness: 0.6 });
  const RED = lin(0xff1a2a).multiplyScalar(7), BLUE = lin(0x2a5bff).multiplyScalar(7), OFF_R = lin(0x3a0508), OFF_B = lin(0x060c30);
  const poolTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const doorGeo = new THREE.PlaneGeometry(1.5, 0.38);
  const barBaseGeo = new THREE.BoxGeometry(1.15, 0.07, 0.26);
  const lampGeo = new THREE.BoxGeometry(0.5, 0.09, 0.22);
  function dressCop(c) {
    c.isPolice = true; c.g.userData.kind = 'car';
    c.spec.name = 'NCPD INTERCEPTOR'; c.spec.paint = 'POLICE';
    const body = c.g.children[0];
    body.traverse(o => { if (o.isMesh && o.material && o.material.name === 'Body_Color') o.material = copPaint; });
    const d = carDims();
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(doorGeo, doorMat);
      p.position.set(sx * (d.x + 0.012), 0.66, d.zc + 0.1); p.rotation.y = sx * Math.PI / 2; body.add(p);
    }
    const bar = new THREE.Group(); bar.position.set(0, d.top + 0.02, d.zc - 0.35);
    const base = new THREE.Mesh(barBaseGeo, barBase); bar.add(base);
    const mR = new THREE.MeshBasicMaterial({ color: OFF_R.clone() }), mB = new THREE.MeshBasicMaterial({ color: OFF_B.clone() });
    const lR = new THREE.Mesh(lampGeo, mR); lR.position.set(0.29, 0.07, 0); bar.add(lR);
    const lB = new THREE.Mesh(lampGeo, mB); lB.position.set(-0.29, 0.07, 0); bar.add(lB);
    body.add(bar);
    const pm = (col) => new THREE.MeshBasicMaterial({ map: poolTex, color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const pR = new THREE.Mesh(poolGeo, pm(lin(0xff2030))), pB = new THREE.Mesh(poolGeo, pm(lin(0x2050ff)));
    pR.scale.set(9, 1, 9); pB.scale.set(9, 1, 9); pR.position.set(1.6, 0.06, 0); pB.position.set(-1.6, 0.06, 0); pR.renderOrder = pB.renderOrder = 3;
    c.g.add(pR, pB);
    c._lb = { mR, mB, pR, pB, on: false };
    return c;
  }
  function flashBar(c, t) {
    const L = c._lb; if (!L) return;
    if (!L.on) { L.mR.color.copy(OFF_R); L.mB.color.copy(OFF_B); L.pR.material.opacity = L.pB.material.opacity = 0; return; }
    const ph = (t * 1000 + c._seed) % 600, a = ph < 300, strobe = (ph % 150) < 75;
    const r = a && strobe, b = !a && strobe;
    L.mR.color.copy(r ? RED : OFF_R); L.mB.color.copy(b ? BLUE : OFF_B);
    L.pR.material.opacity = r ? 0.55 : 0.04; L.pB.material.opacity = b ? 0.55 : 0.04;
  }

  /* ---------- officers (SWAT GLB + real 3D MK-18 Assault Rifle + 2-hand IK aim) ---------- */
  const OFF = { tpl: null, clips: null, rifleTpl: null };
  function cloneSkinned(src) {
    const sl = new Map(), cl = new Map(), c = src.clone();
    (function par(a, b) { sl.set(b, a); cl.set(a, b); for (let i = 0; i < a.children.length; i++) par(a.children[i], b.children[i]); })(src, c);
    c.traverse(n => { if (!n.isSkinnedMesh) return; const s = sl.get(n); n.skeleton = s.skeleton.clone(); n.bindMatrix.copy(s.bindMatrix); n.skeleton.bones = s.skeleton.bones.map(b => cl.get(b)); n.bind(n.skeleton, n.bindMatrix); });
    return c;
  }
  const gunMat = new THREE.MeshStandardMaterial({ color: 0x1b1e26, metalness: 0.78, roughness: 0.30 });
  const gunAccMat = new THREE.MeshStandardMaterial({ color: 0x353b48, metalness: 0.65, roughness: 0.38 });
  const mFlashMat = new THREE.SpriteMaterial({ map: poolTex, color: lin(0xffb84a).multiplyScalar(4.0), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  function makeFallbackRifle() {
    const rg = new THREE.Group();
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.085, 0.34), gunMat); rec.position.set(0, 0.02, 0); rg.add(rec);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.36, 8).rotateX(Math.PI / 2), gunAccMat); bar.position.set(0, 0.032, 0.33); rg.add(bar);
    const stk = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.095, 0.22), gunMat); stk.position.set(0, 0.005, -0.26); rg.add(stk);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.16, 0.06), gunAccMat); mag.position.set(0, -0.085, 0.06); mag.rotation.x = 0.22; rg.add(mag);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.11, 0.048), gunMat); grip.position.set(0, -0.065, -0.09); grip.rotation.x = -0.26; rg.add(grip);
    const opt = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.045, 0.11), gunAccMat); opt.position.set(0, 0.082, -0.01); rg.add(opt);
    return rg;
  }
  function buildOfficerRifle() {
    const w = new THREE.Group();
    const mesh = OFF.rifleTpl ? OFF.rifleTpl.clone(true) : makeFallbackRifle();
    w.add(mesh);
    const gripR = new THREE.Object3D(); gripR.position.set(0, -0.048, -0.09); w.add(gripR);
    const gripL = new THREE.Object3D(); gripL.position.set(0, -0.015, 0.12); w.add(gripL);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.028, 0.48); w.add(muzzle);
    const flash = new THREE.Sprite(mFlashMat); flash.scale.set(0.32, 0.32, 1); flash.visible = false; flash.raycast = () => {};
    muzzle.add(flash);
    w.userData = { gripR, gripL, muzzle, flash };
    return w;
  }
  try {
    const ld = new THREE.GLTFLoader(); { const dl = new THREE.DRACOLoader(); dl.setDecoderPath('assets/vendor/three/draco/'); ld.setDRACOLoader(dl); }
    ld.load('assets/models/chars/swat.glb', gl => {
      const m = gl.scene; m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (o.material) { o.material.envMapIntensity = 0.6; } } });
      OFF.tpl = m; OFF.clips = {}; gl.animations.forEach(a => (OFF.clips[a.name.toLowerCase()] = a));
    }, undefined, () => {});
    ld.load('assets/models/weapons/rifle.glb', gl => {
      const rm = gl.scene;
      rm.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = true; o.frustumCulled = false;
        if (o.material) { o.material.envMapIntensity = 1.05; o.material.roughness = Math.min(0.55, o.material.roughness ?? 0.42); }
      });
      rm.scale.setScalar(1.06);
      rm.position.set(0, 0.015, 0.06);
      OFF.rifleTpl = rm;
      // Hot-upgrade any already-spawned officers onto the real 3D rifle GLB!
      for (const o of PO.foot) {
        if (!o.weapon || o.weapon._hasGLB) continue;
        while (o.weapon.children.length > 3) o.weapon.remove(o.weapon.children[0]);
        o.weapon.add(rm.clone(true));
        o.weapon._hasGLB = true;
      }
    }, undefined, () => {});
  } catch (e) {}
  const hitGeo = new THREE.BoxGeometry(0.62, 1.82, 0.42).translate(0, 0.91, 0), hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const _offV1 = new THREE.Vector3(), _offV2 = new THREE.Vector3(), _offV3 = new THREE.Vector3(), _offV4 = new THREE.Vector3();
  const _offUp = new THREE.Vector3(0, 1, 0), _offFwd = new THREE.Vector3(), _offR = new THREE.Vector3(), _offL = new THREE.Vector3();
  function makeOfficer(x, z, yaw) {
    const gy = typeof gY === 'function' ? gY(x, z) : 0;
    const g = new THREE.Group(); g.position.set(x, gy, z); g.rotation.y = yaw;
    const o = { g, hp: 100, dead: 0, panic: 0, flinch: 0, fallRoll: 0, ragdoll: false, vx: 0, vy: 0, vz: 0, spinX: 0, spinY: 0, spinZ: 0, cop: true, state: 'chase', fireT: rnd(0.6, 1.4), arrestT: 0, mixer: null, acts: {}, aimK: 0, flashT: 0, bones: null };
    if (OFF.tpl) {
      const m = cloneSkinned(OFF.tpl); m.rotation.y = Math.PI; g.add(m);
      o.mixer = new THREE.AnimationMixer(m);
      for (const k of ['idle', 'walk', 'run']) if (OFF.clips[k]) { const a = o.mixer.clipAction(OFF.clips[k]); a.play(); a.weight = k === 'idle' ? 1 : 0; o.acts[k] = a; }
      const b = n => m.getObjectByName('mixamorig:' + n) || m.getObjectByName('mixamorig' + n) || m.getObjectByName(n);
      o.bones = {
        hips: b('Hips'), spine: b('Spine2'), head: b('Head'),
        rArm: b('RightArm'), rFore: b('RightForeArm'), rHand: b('RightHand'),
        lArm: b('LeftArm'), lFore: b('LeftForeArm'), lHand: b('LeftHand')
      };
      o.arm = o.bones.rArm;
      o.spine = o.bones.spine;
    } else if (typeof human === 'function') {
      const h = human(0x1d2a44, 0x141a26, 0xc89a78, 0x1a120c); g.add(h); o.h = h;
    }
    const weapon = buildOfficerRifle();
    weapon._hasGLB = !!OFF.rifleTpl;
    weapon.position.set(-0.16, 1.24, 0.34);
    g.add(weapon);
    o.weapon = weapon;
    const hb = new THREE.Mesh(hitGeo, hitMat); g.add(hb);
    g.userData.kind = 'npc'; g.userData.npc = o;
    scene.add(g); targets.push(g);
    return o;
  }
  function blend(o, want, dt) {
    if (!o.mixer) return;
    for (const k in o.acts) { const a = o.acts[k]; a.weight += ((k === want ? 1 : 0) - a.weight) * Math.min(1, dt * 8); }
  }

  /* ---------- state ---------- */
  const P0 = {
    cars: [], foot: [], heli: null, blocks: [],
    seen: false, seenT: 0, unseenT: 0, lastX: 0, lastZ: 0, searchR: 0, evading: false,
    spawnT: 0, chatterT: 6, lastHeat: 0, shotsT: 0, prevAmmo: S.ammo, busy: false, copKills: 0,
    aggr: 'normal', decaySecs: null, heliRespawnT: 0
  };
  const PO = P0;
  window.VI_BLIPS = window.VI_BLIPS || [];
  window.VI_SEARCH = null;

  function setAggr(mode) { PO.aggr = mode === 'lethal' ? 'lethal' : 'normal'; }
  function setDecay(secs) { PO.decaySecs = secs > 0 ? secs : null; }
  function isLethal() { return PO.aggr === 'lethal' || (S.heat || 0) >= 5; }

  function raise(n, why) {
    const before = S.heat || 0;
    S.heat = clampN(Math.max(before, n), 0, 6);
    if (S.heat >= 5) { PO.aggr = 'lethal'; if (!PO.decaySecs) PO.decaySecs = 60; }
    if (S.heat !== before && typeof updateStars === 'function') updateStars();
    if (why && S.heat > before && window.__viHud) __viHud.say('Dispatch', why);
  }
  function bump(why) { raise(Math.min(6, (S.heat || 0) + 1), why); }

  /* ---------- spawn / despawn ---------- */
  function playerXZ() { const c = S.inCar; return c ? [c.g.position.x, c.g.position.z, c.vx || 0, c.vz || 0] : [S.pos.x, S.pos.z, S.vel.x, S.vel.z]; }
  function spawnPoint(minD, maxD) {
    const [px, pz] = playerXZ(), cdx = -Math.sin(S.yaw), cdz = -Math.cos(S.yaw);
    for (let tries = 0; tries < 40; tries++) {
      const alongX = Math.random() < 0.5;
      let x, z, yaw;
      if (alongX) { z = nearest(ZS, pz + rnd(-maxD, maxD)); x = clampN(px + rnd(-maxD, maxD), XMIN, XMAX); }
      else { x = XS[(Math.random() * XS.length) | 0]; z = clampN(pz + rnd(-maxD, maxD), ZMIN, ZMAX); }
      const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
      if (d < minD || d > maxD) continue;
      if ((dx * cdx + dz * cdz) / d > 0.35 && d < 160) continue; // avoid popping in on screen
      if (blockedSeg(x, z, x + 0.1, z + 0.1, 2)) continue;
      if (allCars.some(c => Math.hypot(c.g.position.x - x, c.g.position.z - z) < 7)) continue;
      yaw = alongX ? (dx > 0 ? -Math.PI / 2 : Math.PI / 2) : (dz > 0 ? Math.PI : 0);
      return [x, z, yaw];
    }
    return null;
  }
  function spawnCar(at) {
    if (typeof makeGLBCar !== 'function' || !CAR_TEMPLATE) return null;
    const p = at || spawnPoint(110, 190); if (!p) return null;
    const c = dressCop(makeGLBCar());
    c.g.position.set(p[0], 0, p[1]); c.g.rotation.y = p[2];
    c._seed = Math.random() * 600; c._lb.on = true;
    c.ai = { mode: 'route', stuckT: 0, revT: 0, think: 0, aimX: p[0], aimZ: p[1], deployed: false, shootT: rnd(1, 2), target: null, leaveT: 0 };
    D() && D().dress(c);
    PO.cars.push(c);
    return c;
  }
  function removeCar(c) {
    const i = allCars.indexOf(c); if (i >= 0) allCars.splice(i, 1);
    const t = targets.indexOf(c.g); if (t >= 0) targets.splice(t, 1);
    scene.remove(c.g);
    c.g.traverse(o => { if (o.isMesh && o.userData.viOwnGeo) o.geometry.dispose(); });
    PO.cars.splice(PO.cars.indexOf(c), 1);
  }
  function removeOfficer(o) {
    scene.remove(o.g); const t = targets.indexOf(o.g); if (t >= 0) targets.splice(t, 1);
    if (o.mixer) o.mixer.stopAllAction();
    PO.foot.splice(PO.foot.indexOf(o), 1);
  }

  /* ---------- AI driving ---------- */
  function routeAim(c, tx, tz) {
    const g = c.g, x = g.position.x, z = g.position.z;
    const rx = nearest(XS, x), rz = nearest(ZS, z);
    const onNS = Math.abs(x - rx) < Math.abs(z - rz);
    const tX = nearest(XS, tx), tZ = nearest(ZS, clampN(tz, ZMIN, ZMAX));
    let nx, nz, turnD;
    if (onNS) {
      // run along x = rx to the cross street nearest the target, then turn
      if (Math.abs(z - tZ) > 8) { nx = rx; nz = z + Math.sign(tZ - z) * Math.min(22, Math.abs(tZ - z)); turnD = Math.abs(tZ - z); }
      else { nx = x + Math.sign(tX - x || 1) * 22; nz = tZ; turnD = 999; }
      if (Math.abs(z - tZ) <= 8 && Math.abs(x - tX) < 8) { nx = tx; nz = tz; }
    } else {
      if (Math.abs(x - tX) > 8) { nz = rz; nx = x + Math.sign(tX - x) * Math.min(22, Math.abs(tX - x)); turnD = Math.abs(tX - x); }
      else { nz = z + Math.sign(tZ - z || 1) * 22; nx = tX; turnD = 999; }
      if (Math.abs(x - tX) <= 8 && Math.abs(z - tZ) < 8) { nx = tx; nz = tz; }
    }
    return [nx, nz, turnD];
  }
  function driveCop(c, dt, tx, tz, tvx, tvz, chase) {
    const ai = c.ai, g = c.g, ph = c._ph, x = g.position.x, z = g.position.z;
    const u = c.spd || 0, d = Math.hypot(tx - x, tz - z);
    ai.think -= dt;
    if (ai.think <= 0) {
      ai.think = 0.2;
      const lead = clampN(d / Math.max(10, Math.abs(u) + 6), 0, 1.4);
      const px = tx + tvx * lead, pz = tz + tvz * lead;
      ai.direct = d < 60 && losClear(x, z, px, pz) && !blockedSeg(x, z, px, pz, 1.1);
      if (ai.direct) { ai.aimX = px; ai.aimZ = pz; ai.turnD = 999; }
      else { const r = routeAim(c, tx, tz); ai.aimX = r[0]; ai.aimZ = r[1]; ai.turnD = r[2]; }
    }
    const heat = S.heat || 0;
    const vmax = chase ? 24 + heat * 3.2 : 15;
    let vt = vmax;
    if (!ai.direct && ai.turnD < 60) vt = Math.min(vt, Math.sqrt(13 * 13 + 2 * 8.5 * Math.max(0, ai.turnD - 7)));
    if (ai.direct && chase) vt = clampN(d * 0.9 + Math.hypot(tvx, tvz), 6, vmax + 6);
    if (ai.hold) vt = 0;
    const s = Math.sin(g.rotation.y), co = Math.cos(g.rotation.y);
    const ax = ai.aimX - x, az = ai.aimZ - z;
    let err = Math.atan2(ax, az) - g.rotation.y; err = Math.atan2(Math.sin(err), Math.cos(err));
    let throt = clampN((vt - u) * 0.3, -1, 1), steer = clampN(err * 2.1 - (ph ? ph.r * 0.22 : 0), -1, 1);
    if (Math.abs(err) > 1.6 && u < 6) throt = Math.min(throt, 0.5);
    // stuck → reverse out
    if (ai.revT > 0) { ai.revT -= dt; throt = -0.8; steer = -Math.sign(err || 1); }
    else if (Math.abs(u) < 1.2 && vt > 4 && !ai.hold) { ai.stuckT += dt; if (ai.stuckT > 1.8) { ai.revT = 1.1; ai.stuckT = 0; } }
    else ai.stuckT = 0;
    D().simulate(c, dt, { throt, steer, hb: ai.hold && Math.abs(u) > 2, nitro: false, assist: true });
    c.wheelSpinMeshes && c.wheelSpinMeshes.forEach(w => { w.rotation.x += (c.spinDir || 1) * (c.spd / 0.35) * dt; });
    return d;
  }

  /* ---------- gunfire ---------- */
  const tracerMat = new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending });
  const heliTracerMat = new THREE.LineBasicMaterial({ color: 0xff6b38, transparent: true, blending: THREE.AdditiveBlending });
  function copShot(fx, fy, fz, dist, moving, fromHeli) {
    const [px, pz] = playerXZ();
    const lethal = isLethal();
    const base = fromHeli ? (S.inCar ? 0.24 : 0.30) : (S.inCar ? 0.30 : (lethal ? 0.46 : 0.40));
    const pHit = clampN(base - dist * (fromHeli ? 0.0028 : 0.0055) - moving * 0.012, 0.04, 0.52);
    const hit = Math.random() < pHit;
    const spread = fromHeli ? 3.2 : 2.0;
    const ty = (S.inCar ? 0.9 : S.y + 1.2) + (hit ? 0 : rnd(-0.8, 1.4)), ex = px + (hit ? 0 : rnd(-spread, spread)), ez = pz + (hit ? 0 : rnd(-spread, spread));
    if (typeof tracers !== 'undefined') {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(fx, fy, fz), new THREE.Vector3(ex, ty, ez)]), (fromHeli ? heliTracerMat : tracerMat).clone());
      l.life = fromHeli ? 0.09 : 0.06; scene.add(l); tracers.push(l);
    }
    const dd = Math.hypot(fx - cam.position.x, fz - cam.position.z);
    if (typeof noise === 'function') {
      const v = clampN(1 - dd / (fromHeli ? 170 : 120), 0.08, 1);
      noise(fromHeli ? 0.22 : 0.16, fromHeli ? 1400 : 2600, (fromHeli ? 0.42 : 0.32) * v);
      noise(0.3, fromHeli ? 260 : 420, 0.28 * v);
    }
    if (!hit) { if (Math.random() < 0.35 && typeof noise === 'function') noise(0.05, 5200, 0.09, 'highpass'); return; }
    if (S.inCar) { D() && D().damage(S.inCar, fromHeli ? 6.5 : 4.2, ex, 0.8, ez, 0, 0); if (Math.random() < (fromHeli ? 0.45 : 0.35)) hurt(rnd(6, 9)); }
    else hurt(rnd(6, 9));
  }
  function hurt(n) {
    const ab = Math.min(S.armor, n * 0.6); S.armor -= ab; S.hp = Math.max(0, S.hp - (n - ab)); S.hurtCd = 3;
    if (typeof UI !== 'undefined' && UI.vig) { UI.vig.classList.add('hurt'); setTimeout(() => UI.vig.classList.remove('hurt'), 220); }
  }

  /* ---------- helicopter (Real AW101 NCPD GLB + Door Gunner) ---------- */
  const HELI_ASSET = { tpl: null, loading: false };
  function preloadHeli() {
    if (HELI_ASSET.tpl || HELI_ASSET.loading || typeof THREE.GLTFLoader === 'undefined') return;
    HELI_ASSET.loading = true;
    try {
      const ld = new THREE.GLTFLoader();
      if (THREE.DRACOLoader) {
        const dl = new THREE.DRACOLoader();
        dl.setDecoderPath('assets/vendor/three/draco/');
        ld.setDRACOLoader(dl);
      }
      ld.load('assets/models/heli.glb', gl => {
        const m = gl.scene;
        m.traverse(o => {
          if (o.isMesh) {
            o.castShadow = true;
            o.frustumCulled = false;
            if (o.material) {
              if (typeof CAR_ENV !== 'undefined' && CAR_ENV && !o.material.envMap) o.material.envMap = CAR_ENV;
              o.material.envMapIntensity = 1.65;
            }
          }
        });
        HELI_ASSET.tpl = m;
        HELI_ASSET.loading = false;
        // If a helicopter already spawned while loading, swap its model in seamlessly!
        if (PO.heli && !PO.heli.hasGLB) attachHeliGLB(PO.heli);
      }, undefined, () => { HELI_ASSET.loading = false; });
    } catch (e) { HELI_ASSET.loading = false; }
  }
  preloadHeli();

  function attachHeliGLB(h) {
    if (!HELI_ASSET.tpl || h.hasGLB) return;
    while (h.modelRoot.children.length) h.modelRoot.remove(h.modelRoot.children[0]);
    const inst = HELI_ASSET.tpl.clone(true);
    // Clone beacon materials so strobes don't mutate template
    h.beacons = [];
    inst.traverse(o => {
      if (o.isMesh && o.name && /Beacon/i.test(o.name)) {
        o.material = o.material.clone();
        h.beacons.push(o);
      }
    });
    h.modelRoot.add(inst);
    h.mainRotor = inst.getObjectByName('MainRotor') || null;
    h.tailRotor = inst.getObjectByName('TailRotor') || null;
    h.doorGunR = inst.getObjectByName('DoorGun_R') || null;
    h.doorGunL = inst.getObjectByName('DoorGun_L') || null;
    // Translucent rotor blur disc above MainRotor
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(7.2, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x7b889c, transparent: true, opacity: 0.11, depthWrite: false, side: THREE.DoubleSide })
    );
    if (h.mainRotor) { disc.position.copy(h.mainRotor.position); disc.position.y += 0.08; }
    else disc.position.set(0, 3.6, 0);
    h.modelRoot.add(disc);
    h.hasGLB = true;
  }

  // HUD lock-on warning badge for Air One door gunner telegraph
  const lockPill = document.createElement('div');
  lockPill.id = 'vi-heli-lock';
  lockPill.style.cssText = 'position:fixed;top:92px;left:50%;transform:translateX(-50%);z-index:44;pointer-events:none;display:none;padding:5px 14px;border-radius:3px;background:rgba(165,18,28,.88);border:1px solid rgba(255,120,90,.85);color:#fff;font:800 13px/1.2 "Barlow Condensed",Oswald,sans-serif;letter-spacing:2px;box-shadow:0 6px 20px rgba(0,0,0,.55)';
  lockPill.textContent = '⚠ AIR ONE SEARCHLIGHT LOCK — TAKE COVER';
  document.body.appendChild(lockPill);

  const CONE_NORM = lin(0xdfe8ff), CONE_LOCK = lin(0xff4a2a);
  const POOL_NORM = lin(0xeef3ff), POOL_LOCK = lin(0xff5232);
  const _heliGunPos = new THREE.Vector3();

  function makeHeli() {
    preloadHeli();
    const g = new THREE.Group();
    const modelRoot = new THREE.Group();
    g.add(modelRoot);

    // Light placeholder while GLB resolves (instant if already preloaded)
    const fallbackRotor = new THREE.Group();
    if (!HELI_ASSET.tpl) {
      const bm = new THREE.MeshStandardMaterial({ color: lin(0x14171e), metalness: 0.55, roughness: 0.32 });
      const fus = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 9.5), bm); fus.position.y = 1.6; modelRoot.add(fus);
      fallbackRotor.position.set(0, 3.1, 0);
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 12), bm);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(12, 0.04, 0.3), bm);
      fallbackRotor.add(b1, b2); modelRoot.add(fallbackRotor);
    }

    // Invisible shootable bounding hull for bullets / RPG raycasts
    const hitHull = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 3.6, 12.6).translate(0, 1.8, 0),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    g.add(hitHull);
    g.userData.kind = 'heli';

    // Volumetric searchlight cone + ground pool + PERMANENT pre-allocated SpotLight (zero shader recompile!)
    const coneGeo = new THREE.CylinderGeometry(0.22, 6.8, 1, 20, 1, true).translate(0, -0.5, 0);
    const coneMat = new THREE.MeshBasicMaterial({ color: CONE_NORM.clone(), transparent: true, opacity: 0.085, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    scene.add(cone);
    const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: POOL_NORM.clone(), transparent: true, opacity: 0.52, blending: THREE.AdditiveBlending, depthWrite: false });
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.scale.set(14, 1, 14); pool.renderOrder = 4; scene.add(pool);
    const spot = window.__viLights ? window.__viLights.heliSpot : new THREE.SpotLight(0xeef5ff, 3.2, 115, 0.24, 0.55, 1.1);
    const spotTarget = window.__viLights ? window.__viLights.heliTarget : new THREE.Object3D();
    if (!window.__viLights) { scene.add(spot, spotTarget); spot.target = spotTarget; }
    spot.intensity = 3.2;

    // Door gunner muzzle flash reuses permanent fxPoint light (never adds/removes PointLight from scene!)
    const muzzleFlash = window.__viLights ? window.__viLights.fxPoint : new THREE.PointLight(0xffaa44, 0, 18);
    if (!window.__viLights) g.add(muzzleFlash);
    muzzleFlash.intensity = 0;

    scene.add(g);
    if (typeof targets !== 'undefined') targets.push(g);
    const [px, pz] = playerXZ();
    g.position.set(px + 125, 48, pz + 125);
    const h = {
      g, modelRoot, hasGLB: false, mainRotor: fallbackRotor, tailRotor: null,
      beacons: [], doorGunR: null, doorGunL: null, muzzleFlash,
      cone, coneMat, pool, poolMat, spot, spotTarget,
      ang: Math.random() * 6.28, lx: px, lz: pz, t: 0,
      hp: 450, maxHp: 450, dying: false, crashVy: 0, crashSpin: 0,
      lockT: 0, burstCd: 0, burstLeft: 0, burstTick: 0, dustT: 0, smokeT: 0, warnBeepT: 0
    };
    g.userData.heli = h;
    if (HELI_ASSET.tpl) attachHeliGLB(h);
    return h;
  }

  function removeHeli() {
    const h = PO.heli; if (!h) return;
    if (typeof targets !== 'undefined') { const i = targets.indexOf(h.g); if (i >= 0) targets.splice(i, 1); }
    scene.remove(h.g, h.cone, h.pool);
    if (h.spot) { h.spot.intensity = 0; if (!window.__viLights) scene.remove(h.spot, h.spotTarget); }
    if (h.muzzleFlash) h.muzzleFlash.intensity = 0;
    lockPill.style.display = 'none';
    PO.heli = null;
  }

  function damageHeli(dmg, hitPos) {
    const h = PO.heli;
    if (!h || h.dying || h.leaving) return false;
    h.hp = Math.max(0, h.hp - dmg);
    const p = hitPos || h.g.position;
    if (D() && D().emit) {
      for (let i = 0; i < 6; i++) D().emit(D().fireMat, p.x + rnd(-1, 1), p.y + rnd(-0.5, 1), p.z + rnd(-1, 1), rnd(-4, 4), rnd(1, 5), rnd(-4, 4), 0.9, 0.35, 1.0);
    }
    if (h.hp <= 0) {
      h.dying = true;
      h.crashVy = -2;
      h.crashSpin = 4.2;
      h.cone.visible = h.pool.visible = false;
      h.spot.intensity = 0;
      lockPill.style.display = 'none';
      if (window.__viHud) __viHud.say('Air One', 'Mayday! Mayday! Tail rotor hit — Air One going down!');
      if (typeof pushFeed === 'function') pushFeed('🚁 AIR ONE SHOT DOWN', 1000, true);
      S.score += 1000;
      if (typeof UI !== 'undefined' && UI.score) UI.score.textContent = S.score.toLocaleString();
      PO.heliRespawnT = 28;
    }
    return true;
  }

  /* ---------- roadblock ---------- */
  function spawnRoadblock(forceOnFoot) {
    if (PO.blocks.length) return;
    if (!S.inCar && !forceOnFoot) return;
    let px, pz, s, co;
    if (S.inCar) {
      const c = S.inCar; s = Math.sin(c.g.rotation.y); co = Math.cos(c.g.rotation.y);
      px = c.g.position.x; pz = c.g.position.z;
    } else {
      s = -Math.sin(S.yaw); co = -Math.cos(S.yaw);
      px = S.pos.x; pz = S.pos.z;
    }
    const alongZ = Math.abs(co) > Math.abs(s), dir = (alongZ ? Math.sign(co) : Math.sign(s)) || 1;
    const ahead = S.inCar ? 150 : 68;
    let bx, bz;
    if (alongZ) { bx = nearest(XS, px); bz = nearest(ZS, pz + dir * ahead); if ((bz - pz) * dir < 42) bz += dir * P; bz -= dir * 20; }
    else { bz = nearest(ZS, pz); bx = nearest(XS, px + dir * ahead); if ((bx - px) * dir < 42) bx += dir * P; bx -= dir * 20; }
    if (bz > ZMAX || bz < ZMIN || bx < XMIN || bx > XMAX) return;
    const blk = [];
    for (const k of [-1, 1]) {
      const x = alongZ ? bx + k * 3.2 : bx, z = alongZ ? bz : bz + k * 3.2;
      const yaw = alongZ ? (k > 0 ? Math.PI / 2 - 0.35 : -Math.PI / 2 + 0.35) : (k > 0 ? 0.35 : Math.PI - 0.35);
      const cc = spawnCar([x, z, yaw]); if (!cc) continue;
      cc.ai.mode = 'block'; cc.ai.hold = true; blk.push(cc);
      PO.foot.length < 10 && PO.foot.push(makeOfficer(x - (alongZ ? 0 : 2.5) * dir, z - (alongZ ? 2.5 : 0) * dir, Math.atan2(px - x, pz - z)));
    }
    PO.blocks = blk;
    if (window.__viHud) __viHud.say('Dispatch', 'Tactical roadblock established ahead. Units hold the perimeter.');
  }

  /* ---------- sirens ---------- */
  let sir = null;
  function sirenInit() {
    if (sir || typeof ac !== 'function' || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return sir;
    try {
      const a = ac(), o = a.createOscillator(), o2 = a.createOscillator(), f = a.createBiquadFilter(), gn = a.createGain(), pan = a.createStereoPanner ? a.createStereoPanner() : null;
      o.type = 'sawtooth'; o2.type = 'square'; f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.9; gn.gain.value = 0;
      const g2 = a.createGain(); g2.gain.value = 0.35; o2.connect(g2); g2.connect(f); o.connect(f); f.connect(gn);
      if (pan) { gn.connect(pan); pan.connect(a.destination); } else gn.connect(a.destination);
      o.start(); o2.start();
      // rotor thump
      const ro = a.createOscillator(), rf = a.createBiquadFilter(), rg = a.createGain(); ro.type = 'square'; ro.frequency.value = 17; rf.type = 'lowpass'; rf.frequency.value = 160; rg.gain.value = 0;
      ro.connect(rf); rf.connect(rg); rg.connect(a.destination); ro.start();
      sir = { a, o, o2, gn, pan, rg };
    } catch (e) { sir = null; }
    return sir;
  }
  function sirenUpdate(t) {
    const s = sirenInit(); if (!s) return;
    const now = s.a.currentTime, live = on && !hudState().menuOpen;
    let best = null, bd = 1e9;
    for (const c of PO.cars) { if (!c._lb.on) continue; const d = Math.hypot(c.g.position.x - cam.position.x, c.g.position.z - cam.position.z); if (d < bd) { bd = d; best = c; } }
    const vol = live && best ? clampN(1 / (1 + bd / 22), 0, 1) * 0.11 : 0;
    s.gn.gain.setTargetAtTime(vol, now, 0.08);
    if (best && live) {
      const yelp = bd < 35, per = yelp ? 0.32 : 3.6, ph = ((t + best._seed) % per) / per;
      const tri = ph < 0.5 ? ph * 2 : 2 - ph * 2;
      let f = 640 + tri * 820;
      // doppler
      const dx = best.g.position.x - cam.position.x, dz = best.g.position.z - cam.position.z, dl = Math.max(1, Math.hypot(dx, dz));
      const pv = S.inCar ? [S.inCar.vx, S.inCar.vz] : [S.vel.x, S.vel.z];
      const vr = ((best.vx - pv[0]) * dx + (best.vz - pv[1]) * dz) / dl;
      f *= 343 / (343 + clampN(vr, -60, 60));
      s.o.frequency.setTargetAtTime(f, now, 0.02); s.o2.frequency.setTargetAtTime(f * 0.5, now, 0.02);
      if (s.pan) { const rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw); s.pan.pan.setTargetAtTime(clampN((dx * rx + dz * rz) / dl, -0.85, 0.85), now, 0.05); }
    }
    const h = PO.heli, hv = live && h ? clampN(1 / (1 + Math.hypot(h.g.position.x - cam.position.x, h.g.position.y - cam.position.y, h.g.position.z - cam.position.z) / 30), 0, 1) * 0.16 : 0;
    s.rg.gain.setTargetAtTime(hv, now, 0.2);
  }

  /* ---------- dispatch chatter ---------- */
  function heading(vx, vz) { if (Math.hypot(vx, vz) < 2) return 'on foot'; const a = Math.atan2(vx, -vz); const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']; return 'heading ' + dirs[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8]; }
  function chatter() {
    if (!window.__viHud) return;
    const [px, pz, vx, vz] = playerXZ();
    const where = (getDistrictName(px, pz).split('//')[1] || getDistrictName(px, pz)).trim().toLowerCase().replace(/\b\w/g, m => m.toUpperCase());
    const veh = S.inCar ? (S.inCar === heroCar ? 'a red Ferrari' : 'a stolen ' + ((S.inCar.spec.paint || '').toLowerCase() || 'sedan')) : '';
    const L = PO.seen
      ? [`Suspect ${heading(vx, vz)} on ${where}${veh ? ' in ' + veh : ''}.`, `Visual on the suspect near ${where}. All units converge.`, `Unit 12 in pursuit, ${where}. Requesting backup.`, S.heat >= 3 ? 'Air One overhead, we have eyes on the suspect.' : `Suspect is armed. Use caution near ${where}.`]
      : [`We lost visual near ${where}. Search the area.`, 'All units, suspect last seen in the highlighted area.', 'Check the alleys. Suspect cannot have gone far.'];
    __viHud.say('Dispatch', L[(Math.random() * L.length) | 0]);
  }

  /* ---------- EXACT GTA VI TWO-PHASE SLOW-MOTION WASTED / BUSTED SCREEN ---------- */
  // Uses the exact loaded 'Pricedown' GTA typeface (from css/vi-hud.css) in bold lowercase:
  //   Phase 1 (0.0 -> 2.4 s): 0.18x slow-motion crimson monochromatic duotone + pure WHITE 'wasted'
  //   Phase 2 (2.4 -> 4.6 s): subtle fade to pure jet black (#000) while 'wasted' transitions to RED (#d62834)
  //   Phase 3 (4.6 -> 5.5 s): clean respawn outside nearest hospital / NCPD precinct + fade back in
  const css = document.createElement('style');
  css.textContent = `
  #vi-fate-tint{position:fixed;inset:0;z-index:58;pointer-events:none;opacity:0;transition:opacity .45s ease}
  #vi-fate-tint.wasted{background:linear-gradient(180deg,rgba(165,8,20,.62) 0%,rgba(198,10,26,.76) 55%,rgba(90,2,10,.88) 100%);mix-blend-mode:multiply}
  #vi-fate-tint.busted{background:linear-gradient(180deg,rgba(12,48,125,.60) 0%,rgba(18,74,175,.74) 55%,rgba(6,20,58,.88) 100%);mix-blend-mode:multiply}
  #vi-fate-vig{position:fixed;inset:0;z-index:59;pointer-events:none;opacity:0;transition:opacity .45s ease;
    background:radial-gradient(ellipse at center,rgba(180,10,24,.10) 24%,rgba(115,4,14,.58) 76%,rgba(24,0,4,.92) 100%)}
  #vi-fate-vig.busted{background:radial-gradient(ellipse at center,rgba(16,60,150,.10) 24%,rgba(8,32,96,.58) 76%,rgba(2,8,28,.92) 100%)}
  #vi-fate-flash{position:fixed;inset:0;z-index:60;pointer-events:none;opacity:0;background:rgba(255,220,220,.85)}
  #vi-fate-black{position:fixed;inset:0;z-index:61;pointer-events:none;opacity:0;background:#000}
  #vi-fate{position:fixed;inset:0;z-index:62;display:none;align-items:center;justify-content:center;flex-direction:column;pointer-events:none}
  #vi-fate.show{display:flex}
  #vi-fate .vi-fword{font:400 clamp(92px,13.5vw,196px)/0.85 'Pricedown',Impact,sans-serif;text-transform:lowercase;
    letter-spacing:-1px;color:#ffffff;user-select:none;
    text-shadow:0 6px 26px rgba(0,0,0,.46);transform:scale(1.04);opacity:0;
    transition:color .95s cubic-bezier(.3,0,.2,1),text-shadow .95s ease,transform .65s cubic-bezier(.16,1,.3,1),opacity .35s ease}
  #vi-fate.phase1 .vi-fword{opacity:1;transform:scale(1)}
  #vi-fate.phase2.wasted .vi-fword{color:#d42632;text-shadow:none;opacity:1;transform:scale(1)}
  #vi-fate.phase2.busted .vi-fword{color:#3b82f6;text-shadow:none;opacity:1;transform:scale(1)}
  #vi-fate.fadeout .vi-fword{opacity:0 !important;transition:opacity .38s ease !important}
  body.vi-fate #gl{filter:grayscale(1) contrast(1.32) brightness(.78);transition:filter .55s ease}
  body.vi-fate #vi-hud,body.vi-fate #reticle,body.vi-fate #vi-wave9,body.vi-fate #vi-heli-lock,body.vi-fate #vi-lockbox,body.vi-fate #scope-overlay,body.vi-fate #vx-radio,body.vi-fate #vx-veh,body.vi-fate #vx-phone,body.vi-fate #vx-bonus,body.vi-fate #vx-speed,body.vi-fate .vx-hud{opacity:0 !important;transition:opacity .25s ease}`;
  document.head.appendChild(css);

  const fateTint = document.createElement('div'); fateTint.id = 'vi-fate-tint'; document.body.appendChild(fateTint);
  const fateVig = document.createElement('div'); fateVig.id = 'vi-fate-vig'; document.body.appendChild(fateVig);
  const fateFlash = document.createElement('div'); fateFlash.id = 'vi-fate-flash'; document.body.appendChild(fateFlash);
  const fateBlack = document.createElement('div'); fateBlack.id = 'vi-fate-black'; document.body.appendChild(fateBlack);
  const fate = document.createElement('div'); fate.id = 'vi-fate'; document.body.appendChild(fate);

  const RESPAWN = { hospital: [[-38, -60], [114, 38], [-190, 114]], station: [[38, -152], [-114, 38], [190, -38]] };
  let fateElapsed = 0, fateKind = null, fateFee = 0, fatePhase = 0, fateRespawned = false, fateCamInit = null;

  function playFateAudio(kind) {
    if (typeof ac !== 'function') return;
    try {
      const a = ac(), now = a.currentTime;
      // Iconic GTA deep sub-bass impact drop + dark resonant swell
      const sub = a.createOscillator(), subG = a.createGain();
      sub.type = 'sine'; sub.frequency.setValueAtTime(kind === 'wasted' ? 68 : 110, now);
      sub.frequency.exponentialRampToValueAtTime(24, now + 1.45);
      subG.gain.setValueAtTime(0.36, now); subG.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
      sub.connect(subG); subG.connect(a.destination); sub.start(now); sub.stop(now + 1.9);

      // Muffled dark brass/synth chord wash
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(520, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + 2.6);
      const padG = a.createGain(); padG.gain.setValueAtTime(0.001, now);
      padG.gain.linearRampToValueAtTime(0.14, now + 0.18);
      padG.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
      lp.connect(padG); padG.connect(a.destination);
      const freqs = kind === 'wasted' ? [110, 130.8, 164.8] : [146.8, 174.6, 220];
      for (const f of freqs) {
        const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, now);
        o.frequency.linearRampToValueAtTime(f * 0.94, now + 2.8);
        o.connect(lp); o.start(now); o.stop(now + 3.3);
      }
      // Subtle muffled heartbeat double-thump during slow-mo
      setTimeout(() => { try { tone(52, 0.22, 0.18, 'sine', 34); setTimeout(() => tone(46, 0.28, 0.14, 'sine', 28), 240); } catch (e) {} }, 650);
    } catch (e) {}
  }

  function doFate(kind) {
    if (fateKind) return;
    fateKind = kind; fateElapsed = 0; fatePhase = 1; fateRespawned = false;
    fateFee = kind === 'wasted' ? 500 : 750 + 250 * (S.heat || 0);
    window.__viFateActive = true;
    S.fire = false; S.rmb = false;
    if (window.__viWeapons && __viWeapons.closeWheel) __viWeapons.closeWheel(false);

    // Capture death camera origin for dramatic slow-mo Dutch-tilt pull-back
    const [px, pz] = playerXZ();
    fateCamInit = {
      px, py: S.inCar ? 1.1 : (S.y + 0.45), pz,
      yaw: S.yaw, dist: S.inCar ? 5.2 : 3.4, rollSign: Math.random() < 0.5 ? 1 : -1
    };

    fate.innerHTML = `<div class="vi-fword">${kind === 'wasted' ? 'wasted' : 'busted'}</div>`;
    fate.className = 'show ' + kind;
    fateTint.className = kind; fateVig.className = kind;
    fateTint.style.opacity = '1'; fateVig.style.opacity = '1';
    fateBlack.style.opacity = '0';
    fateFlash.style.opacity = '0.82';
    document.body.classList.add('vi-fate');
    window.__viTimeScale = 0.14; // immediate deep bullet-time kick!
    playFateAudio(kind);
  }

  function stepFate(rawDt) {
    if (!fateKind) return;
    fateElapsed += rawDt;

    // Brief stark impact flash decay (0.0 -> 0.30 s)
    if (fateElapsed < 0.36) {
      fateFlash.style.opacity = String(Math.max(0, 0.82 * (1 - fateElapsed / 0.30)));
    } else {
      fateFlash.style.opacity = '0';
    }

    // Phase 1 (0.0 -> 3.0 s): ULTRA SLOW-MOTION (0.14 -> 0.055x bullet-time!) + crimson duotone + pure WHITE 'wasted'
    if (fateElapsed >= 0.22 && !fate.classList.contains('phase1')) {
      fate.classList.add('phase1');
    }
    if (fateElapsed < 3.0) {
      // Smoothly ramp deeper into haunting ~0.055x ultra-slow-motion (18x slower than real time!)
      const k = clampN(fateElapsed / 1.4, 0, 1);
      window.__viTimeScale = 0.14 - 0.085 * k;
    }

    // Dramatic slow-mo camera push-out + subtle Dutch roll tilt (4.2 deg) watching fallen character
    if (fateCamInit && !fateRespawned) {
      const p = clampN(fateElapsed / 3.8, 0, 1);
      const [px, pz] = playerXZ();
      const tx = fateCamInit.px + (px - fateCamInit.px) * 0.5;
      const tz = fateCamInit.pz + (pz - fateCamInit.pz) * 0.5;
      const ty = S.inCar ? 0.95 : ((typeof gY === 'function' ? gY(tx, tz) : 0) + 0.35);
      const ang = fateCamInit.yaw + p * 0.44 * fateCamInit.rollSign;
      const dist = fateCamInit.dist + p * 2.9;
      const h = (S.inCar ? 1.85 : 1.50) + p * 1.65;
      cam.position.set(tx + Math.sin(ang) * dist, ty + h, tz + Math.cos(ang) * dist);
      cam.lookAt(tx, ty, tz);
      cam.rotateZ(0.072 * fateCamInit.rollSign * clampN(fateElapsed / 1.0, 0, 1));
    }

    // Phase 2a (3.0 -> 4.0 s): Subtle fade to pure jet black (#000) while 'wasted' transitions White -> Red (#d42632)
    if (fateElapsed >= 3.0 && fatePhase < 2) {
      fatePhase = 2;
      fate.classList.add('phase2');
    }
    if (fateElapsed >= 3.0 && fateElapsed < 5.45) {
      const k = clampN((fateElapsed - 3.0) / 1.0, 0, 1);
      const smooth = k * k * (3 - 2 * k);
      fateBlack.style.opacity = smooth.toFixed(3);
      window.__viTimeScale = Math.max(0.03, 0.055 * (1 - smooth * 0.45));
    }

    // Phase 2c (4.95 -> 5.40 s): Fade 'wasted' COMPLETELY OUT while screen is STILL 100% solid black (zero overlap with respawn!)
    if (fateElapsed >= 4.95 && !fate.classList.contains('fadeout')) {
      fate.classList.add('fadeout');
    }

    // Phase 3 (5.45 s): Behind 100% solid black (with 'wasted' already invisible), cleanly respawn outside hospital / station
    if (fateElapsed >= 5.45 && !fateRespawned) {
      fateRespawned = true;
      fate.className = '';
      fate.innerHTML = '';
      finishFateRespawn();
    }
    if (fateElapsed >= 5.45) {
      const fk = clampN((fateElapsed - 5.52) / 0.72, 0, 1);
      fateBlack.style.opacity = (1 - fk).toFixed(3);
      fateTint.style.opacity = '0';
      fateVig.style.opacity = '0';
      if (fateElapsed >= 6.30) {
        const doneKind = fateKind, doneFee = fateFee;
        fate.className = ''; fateTint.className = ''; fateVig.className = '';
        fateBlack.style.opacity = '0';
        fateKind = null; fatePhase = 0; fateCamInit = null;
        window.__viFateActive = false;
        // Show ONE single clean location banner AFTER black curtain has lifted (zero text overlap!)
        if (window.__viHud && __viHud.banner) {
          __viHud.banner(doneKind === 'wasted' ? 'NEON COAST GENERAL' : 'NCPD PRECINCT', doneKind === 'wasted' ? `Medical bill · -$${doneFee}` : `Bail & fines · -$${doneFee}`);
        }
        // Trigger clean auto-save right after hospital/station respawn
        if (window.__viSave && __viSave.save) __viSave.save('auto', true);
      }
    }
  }

  function finishFateRespawn() {
    const kind = fateKind;
    const list = RESPAWN[kind === 'wasted' ? 'hospital' : 'station'];
    const [px, pz] = playerXZ(); let best = list[0];
    for (const p of list) if (Math.hypot(p[0] - px, p[1] - pz) < Math.hypot(best[0] - px, best[1] - pz)) best = p;
    if (S.inCar && S.carState === 'driving') { const wasMap = S.mapOpen; S.mapOpen = false; tryToggleVehicle(); S.mapOpen = wasMap; }
    if (S.inCar) { S.inCar = null; S.carState = 'foot'; scene.add(pl); }
    const rx = best[0] + 8.5, rz = best[1] + 8.5;
    const ry = typeof gY === 'function' ? gY(rx, rz) : 0;
    S.pos.set(rx, ry, rz); S.y = ry; S.vy = 0; S.vel.set(0, 0, 0); S.ground = true;
    pl.position.set(rx, ry, rz); pl.rotation.set(0, S.face || 0, 0);
    S.hp = 100; S.armor = Math.max(0, S.armor * 0.5); S.heat = 0;
    gun.visible = true;
    window.__viTimeScale = 1.0;
    cam.rotation.z = 0;
    if (typeof updateStars === 'function') updateStars();
    if (kind === 'busted') { S.ammo = Math.min(S.ammo, 30); S.res = 0; if (typeof updAmmoUI === 'function') updAmmoUI(); }
    if (window.__viChar && __viChar.resetAfterRespawn) __viChar.resetAfterRespawn();
    // Deduct cash silently (no #vx-bonus center popup colliding with the hospital banner!)
    if (window.__viceGame && __viceGame.pay) __viceGame.pay(-fateFee);
    clearAll();
    document.body.classList.remove('vi-fate');
  }
  function clearAll() {
    while (PO.cars.length) removeCar(PO.cars[0]);
    while (PO.foot.length) removeOfficer(PO.foot[0]);
    removeHeli(); PO.blocks = []; PO.seen = false; PO.evading = false; window.VI_SEARCH = null;
    PO.aggr = 'normal'; PO.decaySecs = null; PO.heliRespawnT = 0;
    if (window.__viWanted && __viWanted.reset) __viWanted.reset();
  }

  /* ---------- crime detection ---------- */
  // bullets that hit cars damage them (shoot() only puts decals on cars)
  if (typeof shoot === 'function') {
    const orig = shoot;
    try {
      // eslint-disable-next-line no-global-assign
      shoot = function () {
        const before = S.ammo, nTr = tracers.length;
        orig.apply(this, arguments);
        if (window.__viWeapons) return;
        if (S.ammo >= before) return;
        PO.shotsT = 1.2;
        const tr = tracers[tracers.length - 1];
        if (tracers.length > nTr && tr && tr.geometry) {
          const p = tr.geometry.attributes.position, ex = p.getX(1), ey = p.getY(1), ez = p.getZ(1);
          for (const c of allCars) {
            const d = Math.hypot(c.g.position.x - ex, c.g.position.z - ez);
            if (d < 2.6 && ey < 1.6) { D() && D().damage(c, 4.6, ex, ey, ez, 0, 0); if (c.isPolice) raise(Math.max(2, S.heat || 0), 'Shots fired at an officer!'); break; }
          }
        }
      };
    } catch (e) {}
  }

  const spawnQueue = [];
  let spawnDrainT = 0;
  function queueSpawn(kind, arg) { spawnQueue.push([kind, arg]); }
  function drainSpawnQueue(dt) {
    if (!spawnQueue.length) return;
    spawnDrainT -= dt;
    if (spawnDrainT > 0) return;
    spawnDrainT = 0.22; // max 1 police spawn per 220ms -> ZERO multi-car burst stall!
    const [kind, arg] = spawnQueue.shift();
    if (kind === 'car') spawnCar(arg);
    else if (kind === 'roadblock') spawnRoadblock(arg);
  }

  /* ---------- main tick ---------- */
  const prev = window.__viceTick;
  let t = 0;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try { tick(dt); } catch (e) { console.warn('vi-police', e); }
  };
  function tick(dt) {
    t += dt;
    const rawDt = window.__viRawDt || dt;
    S.heatDecay = 999; // this module owns star loss
    if (fateKind) { stepFate(rawDt); }
    else if (S.hp <= 0 && hudState().started) doFate('wasted');
    drainSpawnQueue(rawDt);
    const heat = S.heat || 0;
    const [px, pz, pvx, pvz] = playerXZ();
    const pSpd = Math.hypot(pvx, pvz);
    PO.shotsT -= dt;

    // crimes witnessed by police
    if (PO.shotsT > 0 && heat === 0) {
      for (const c of PO.cars) if (Math.hypot(c.g.position.x - px, c.g.position.z - pz) < 60) { raise(1, 'Shots fired! Officer requesting assistance.'); break; }
    }

    // spawn pursuit units
    const want = [0, 2, 3, 4, 5, 6, 7][heat];
    const chasing = PO.cars.filter(c => c.ai.mode !== 'block' && !(c._ph && c._ph.dead));
    PO.spawnT -= dt;
    if (PO.heliRespawnT > 0) PO.heliRespawnT -= dt;
    if (heat > 0 && chasing.length < want && PO.spawnT <= 0 && !fateKind) { spawnCar(); PO.spawnT = rnd(2.5, 5) / Math.max(1, heat * 0.6); }
    if (heat >= 3 && !PO.heli && PO.heliRespawnT <= 0 && !fateKind) { PO.heli = makeHeli(); if (window.__viHud) __viHud.say('Air One', heat >= 5 ? 'Air One on station. Door gunner hot — lighting up suspect.' : 'Air One en route. Lighting up the area.'); }
    if (heat < 3 && PO.heli && !PO.heli.dying) { PO.heli.leaving = true; }
    if (heat >= 4 && !PO.blocks.length && Math.random() < dt * 0.06) spawnRoadblock(heat >= 5);

    // perception
    let seenNow = false;
    for (const c of PO.cars) {
      if (c._ph && c._ph.dead) continue;
      const d = Math.hypot(c.g.position.x - px, c.g.position.z - pz);
      if (d < 75 && losClear(c.g.position.x, c.g.position.z, px, pz)) { seenNow = true; break; }
    }
    if (!seenNow) for (const o of PO.foot) { if (o.dead) continue; const d = Math.hypot(o.g.position.x - px, o.g.position.z - pz); if (d < 55 && losClear(o.g.position.x, o.g.position.z, px, pz)) { seenNow = true; break; } }
    if (!seenNow && PO.heli && !PO.heli.leaving && !PO.heli.dying) { const h = PO.heli.g.position; if (Math.hypot(h.x - px, h.z - pz) < 46 && !S.insideBld) seenNow = true; }
    if (heat > 0) {
      if (seenNow) {
        PO.seen = true; PO.unseenT = 0; PO.lastX = px; PO.lastZ = pz; PO.evading = false; window.VI_SEARCH = null;
      } else {
        PO.unseenT += dt;
        if (PO.unseenT > 1.5) {
          if (!PO.evading) { PO.evading = true; PO.searchR = 70 + heat * 28; PO.seen = false; }
          window.VI_SEARCH = { x: PO.lastX, z: PO.lastZ, r: PO.searchR };
          const outside = Math.hypot(px - PO.lastX, pz - PO.lastZ) > PO.searchR;
          const decayTarget = PO.decaySecs || (isLethal() ? 60 : (10 + heat * 3));
          // In lethal / mass-kill mode: heat decays strictly after 60 s unseen; normal mode rewards leaving search circle
          PO.evadeT = isLethal() ? PO.unseenT : (PO.evadeT || 0) + (outside ? dt : dt * 0.25);
          if (PO.evadeT >= decayTarget) {
            S.heat = 0; if (typeof updateStars === 'function') updateStars();
            if (window.__viHud) { __viHud.say('Dispatch', 'All units, suspect is gone. Resume patrol.'); __viHud.banner && __viHud.banner('LOST THE COPS', 'Wanted level cleared'); }
            PO.evadeT = 0; PO.unseenT = 0; window.VI_SEARCH = null; PO.evading = false;
            PO.aggr = 'normal'; PO.decaySecs = null;
          }
        }
      }
      if (seenNow) PO.evadeT = 0;
      PO.chatterT -= dt; if (PO.chatterT <= 0) { chatter(); PO.chatterT = rnd(11, 18); }
    } else { window.VI_SEARCH = null; PO.evading = false; PO.evadeT = 0; PO.aggr = 'normal'; PO.decaySecs = null; }
    if (heat !== PO.lastHeat) { if (heat > PO.lastHeat && heat > 0) { PO.unseenT = 0; PO.lastX = px; PO.lastZ = pz; } PO.lastHeat = heat; }
    // stars flash while evading
    const stars = document.getElementById('vi-stars'); if (stars) stars.classList.toggle('evade', PO.evading && heat > 0);

    // drive the cars
    const tgtX = PO.evading ? PO.lastX : px, tgtZ = PO.evading ? PO.lastZ : pz;
    for (let i = PO.cars.length - 1; i >= 0; i--) {
      const c = PO.cars[i], ai = c.ai, ph = c._ph;
      const dCam = Math.hypot(c.g.position.x - cam.position.x, c.g.position.z - cam.position.z);
      if (ph && ph.dead) { ai.leaveT += dt; c._lb.on = false; flashBar(c, t); if (ai.leaveT > 40 && dCam > 120) removeCar(c); continue; }
      if (heat === 0 || fateKind) {
        // give up: cruise away and despawn out of view
        c._lb.on = false; ai.leaveT += dt; ai.hold = false;
        if (!ai.away) ai.away = [c.g.position.x + (c.g.position.x - px), c.g.position.z + (c.g.position.z - pz)];
        driveCop(c, dt, ai.away[0], ai.away[1], 0, 0, false);
        if ((ai.leaveT > 5 && dCam > 110) || ai.leaveT > 30) removeCar(c);
        flashBar(c, t); continue;
      }
      c._lb.on = true; ai.away = null; ai.leaveT = 0;
      if (ai.mode === 'block') {
        D().simulate(c, dt, { throt: 0, steer: 0, hb: true, nitro: false });
        if (Math.hypot(c.g.position.x - px, c.g.position.z - pz) > 260) { removeCar(c); PO.blocks = PO.blocks.filter(b => b !== c); }
        flashBar(c, t); continue;
      }
      // search pattern while evading: sweep random points inside the circle
      let tx = tgtX, tz = tgtZ, tvx = PO.evading ? 0 : pvx, tvz = PO.evading ? 0 : pvz;
      if (PO.evading) {
        if (!ai.sp || Math.hypot(c.g.position.x - ai.sp[0], c.g.position.z - ai.sp[1]) < 14) { const a = Math.random() * 6.28, r = Math.random() * PO.searchR; ai.sp = [PO.lastX + Math.cos(a) * r, PO.lastZ + Math.sin(a) * r]; }
        tx = ai.sp[0]; tz = ai.sp[1];
      }
      // deploy officers when stopped close to an on-foot / stopped player
      const dP = Math.hypot(c.g.position.x - px, c.g.position.z - pz);
      ai.hold = !PO.evading && dP < 16 && (pSpd < 4 || !S.inCar) && heat > 0;
      if (ai.hold && !ai.deployed && Math.abs(c.spd) < 2.5 && PO.foot.length < 8) {
        ai.deployed = true;
        const s = Math.sin(c.g.rotation.y), co = Math.cos(c.g.rotation.y);
        for (const side of [1, -1]) PO.foot.push(makeOfficer(c.g.position.x + co * 1.9 * side, c.g.position.z - s * 1.9 * side, c.g.rotation.y));
        if (typeof SFX !== 'undefined') SFX.carDoor(true);
      }
      if (!ai.hold && dP > 45) ai.deployed = false;
      driveCop(c, dt, tx, tz, tvx, tvz, true);
      // drive-by fire at 3+ stars
      if (heat >= 3 && !PO.evading && dP < 38) {
        ai.shootT -= dt;
        if (ai.shootT <= 0 && losClear(c.g.position.x, c.g.position.z, px, pz)) { ai.shootT = rnd(0.5, 1.1); copShot(c.g.position.x, 1.2, c.g.position.z, dP, pSpd); }
      }
      // ramming a cop raises heat
      if (S.inCar && dP < 4.6 && Math.hypot(S.inCar.vx - c.vx, S.inCar.vz - c.vz) > 9 && heat < 2 && !ai.rammed) { ai.rammed = true; raise(2, 'Suspect rammed a patrol car!'); }
      flashBar(c, t);
      if (dCam > 420) removeCar(c);
    }

    // officers on foot
    let arrestHold = false;
    for (let i = PO.foot.length - 1; i >= 0; i--) {
      const o = PO.foot[i], g = o.g;
      if (o.mixer) o.mixer.update(dt);
      if (o.dead) {
        if (o.weapon && o.weapon.userData.flash) o.weapon.userData.flash.visible = false;
        if (!o.counted) { o.counted = true; PO.copKills++; bump('Officer down! Officer down!'); }
        o.dead += dt;
        g.rotation.x += (-1.5 - g.rotation.x) * Math.min(1, dt * 7);
        g.position.y = Math.max(0.15, g.position.y + (o.vy -= 18 * dt) * dt);
        g.position.x += o.vx * dt; g.position.z += o.vz * dt; o.vx *= 0.9; o.vz *= 0.9;
        if (o.mixer) blend(o, 'idle', dt);
        if (o.dead > 14) removeOfficer(o);
        continue;
      }
      const dx = px - g.position.x, dz = pz - g.position.z, d = Math.hypot(dx, dz);
      // run-over by the player car
      if (S.inCar && d < 2.0 && Math.hypot(S.inCar.vx, S.inCar.vz) > 4) {
        o.dead = 0.001; o.hp = 0; const v = Math.hypot(S.inCar.vx, S.inCar.vz); o.vx = S.inCar.vx * 0.8; o.vz = S.inCar.vz * 0.8; o.vy = 3 + v * 0.2;
        if (typeof SFX !== 'undefined') SFX.land();
        S.kills++; continue;
      }
      if (heat === 0 || fateKind) { // walk back and fade out
        o.leaveT = (o.leaveT || 0) + dt; if (o.leaveT > 6) removeOfficer(o); blend(o, 'walk', dt); continue;
      }
      const tx = PO.evading ? PO.lastX : px, tz = PO.evading ? PO.lastZ : pz;
      const ex = tx - g.position.x, ez = tz - g.position.z, de = Math.hypot(ex, ez);
      const aggrLethal = isLethal();
      const shootRange = aggrLethal ? 40 : 34;
      const sees = !PO.evading && d < Math.max(55, shootRange) && losClear(g.position.x, g.position.z, px, pz);
      const lethal = aggrLethal || heat >= 2 || PO.shotsT > 0;
      const stopAt = aggrLethal ? 18 : (lethal ? 11 : 2.2);
      let spd = 0;
      if (de > stopAt || !sees) spd = de > 20 ? 6.4 : 3.6;
      // keep out of walls
      let nx = g.position.x + (ex / (de || 1)) * spd * dt, nz = g.position.z + (ez / (de || 1)) * spd * dt;
      for (const c of cols) { if (c.length >= 6 && (c[4] > 1.6 || c[5] < 0.35)) continue; if (nx > c[0] - 0.4 && nx < c[1] + 0.4 && nz > c[2] - 0.4 && nz < c[3] + 0.4) { nx = g.position.x; nz = g.position.z; break; } }
      g.position.x = nx; g.position.z = nz;
      g.position.y = typeof gY === 'function' ? gY(nx, nz) : 0;
      const face = Math.atan2(ex, ez); let e = face - g.rotation.y; e = Math.atan2(Math.sin(e), Math.cos(e)); g.rotation.y += e * Math.min(1, dt * 8);
      blend(o, spd > 4 ? 'run' : spd > 0.5 ? 'walk' : 'idle', dt);
      if (o.mixer) o.acts.run && (o.acts.run.timeScale = 1.05);
      // Real 3D Tactical Rifle placement + two-handed IK grip onto rifle gripR & gripL!
      const aiming = sees && (lethal || d < 14);
      o.aimK = (o.aimK || 0) + ((aiming ? 1 : 0) - (o.aimK || 0)) * Math.min(1, dt * 10);
      if (o.weapon) {
        const ak = o.aimK;
        const bob = spd > 0.5 ? Math.sin(t * (spd > 4 ? 11 : 7)) * 0.025 * (1 - ak * 0.6) : Math.sin(t * 2.2) * 0.008;
        // Blend cleanly from tactical low-ready across chest (ak=0) -> crisp shouldered combat aim (ak=1)
        o.weapon.position.set(
          -0.11 - ak * 0.05,
          1.16 + ak * 0.22 + bob,
          0.32 + ak * 0.14
        );
        o.weapon.rotation.set(
          (1 - ak) * 0.28,
          (1 - ak) * 0.52,
          (1 - ak) * 0.18
        );
        if (o.flashT > 0) {
          o.flashT -= dt;
          if (o.weapon.userData.flash) {
            o.weapon.userData.flash.visible = o.flashT > 0;
            o.weapon.userData.flash.material.rotation = Math.random() * 6.28;
          }
        }
        // Lock BOTH SWAT hands firmly onto the rifle's grip & handguard via 2-bone IK!
        if (o.bones && o.bones.rArm && o.bones.lArm && window.__viChar && __viChar.ik2) {
          g.updateMatrixWorld(true);
          const B = o.bones;
          _offFwd.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y));
          _offR.set(-_offFwd.z, 0, _offFwd.x);
          _offL.copy(_offR).negate();
          const hips = B.hips.getWorldPosition(_offV1);
          const rT = o.weapon.userData.gripR.getWorldPosition(_offV2);
          const lT = o.weapon.userData.gripL.getWorldPosition(_offV3);
          __viChar.ik2(B.rArm, B.rFore, B.rHand, rT, _offV4.copy(hips).addScaledVector(_offR, 0.65).addScaledVector(_offUp, -0.22).addScaledVector(_offFwd, -0.35));
          __viChar.ik2(B.lArm, B.lFore, B.lHand, lT, _offV4.copy(hips).addScaledVector(_offL, 0.65).addScaledVector(_offUp, -0.25).addScaledVector(_offFwd, -0.30));
        }
      }
      if (o.h && typeof pose === 'function') pose(o.h, t * 8, spd > 0.5 ? 1 : 0, spd > 4 ? 0.8 : 0, false, t, 0);
      if (sees && lethal && d <= shootRange) {
        o.fireT -= dt;
        if (o.fireT <= 0) {
          o.fireT = aggrLethal ? rnd(0.28, 0.65) : rnd(0.4, 0.9);
          o.flashT = 0.08;
          let mx = g.position.x + Math.sin(g.rotation.y) * 0.55, my = g.position.y + 1.42, mz = g.position.z + Math.cos(g.rotation.y) * 0.55;
          if (o.weapon && o.weapon.userData.muzzle) {
            o.weapon.updateMatrixWorld(true);
            o.weapon.userData.muzzle.getWorldPosition(_offV2);
            mx = _offV2.x; my = _offV2.y; mz = _offV2.z;
            if (o.weapon.userData.flash) o.weapon.userData.flash.visible = true;
          }
          copShot(mx, my, mz, d, pSpd, false);
        }
      }
      // arrest: NEVER attempt arrest in lethal mode (5+ stars)
      if (!lethal && !aggrLethal && d < 3.2 && pSpd < 1.6) arrestHold = true;
    }
    if (arrestHold && !fateKind && !isLethal()) {
      PO.arrestT = (PO.arrestT || 0) + dt;
      if (PO.arrestT > 0.5 && window.__viHud && !PO.warned) { PO.warned = true; __viHud.say('Officer', 'Hands where I can see them! Get on the ground!'); }
      if (PO.arrestT > 2.6) doFate('busted');
    } else { PO.arrestT = 0; PO.warned = false; }

    // helicopter (real AW101 NCPD GLB + rotor wash + door gunner + shoot-down)
    const h = PO.heli;
    if (h) {
      h.t += dt;
      if (h.mainRotor) h.mainRotor.rotation.y += dt * (h.dying ? 18 : 34);
      if (h.tailRotor) h.tailRotor.rotation.x += dt * (h.dying ? 8 : 52);
      if (h.muzzleFlash && h.muzzleFlash.intensity > 0) h.muzzleFlash.intensity = Math.max(0, h.muzzleFlash.intensity - dt * 36);
      // Strobe police beacons
      const strobePh = (t * 2.2) % 1;
      for (const b of h.beacons) {
        const isBlue = /Blue/i.test(b.name);
        const lit = isBlue ? (strobePh > 0.5 && strobePh < 0.72) : (strobePh < 0.22);
        if (b.material && b.material.emissive) b.material.emissiveIntensity = lit ? 6.0 : 0.3;
      }

      if (h.dying) {
        h.crashVy -= 14 * dt;
        h.g.position.y += h.crashVy * dt;
        h.g.position.x += Math.cos(h.ang) * 14 * dt;
        h.g.position.z += Math.sin(h.ang) * 14 * dt;
        h.g.rotation.y += h.crashSpin * dt;
        h.g.rotation.z = Math.sin(h.t * 5) * 0.5;
        h.smokeT -= dt;
        if (h.smokeT <= 0 && D() && D().emit) {
          h.smokeT = 0.05;
          const p = h.g.position;
          D().emit(D().smokeDark || D().smokeMat, p.x, p.y + 1.5, p.z, rnd(-2, 2), rnd(1, 3), rnd(-2, 2), 2.2, 2.2, 1.0);
          D().emit(D().fireMat, p.x + rnd(-1, 1), p.y + 1.2, p.z + rnd(-1, 1), rnd(-2, 2), rnd(2, 4), rnd(-2, 2), 1.4, 0.5, 1.0);
        }
        if (h.g.position.y <= 1.2) {
          const p = h.g.position;
          if (D()) {
            for (let k = 0; k < 32; k++) D().emit(D().fireMat, p.x, 1.6, p.z, rnd(-14, 14), rnd(2, 14), rnd(-14, 14), rnd(1.8, 3.6), rnd(0.6, 1.1), 1.6);
            for (let k = 0; k < 22; k++) D().emit(D().smokeDark || D().smokeMat, p.x, 2.2, p.z, rnd(-7, 7), rnd(3, 8), rnd(-7, 7), 3.4, 3.8, 1.0);
            if (D().state) D().state.shake = Math.min(2.2, D().state.shake + 1.8);
            if (D().boom) D().boom(1.0);
          }
          removeHeli();
        }
      } else {
        if (h.leaving || fateKind) {
          h.g.position.y += dt * 7; h.g.position.x += dt * 30; h.leaveT = (h.leaveT || 0) + dt;
          lockPill.style.display = 'none';
          if (h.leaveT > 12) removeHeli();
        } else {
          h.ang += dt * 0.24;
          const cx = PO.evading ? PO.lastX : px, cz = PO.evading ? PO.lastZ : pz;
          h.lx += (cx - h.lx) * Math.min(1, dt * 0.9); h.lz += (cz - h.lz) * Math.min(1, dt * 0.9);
          const orbitR = isLethal() ? 34 : 40;
          let alt = isLethal() ? 36 : 42;
          const wx = h.lx + Math.cos(h.ang) * orbitR, wz = h.lz + Math.sin(h.ang) * orbitR;
          // Ensure Air One clears any tall building footprint beneath its orbit path
          for (const c of cols) {
            if (wx > c[0] - 8 && wx < c[1] + 8 && wz > c[2] - 8 && wz < c[3] + 8) {
              const topH = (c.length >= 6 && c[5] > 10) ? c[5] : 48;
              alt = Math.max(alt, topH + 10);
            }
          }
          const want = new THREE.Vector3(wx, alt + Math.sin(h.t * 0.5) * 2.5, wz);
          const vel = want.clone().sub(h.g.position).multiplyScalar(Math.min(1, dt * 1.05));
          h.g.position.add(vel);
          h.g.lookAt(h.lx, h.g.position.y - 12, h.lz);
          h.g.rotateZ(clampN(-vel.x * 0.28, -0.24, 0.24));

          // Damaged smoke trail below 55% HP
          if (h.hp < h.maxHp * 0.55) {
            h.smokeT -= dt;
            if (h.smokeT <= 0 && D() && D().emit) {
              h.smokeT = 0.08;
              const hp = h.g.position;
              D().emit(D().smokeDark || D().smokeMat, hp.x, hp.y + 1.4, hp.z, rnd(-1.5, 1.5), rnd(1, 2.5), rnd(-1.5, 1.5), 1.6, 1.8, 0.85);
            }
          }

          // Rotor-wash dust sprites on the street directly below Air One
          h.dustT -= dt;
          if (h.dustT <= 0 && D() && D().emit) {
            h.dustT = 0.14;
            const hp = h.g.position;
            const a = Math.random() * 6.28, r = rnd(1.5, 6.5);
            D().emit(D().smokeMat, hp.x + Math.cos(a) * r, 0.35, hp.z + Math.sin(a) * r, Math.cos(a) * rnd(5, 9), rnd(0.6, 1.6), Math.sin(a) * rnd(5, 9), rnd(1.8, 3.2), rnd(0.9, 1.5), 0.32);
          }

          // Searchlight + 2.5 s lock-on telegraph + Door Gunner burst every 1.6 s at 5+ stars (lethal)
          const hp = h.g.position;
          const horizD = Math.hypot(hp.x - px, hp.z - pz);
          const gunnerActive = isLethal() && !PO.evading && !S.insideBld && horizD < 95 && !fateKind;
          if (gunnerActive) {
            h.lockT = Math.min(3.5, h.lockT + dt);
            const lockFrac = clampN(h.lockT / 2.5, 0, 1);
            const pulse = 0.5 + 0.5 * Math.sin(t * (6 + lockFrac * 14));
            h.coneMat.color.copy(CONE_NORM).lerp(CONE_LOCK, lockFrac);
            h.coneMat.opacity = 0.09 + lockFrac * 0.09 * (0.65 + 0.35 * pulse);
            h.poolMat.color.copy(POOL_NORM).lerp(POOL_LOCK, lockFrac);
            h.pool.scale.set(14 - lockFrac * 6.5, 1, 14 - lockFrac * 6.5);
            h.spot.color.setHex(lockFrac > 0.5 ? 0xff9b7a : 0xeef5ff);
            lockPill.style.display = 'block';
            lockPill.textContent = h.lockT >= 2.5 ? '⚠ AIR ONE DOOR GUNNER FIRING' : `⚠ AIR ONE LOCKING ON (${(2.5 - h.lockT).toFixed(1)}s)`;
            lockPill.style.opacity = (0.72 + 0.28 * pulse).toFixed(2);
            h.warnBeepT -= dt;
            if (h.lockT < 2.5 && h.warnBeepT <= 0 && typeof tone === 'function') {
              h.warnBeepT = 0.45 - lockFrac * 0.22;
              tone(880 + lockFrac * 340, 0.06, 0.055, 'sine');
            }
            if (h.lockT >= 2.5) {
              if (h.burstLeft > 0) {
                h.burstTick -= dt;
                if (h.burstTick <= 0) {
                  h.burstLeft--;
                  h.burstTick = 0.11;
                  const gunNode = h.doorGunR || h.doorGunL;
                  if (gunNode) gunNode.getWorldPosition(_heliGunPos);
                  else _heliGunPos.set(hp.x, hp.y + 0.8, hp.z);
                  h.muzzleFlash.color.setHex(0xffaa44);
                  h.muzzleFlash.position.copy(_heliGunPos);
                  h.muzzleFlash.intensity = 10;
                  copShot(_heliGunPos.x, _heliGunPos.y, _heliGunPos.z, Math.hypot(hp.x - px, hp.y, hp.z - pz), pSpd, true);
                }
              } else {
                h.burstCd -= dt;
                if (h.burstCd <= 0) {
                  h.burstLeft = 4;
                  h.burstTick = 0;
                  h.burstCd = 1.6;
                }
              }
            }
          } else {
            h.lockT = Math.max(0, h.lockT - dt * 1.4);
            h.burstLeft = 0;
            h.coneMat.color.copy(CONE_NORM);
            h.coneMat.opacity = 0.085;
            h.poolMat.color.copy(POOL_NORM);
            h.pool.scale.set(14, 1, 14);
            h.spot.color.setHex(0xeef5ff);
            lockPill.style.display = 'none';
          }

          // Aim volumetric cone, ground pool & real SpotLight
          const sx = PO.evading ? PO.lastX + Math.cos(t * 0.7) * PO.searchR * 0.5 : px;
          const sz = PO.evading ? PO.lastZ + Math.sin(t * 0.9) * PO.searchR * 0.5 : pz;
          const L = Math.hypot(sx - hp.x, hp.y, sz - hp.z);
          h.cone.position.set(hp.x, hp.y + 0.4, hp.z);
          const narrow = 1 - clampN(h.lockT / 2.5, 0, 1) * 0.45;
          h.cone.scale.set(narrow, L, narrow);
          h.cone.lookAt(sx, 0, sz); h.cone.rotateX(-Math.PI / 2);
          h.pool.position.set(sx, 0.08, sz);
          h.spot.position.set(hp.x, hp.y + 0.4, hp.z);
          h.spotTarget.position.set(sx, 0.2, sz);
          h.spot.intensity = h.leaving ? 0 : 3.2;
          h.cone.visible = h.pool.visible = !h.leaving;
        }
      }
    }

    // radar blips
    const B = window.VI_BLIPS; B.length = 0;
    for (const c of PO.cars) if (!(c._ph && c._ph.dead) && (!PO.evading || Math.hypot(c.g.position.x - px, c.g.position.z - pz) < 140)) B.push({ x: c.g.position.x, z: c.g.position.z, t: 'cop', n: 'Police', s: PO.seen ? 'In pursuit' : 'Searching' });
    for (const o of PO.foot) if (!o.dead) B.push({ x: o.g.position.x, z: o.g.position.z, t: 'cop', n: 'Officer', s: '' });
    if (PO.heli && !PO.heli.leaving && !PO.heli.dying) B.push({ x: PO.heli.g.position.x, z: PO.heli.g.position.z, t: 'heli', n: 'Air One', s: 'Police helicopter' });

    sirenUpdate(t);
  }

  window.__viPolice = {
    state: PO, raise, setAggr, setDecay, isLethal, damageHeli,
    clear: () => { spawnQueue.length = 0; S.heat = 0; updateStars && updateStars(); clearAll(); },
    spawnCar, spawnRoadblock, queueSpawn,
    getWarmTemplates: () => [OFF.tpl, HELI_ASSET.tpl].filter(Boolean),
    onExplosion: (x, z) => raise(Math.max(2, S.heat || 0), 'Explosion reported! Send fire and police.'),
    wasted: () => doFate('wasted'), busted: () => doFate('busted')
  };
})();
