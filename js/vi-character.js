/* VI CHARACTER — skinned, mocap-animated protagonists for game.html
 *
 *  - Lucy  (assets/models/chars/lucia.glb, Mixamo rig) and Jason (assets/models/chars/jason.glb,
 *    Ready Player Me rig). Both are driven by the same mocap clips (idle / walk / run from
 *    anims.glb, samba from lucia.glb), retargeted by a world-space bake (see bake()).
 *  - The game's procedural rig still runs underneath (collision, gun placement, aim logic);
 *    its meshes are hidden and the skinned body follows it:
 *      on foot  → locomotion blend with stride-matched playback rate, spine twist toward the aim,
 *                 two-bone IK of both arms onto the weapon grips (gripR / gripL)
 *      driving  → seated pose, IK hands onto the real steering-wheel sockets, head looks along yaw
 *  - J switches Lucy ⇄ Jason, B toggles a dance emote. Choice persists in localStorage['vi-char'].
 * Exposes window.__viChar.
 */
(() => {
  'use strict';
  if (typeof THREE === 'undefined' || typeof pl === 'undefined' || /[?&]vi-off=[^&]*char/.test(location.search)) return;
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ROSTER = {
    lucy: { name: 'Lucy', url: 'assets/models/chars/lucia.glb', height: 1.69, line: 'My turn. Keep up.' },
    jason: { name: 'Jason', url: 'assets/models/chars/jason.glb', height: 1.82, line: 'Alright. I got this.', hide: /Headwear|Beard/i, look: buzzCut }
  };
  // the Ready Player Me head ships bald under its hat: paint a short buzz cut onto the scalp in the
  // shader (bind-pose head coordinates: front +Z, eyes at y≈1.73), hairline lower at the nape
  function buzzCut(m) {
    m.traverse(o => {
      if (!o.isMesh || !/Wolf3D_Skin/.test(o.material && o.material.name)) return;
      const mat = o.material;
      mat.onBeforeCompile = sh => {
        sh.vertexShader = 'varying vec3 vHairP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHairP = position;');
        sh.fragmentShader = 'varying vec3 vHairP;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          float hl = mix(1.655, 1.792, smoothstep(-0.09, 0.115, vHairP.z)) - 0.02 * smoothstep(0.06, 0.1, abs(vHairP.x)) * step(vHairP.z, 0.07);
          float hm = smoothstep(hl - 0.006, hl + 0.01, vHairP.y);
          float hn = fract(sin(dot(floor(vHairP * 900.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.034, 0.028) * (0.7 + 0.6 * hn), hm * (0.82 + 0.18 * hn));`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.85, hm);');
      };
      mat.needsUpdate = true;
    });
  }
  let saved = 'lucy'; try { saved = localStorage.getItem('vi-char') || 'lucy'; } catch (e) {}
  const CH = { ready: false, active: ROSTER[saved] ? saved : 'lucy', chars: {}, dance: false, walkV: 1.45, runV: 3.9, roster: ROSTER };

  /* ---------- bone lookup that works for Mixamo ("mixamorigHips") and RPM ("Hips") rigs ---------- */
  const canon = n => n.replace(/^mixamorig:?/, '');
  function boneMap(root) { const m = {}; root.traverse(o => { if (o.isBone) { const k = canon(o.name); if (!m[k]) m[k] = o; } }); return m; }

  function fitHuman(m, height) {
    m.updateMatrixWorld(true);
    const B = boneMap(m), top = B.HeadTop_End || B.Head;
    const r = B.RightArm.getWorldPosition(new V3()), l = B.LeftArm.getWorldPosition(new V3());
    // facing +Z means the anatomical right side is at -X
    if (r.x > l.x) m.rotation.y = Math.PI;
    m.updateMatrixWorld(true);
    const h = top.getWorldPosition(new V3()).y - new THREE.Box3().setFromObject(m).min.y;
    const s = height / Math.max(0.1, h); m.scale.multiplyScalar(s); m.updateMatrixWorld(true);
    const minY = new THREE.Box3().setFromObject(m).min.y; m.position.y -= minY;
    return s;
  }
  window.__viFitHuman = fitHuman;

  /* ---------- world-space retarget bake ----------
   * For every frame (30 fps) the source skeleton is posed by its own mixer. Each source bone's
   * world-space rotation delta from its rest pose, Δs = Ws(t)·Ws0⁻¹ (measured in the source
   * character frame), is carried into the destination character frame through A (the rotation
   * that aligns the two characters' up / left / forward axes): Wd(t) = A·Δs·A⁻¹·Wd0.
   * Local rotations are then recovered top-down: Ld = Wparent(t)⁻¹·Wd(t).
   * This is independent of each rig's bone-axis conventions, so legs bend the right way and
   * strides point along the direction of travel regardless of how the rigs were exported.
   * The hips' vertical bob is kept (scaled by leg length); horizontal root motion is dropped. */
  const _rq = new Q();
  function relQ(o, root, out) { o.getWorldQuaternion(out); root.getWorldQuaternion(_rq); return out.premultiply(_rq.invert()); }
  function relP(o, root, out) { o.getWorldPosition(out); return out.applyMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert()); }
  function charBasis(map, root) {
    root.updateMatrixWorld(true);
    const p = n => relP(map[n], root, new V3());
    const up = p('Head').sub(p('Hips')).normalize();
    const left = p('LeftArm').sub(p('RightArm')); left.addScaledVector(up, -left.dot(up)).normalize();
    const fwd = new V3().crossVectors(left, up).normalize();
    return new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, fwd));
  }
  function bake(clip, srcRoot, dstRoot, fps) {
    fps = fps || 30;
    const S = boneMap(srcRoot), D = boneMap(dstRoot);
    const rest = []; srcRoot.traverse(o => rest.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
    srcRoot.updateMatrixWorld(true); dstRoot.updateMatrixWorld(true);
    const A = charBasis(D, dstRoot).multiply(charBasis(S, srcRoot).invert()), Ai = A.clone().invert();
    const order = []; dstRoot.traverse(o => { if (o.isBone) order.push(o); });
    const sW0i = new Map(), dW0 = new Map(), dRest = new Map(), topW = new Map();
    for (const b of order) {
      dRest.set(b, b.quaternion.clone());
      if (!b.parent.isBone) topW.set(b, relQ(b.parent, dstRoot, new Q()));
      const s = S[canon(b.name)];
      if (s) { sW0i.set(b, relQ(s, srcRoot, new Q()).invert()); dW0.set(b, relQ(b, dstRoot, new Q())); }
    }
    // hips bob: source hips height delta → destination hips parent space
    const sH = S.Hips, dH = D.Hips;
    const sH0 = relP(sH, srcRoot, new V3()), dH0 = relP(dH, dstRoot, new V3());
    const ratio = Math.abs(dH0.y) / Math.max(1e-4, Math.abs(sH0.y));
    const dParInv = new THREE.Matrix4().copy(dstRoot.matrixWorld).invert().multiply(dH.parent.matrixWorld).invert();
    const o0 = new V3().applyMatrix4(dParInv), dHrest = dH.position.clone();

    const mixer = new THREE.AnimationMixer(srcRoot), act = mixer.clipAction(clip); act.play();
    const N = Math.max(2, Math.round(clip.duration * fps) + 1), times = new Float32Array(N);
    const vals = new Map(order.filter(b => dW0.has(b)).map(b => [b, new Float32Array(N * 4)]));
    const hipV = new Float32Array(N * 3);
    const W = new Map(), q = new Q(), prev = new Map(), tp = new V3();
    for (let i = 0; i < N; i++) {
      const t = Math.min(clip.duration * i / (N - 1), clip.duration - 1e-4); times[i] = clip.duration * i / (N - 1);
      mixer.setTime(t); srcRoot.updateMatrixWorld(true);
      for (const b of order) {
        const pw = W.get(b.parent) || topW.get(b);
        let w;
        if (dW0.has(b)) { relQ(S[canon(b.name)], srcRoot, q).multiply(sW0i.get(b)); w = A.clone().multiply(q).multiply(Ai).multiply(dW0.get(b)); }
        else w = pw.clone().multiply(dRest.get(b));
        W.set(b, w);
        const arr = vals.get(b);
        if (arr) {
          const l = pw.clone().invert().multiply(w).normalize(), pq = prev.get(b);
          if (pq && pq.dot(l) < 0) l.set(-l.x, -l.y, -l.z, -l.w);
          prev.set(b, l); l.toArray(arr, i * 4);
        }
      }
      relP(sH, srcRoot, tp); const dy = (tp.y - sH0.y) * ratio;
      tp.set(0, dy, 0).applyMatrix4(dParInv).sub(o0).add(dHrest); tp.toArray(hipV, i * 3);
      W.clear();
    }
    act.stop(); mixer.uncacheRoot(srcRoot);
    for (const [o, p, r, s] of rest) { o.position.copy(p); o.quaternion.copy(r); o.scale.copy(s); }
    srcRoot.updateMatrixWorld(true);
    const tracks = [];
    for (const [b, arr] of vals) tracks.push(new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, arr));
    tracks.push(new THREE.VectorKeyframeTrack(dH.name + '.position', times, hipV));
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  }

  /* ---------- two-bone IK + world-space bone helpers (zero-allocation, non-recursive local updates!) ----------
     Previously setWorldQ() called b.updateMatrixWorld(true) which recursively updated ALL 60+ child
     bones (including 30 fingers) 12-16 times per frame = 2,012 matrix updates/frame for 1 character!
     updateOne() updates ONLY the bone itself (O(1)) — scene.updateMatrixWorld() finishes the rest ONCE! */
  const _a = new V3(), _b = new V3(), _c = new V3(), _t = new V3(), _e = new V3(), _d = new V3(), _p = new V3(), _q = new Q(), _wq = new Q(), _pq = new Q();
  const _k0 = new V3(), _k1 = new V3();
  function updateOne(b) {
    if (!b) return;
    b.updateMatrix();
    if (b.parent) b.matrixWorld.multiplyMatrices(b.parent.matrixWorld, b.matrix);
    else b.matrixWorld.copy(b.matrix);
  }
  function setWorldQ(b, wq, recurse) {
    b.parent.getWorldQuaternion(_pq);
    b.quaternion.copy(_pq.invert().multiply(wq));
    if (recurse) b.updateMatrixWorld(true);
    else updateOne(b);
  }
  function rotateBoneTo(b, from, to, recurse) {
    _q.setFromUnitVectors(from.normalize(), to.normalize());
    b.getWorldQuaternion(_wq); _wq.premultiply(_q); setWorldQ(b, _wq, recurse);
  }
  function rotW(b, axis, ang) { if (!b || !ang) return; _q.setFromAxisAngle(axis, ang); b.getWorldQuaternion(_wq); _wq.premultiply(_q); setWorldQ(b, _wq, false); }
  function ik2(up, lo, end, target, pole) {
    _a.setFromMatrixPosition(up.matrixWorld);
    _b.setFromMatrixPosition(lo.matrixWorld);
    _c.setFromMatrixPosition(end.matrixWorld);
    const l1 = _a.distanceTo(_b), l2 = _b.distanceTo(_c);
    _d.copy(target).sub(_a); const dist = clampN(_d.length(), 0.02, (l1 + l2) * 0.999); _d.normalize();
    _p.copy(pole).sub(_a); _p.addScaledVector(_d, -_p.dot(_d)); if (_p.lengthSq() < 1e-8) _p.set(0, -1, 0); _p.normalize();
    const cosA = clampN((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    _e.copy(_a).addScaledVector(_d, l1 * cosA).addScaledVector(_p, l1 * sinA);
    rotateBoneTo(up, _k0.copy(_b).sub(_a), _k1.copy(_e).sub(_a), false);
    updateOne(lo); updateOne(end);
    _b.setFromMatrixPosition(lo.matrixWorld);
    _c.setFromMatrixPosition(end.matrixWorld);
    _t.copy(_a).addScaledVector(_d, dist);
    rotateBoneTo(lo, _k0.copy(_c).sub(_b), _k1.copy(_t).sub(_b), false);
    updateOne(end);
  }
  function aimBone(b, child, dirWorld) {
    _a.setFromMatrixPosition(b.matrixWorld);
    _b.setFromMatrixPosition(child.matrixWorld);
    rotateBoneTo(b, _k0.copy(_b).sub(_a), _k1.copy(dirWorld), false);
    updateOne(child);
  }
  // Exact 2-axis hand orientation: points fingers along `aimDir` AND rolls wrist so thumb-side (Index - Pinky) aligns with `thumbUpDir`!
  const _hI = new V3(), _hP = new V3(), _hSide = new V3(), _hWant = new V3(), _hAxis = new V3();
  function orientHand(B, side, aimDir, thumbUpDir) {
    const hand = B[side + 'Hand'];
    const mid = B[side + 'HandMiddle1'] || (hand && hand.children.find(c => c.isBone));
    if (!hand || !mid) return;
    updateOne(mid);
    aimBone(hand, mid, aimDir);
    const idx = B[side + 'HandIndex1'], pnk = B[side + 'HandPinky1'];
    if (!idx || !pnk) return;
    updateOne(idx); updateOne(pnk);
    _hI.setFromMatrixPosition(idx.matrixWorld);
    _hP.setFromMatrixPosition(pnk.matrixWorld);
    _hAxis.copy(aimDir).normalize();
    _hSide.copy(_hI).sub(_hP); _hSide.addScaledVector(_hAxis, -_hSide.dot(_hAxis));
    _hWant.copy(thumbUpDir); _hWant.addScaledVector(_hAxis, -_hWant.dot(_hAxis));
    if (_hSide.lengthSq() > 1e-6 && _hWant.lengthSq() > 1e-6) {
      _hSide.normalize(); _hWant.normalize();
      const dot = clampN(_hSide.dot(_hWant), -1, 1);
      _hCross.crossVectors(_hSide, _hWant);
      const ang = Math.atan2(_hCross.dot(_hAxis), dot);
      rotW(hand, _hAxis, ang);
    }
  }
  const _hCross = new V3();

  /* ---------- load ---------- */
  const ld = new THREE.GLTFLoader(); { const dl = window.__viDracoShared(); ld.setDRACOLoader(dl); }
  const load = u => new Promise((res, rej) => ld.load(u, res, undefined, rej));
  const keys = Object.keys(ROSTER);
  Promise.all([load('assets/models/chars/anims.glb'), ...keys.map(k => load(ROSTER[k].url).catch(e => (console.warn('vi-character: ' + k + ' failed', e), null)))]).then(([an, ...gl]) => {
    const lucyGl = gl[keys.indexOf('lucy')];
    const samba = lucyGl && lucyGl.animations.find(a => /samba/i.test(a.name));
    const sambaSrc = lucyGl && lucyGl.scene;
    // pass 1: prepare every model at rest (bakes read rest poses, so no mixer runs until pass 2)
    const recs = [];
    keys.forEach((k, i) => {
      const g = gl[i]; if (!g) return;
      const m = g.scene, R = ROSTER[k];
      m.traverse(o => {
        if (o.isBone && (!o.parent || !o.parent.isBone)) o.visible = false;
        if (!o.isMesh) return;
        if (R.hide && (R.hide.test(o.name) || (o.material && R.hide.test(o.material.name)))) {
          o.visible = false;
          // Free hidden headwear/beard GPU textures (~10.6 MB VRAM!) so mobile/low-RAM devices never carry dead maps
          if (o.material) {
            for (const tk of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
              if (o.material[tk] && o.material[tk].dispose) { o.material[tk].dispose(); o.material[tk] = null; }
            }
          }
          return;
        }
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        if (o.material) {
          o.material.envMapIntensity = 0.85;
          o.material.roughness = Math.max(0.48, o.material.roughness == null ? 0.6 : o.material.roughness);
          o.userData._origMat = o.material;
          // On mobile/touch devices, cap 1024px+ hero character maps to 512px (-16 MB VRAM, zero visible loss!)
          const isMobChar = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
          if (isMobChar) {
            for (const tk of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
              const tx = o.material[tk];
              if (tx && tx.image && (tx.image.width > 512 || tx.image.height > 512)) {
                try {
                  const c2 = document.createElement('canvas'); c2.width = 512; c2.height = 512;
                  const g2 = c2.getContext('2d'); g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = 'high';
                  g2.drawImage(tx.image, 0, 0, 512, 512);
                  tx.image = c2; tx.needsUpdate = true;
                } catch (e) {}
              }
            }
          }
        }
      });
      if (R.look) R.look(m);
      const holder = new THREE.Group(); holder.add(m); holder.visible = false;
      const scale = fitHuman(m, R.height);
      recs.push({ k, m, holder, scale });
    });
    const clips = {};
    for (const r of recs) {
      clips[r.k] = {};
      for (const n of ['idle', 'walk', 'run']) { const c = an.animations.find(a => a.name.toLowerCase() === n); if (c) clips[r.k][n] = bake(c, an.scene, r.m); }
      if (samba) clips[r.k].dance = r.m === sambaSrc ? samba : bake(samba, sambaSrc, r.m);
    }
    // pass 2: mixers + anatomically calibrated rest finger rigs
    for (const r of recs) {
      const bones = boneMap(r.m);
      const fingerRig = buildFingerRig(r.m, bones);
      const C = { key: r.k, name: ROSTER[r.k].name, model: r.holder, inner: r.m, scale: r.scale, baseY: r.m.position.y, bones, fingerRig, acts: {} };
      C.mixer = new THREE.AnimationMixer(r.m);
      for (const n in clips[r.k]) { const a = C.mixer.clipAction(clips[r.k][n]); a.play(); a.weight = n === 'idle' ? 1 : 0; C.acts[n] = a; }
      // Calibrate baseY against actual idle toe/foot contact so shoes sit 100% flush on pavement
      C.mixer.update(0.05); r.holder.updateMatrixWorld(true);
      const lt = C.bones.LeftToeBase || C.bones.LeftFoot, rt = C.bones.RightToeBase || C.bones.RightFoot;
      if (lt && rt) {
        const minToe = Math.min(lt.getWorldPosition(new V3()).y, rt.getWorldPosition(new V3()).y);
        const wantToe = 0.045; // sole thickness below toe joint
        if (minToe < wantToe) { C.baseY += (wantToe - minToe); r.m.position.y = C.baseY; }
      }
      pl.add(r.holder);
      C.walkV = strideSpeed(C, 'walk') || CH.walkV; C.runV = strideSpeed(C, 'run') || CH.runV;
      CH.chars[r.k] = C;
    }
    if (!CH.chars[CH.active]) CH.active = Object.keys(CH.chars)[0];
    CH.ready = !!CH.active;
    apply();
  }).catch(e => console.warn('vi-character: load failed, keeping procedural rig', e));

  // ground speed the clip "walks" at: mean backward speed of the planted foot in the model frame
  function strideSpeed(C, n) {
    const a = C.acts[n]; if (!a) return 0;
    for (const k in C.acts) C.acts[k].weight = k === n ? 1 : 0;
    const dur = a.getClip().duration, steps = 90, dt = dur / steps, inv = new THREE.Matrix4();
    const L = C.bones.LeftFoot, R = C.bones.RightFoot, pL = new V3(), pR = new V3(), qL = new V3(), qR = new V3();
    const sm = [];
    for (let i = 0; i <= steps; i++) {
      C.mixer.setTime(i * dt); C.model.updateMatrixWorld(true); inv.copy(C.model.matrixWorld).invert();
      L.getWorldPosition(pL).applyMatrix4(inv); R.getWorldPosition(pR).applyMatrix4(inv);
      sm.push([pL.y, pL.z, pR.y, pR.z]);
    }
    // planted = within 2.5 cm of the lowest foot height of the whole cycle (excludes flight phases)
    const minY = Math.min(...sm.map(s => Math.min(s[0], s[2])));
    let sum = 0, cnt = 0;
    for (let i = 1; i < sm.length; i++) for (const o of [0, 2]) {
      if (sm[i][o] < minY + 0.025 && sm[i - 1][o] < minY + 0.025) { sum += (sm[i][o + 1] - sm[i - 1][o + 1]) / dt; cnt++; }
    }
    for (const k in C.acts) C.acts[k].weight = k === 'idle' ? 1 : 0;
    C.mixer.setTime(0);
    const v = cnt ? -sum / cnt : 0;
    return v > 0.3 && v < 9 ? v : 0;
  }

  /* ---------- switching ---------- */
  function isGunPart(o) { for (let q = o; q; q = q.parent) { if (q === gun) return true; if (q === pl) return false; } return false; }
  function isIn(o, root) { for (let q = o; q; q = q.parent) if (q === root) return true; return false; }
  function apply() {
    const skinned = CH.ready && CH.chars[CH.active];
    const models = Object.values(CH.chars).map(c => c.model);
    pl.traverse(o => {
      if (!o.isMesh || isGunPart(o)) return;
      if (models.some(md => isIn(o, md))) return;
      o.visible = !skinned;
    });
    for (const c of Object.values(CH.chars)) {
      c.model.visible = c.key === CH.active;
      for (const k in c.acts) c.acts[k].weight = k === 'idle' ? 1 : 0;
    }
    CH.dance = false;
    try { localStorage.setItem('vi-char', CH.active); } catch (e) {}
    window.dispatchEvent(new CustomEvent('vi-char', { detail: CH.active }));
  }
  function setActive(k, quiet) {
    if (!ROSTER[k]) return;
    CH.active = k; apply();
    if (!quiet && window.__viHud) __viHud.say(ROSTER[k].name, ROSTER[k].line);
  }
  addEventListener('keydown', e => {
    if (typeof on !== 'undefined' && (!on || S.mapOpen)) return;
    if (e.code === 'KeyJ' && !S.inCar && CH.ready) setActive(CH.active === 'lucy' ? 'jason' : 'lucy');
    const C = CH.chars[CH.active];
    if (e.code === 'KeyB' && !S.inCar && C && C.acts.dance) CH.dance = !CH.dance;
  });

  /* ---------- zero-drift anatomical finger curl (works on BOTH Mixamo Lucy & RPM Jason) ---------- */
  const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
  const _fq = new Q();
  function buildFingerRig(root, B) {
    root.updateMatrixWorld(true);
    const rig = { Left: [], Right: [] };
    const bPos = new V3(), cPos = new V3(), boneW = new V3(), palmW = new V3(), axisW = new V3(), bWq = new Q();
    for (const side of ['Left', 'Right']) {
      // In rest T/A-pose (facing +Z, arms along ±X), palms face DOWN (-Y) for fingers and inward-forward (+Z/-Y) for thumb
      for (let fi = 0; fi < FINGERS.length; fi++) {
        const f = FINGERS[fi];
        for (let j = 1; j <= 3; j++) {
          const b = B[side + 'Hand' + f + j];
          const ch = B[side + 'Hand' + f + (j + 1)] || (b && b.children.find(x => x.isBone));
          if (!b || !ch) continue;
          b.getWorldPosition(bPos); ch.getWorldPosition(cPos);
          boneW.copy(cPos).sub(bPos).normalize();
          palmW.set(0, -1, 0.25).normalize();
          axisW.crossVectors(boneW, palmW);
          if (axisW.lengthSq() < 1e-6) axisW.set(0, 0, 1);
          axisW.normalize();
          b.getWorldQuaternion(bWq);
          const localAxis = axisW.clone().applyQuaternion(bWq.invert()).normalize();
          const weight = (j === 1 ? 0.52 : j === 2 ? 0.78 : 0.58) * (0.9 + fi * 0.05);
          rig[side].push({ b, restQ: b.quaternion.clone(), axis: localAxis, weight });
        }
      }
      for (let j = 1; j <= 3; j++) {
        const b = B[side + 'HandThumb' + j];
        const ch = B[side + 'HandThumb' + (j + 1)] || (b && b.children.find(x => x.isBone));
        if (!b || !ch) continue;
        b.getWorldPosition(bPos); ch.getWorldPosition(cPos);
        boneW.copy(cPos).sub(bPos).normalize();
        // Thumb opposes inward across the palm (toward center X & slightly down)
        palmW.set(side === 'Left' ? -0.7 : 0.7, -0.7, 0.2).normalize();
        axisW.crossVectors(boneW, palmW);
        if (axisW.lengthSq() < 1e-6) axisW.set(0, 1, 0);
        axisW.normalize();
        b.getWorldQuaternion(bWq);
        const localAxis = axisW.clone().applyQuaternion(bWq.invert()).normalize();
        rig[side].push({ b, restQ: b.quaternion.clone(), axis: localAxis, weight: j === 1 ? 0.25 : 0.35 });
      }
    }
    return rig;
  }
  function curlHand(C, side, amt) {
    const list = C && C.fingerRig && C.fingerRig[side];
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      _fq.setFromAxisAngle(f.axis, amt * f.weight);
      // ALWAYS reset to restQ first so rotations NEVER accumulate frame-to-frame!
      f.b.quaternion.copy(f.restQ).multiply(_fq);
    }
  }

  /* ---------- player articulated death collapse / ragdoll ---------- */
  let death = null;
  function restoreMaterials(C) {
    if (!C || !C.inner) return;
    C.inner.traverse(o => { if (o.isMesh && o.userData._origMat && o.material !== o.userData._origMat) o.material = o.userData._origMat; });
  }
  function resetAfterRespawn() {
    death = null;
    const C = CH.chars[CH.active];
    if (C) {
      restoreMaterials(C);
      C.inner.position.set(0, C.baseY, 0);
      C.inner.rotation.set(0, 0, 0);
      for (const k in C.acts) C.acts[k].weight = k === 'idle' ? 1 : 0;
      C.mixer.update(0.016);
    }
    pl.rotation.set(0, S.face || 0, 0);
    if (!S.inCar) gun.visible = true;
  }

  function stepDeath(C, B, m, dt, driving) {
    if (!death) {
      death = {
        t: 0,
        side: Math.random() < 0.5 ? 1 : -1,
        back: Math.random() < 0.72 ? 1 : -1, // mostly dramatic fall backward/sideways
        vx: (S.vel ? S.vel.x * 0.45 : 0) - Math.sin(pl.rotation.y) * 1.15,
        vz: (S.vel ? S.vel.z * 0.45 : 0) - Math.cos(pl.rotation.y) * 1.15,
        vy: 0.45,
        dropY: 0,
        pitch: 0,
        roll: 0
      };
      if (!driving) gun.visible = false;
    }
    death.t += dt;
    const k = clampN(death.t / 0.85, 0, 1);
    const ease = 1 - Math.pow(1 - k, 3);
    const settle = clampN((death.t - 0.55) / 0.65, 0, 1);

    // Keep idle base gently frozen so bones never snap to raw bind A-pose
    weights(C, dt, { idle: 1 });
    C.mixer.update(dt * 0.05);
    m.updateMatrixWorld(true);

    if (driving) {
      // Slump realistically over steering wheel / headrest inside vehicle
      const car = S.inCar; car.g.updateMatrixWorld(true);
      const cf = new V3(0, 0, 1).transformDirection(car.g.matrixWorld), cr = new V3(-cf.z, 0, cf.x);
      const hipsW = B.Hips.getWorldPosition(new V3());
      const sock = car.seatSocket.getWorldPosition(new V3());
      m.position.y += (sock.y + 0.06 - hipsW.y) / (pl.matrixWorld.getMaxScaleOnAxis() || 1);
      m.position.z = -0.12; m.updateMatrixWorld(true);
      const thigh = cf.clone().multiplyScalar(0.95).addScaledVector(up, 0.12), shin = cf.clone().multiplyScalar(0.55).addScaledVector(up, -0.85);
      for (const s of ['Left', 'Right']) {
        aimBone(B[s + 'UpLeg'], B[s + 'Leg'], thigh.clone().addScaledVector(cr, s === 'Left' ? 0.08 : -0.08));
        aimBone(B[s + 'Leg'], B[s + 'Foot'], shin);
      }
      rotW(B.Spine, cr, 0.55 * ease);
      rotW(B.Spine2, cf, 0.35 * death.side * ease);
      rotW(B.Head, cr, 0.5 * ease);
      rotW(B.Head, cf, 0.45 * death.side * ease);
      curlHand(C, 'Left', 0.45); curlHand(C, 'Right', 0.45);
      return;
    }

    // On-foot physical collapse: momentum slide + knees buckle + full ground sprawl
    const flr = typeof gY === 'function' ? gY(S.pos.x, S.pos.z) : 0;
    const damp = Math.max(0, 1 - dt * 3.8);
    death.vx *= damp; death.vz *= damp;
    S.pos.x += death.vx * dt; S.pos.z += death.vz * dt;
    pl.position.x = S.pos.x; pl.position.z = S.pos.z;
    pl.position.y = flr;

    // Smoothly drop body from standing onto back/side on asphalt (hip height ~0.16 m above road)
    m.position.y = C.baseY + (0.14 - C.baseY) * ease;
    m.position.z = -0.18 * ease;
    m.rotation.x = -1.48 * death.back * ease;
    m.rotation.z = 0.28 * death.side * ease;
    m.updateMatrixWorld(true);

    // Articulated natural limbs (NEVER rigid T/A-pose: bent knee, relaxed asymmetric arms, lolled head)
    const fDir = fwd.clone(), rDir = right.clone(), uDir = up.clone();
    // Spine slack + chest twist
    rotW(B.Spine1, rDir, 0.22 * death.back * ease);
    rotW(B.Spine2, fDir, 0.24 * death.side * ease);
    if (B.Neck) rotW(B.Neck, rDir, -0.25 * ease);
    if (B.Head) { rotW(B.Head, fDir, 0.55 * death.side * ease); rotW(B.Head, up, 0.35 * death.side * settle); }

    // Legs: one knee bent naturally, one relaxed out
    if (B.LeftUpLeg && B.LeftLeg) {
      rotW(B.LeftUpLeg, rDir, (death.side > 0 ? 0.42 : 0.14) * ease);
      rotW(B.LeftUpLeg, fDir, 0.16 * ease);
      rotW(B.LeftLeg, rDir, (death.side > 0 ? -0.78 : -0.25) * ease);
    }
    if (B.RightUpLeg && B.RightLeg) {
      rotW(B.RightUpLeg, rDir, (death.side < 0 ? 0.45 : 0.12) * ease);
      rotW(B.RightUpLeg, fDir, -0.18 * ease);
      rotW(B.RightLeg, rDir, (death.side < 0 ? -0.82 : -0.28) * ease);
    }

    // Arms: collapsed naturally — one forearm bent toward torso/chest, other sprawled bent elbow
    if (B.RightArm && B.RightForeArm) {
      rotW(B.RightArm, fDir, -0.52 * ease);
      rotW(B.RightArm, rDir, -0.28 * ease);
      rotW(B.RightForeArm, uDir, 0.85 * ease);
      rotW(B.RightForeArm, rDir, 0.35 * settle);
    }
    if (B.LeftArm && B.LeftForeArm) {
      rotW(B.LeftArm, fDir, 0.38 * ease);
      rotW(B.LeftArm, rDir, -0.45 * ease);
      rotW(B.LeftForeArm, uDir, -0.68 * ease);
      rotW(B.LeftForeArm, rDir, 0.28 * settle);
    }
    curlHand(C, 'Left', 0.50); curlHand(C, 'Right', 0.50);
  }

  /* ---------- interactive title screen diorama (Lucy & Jason beside the red Ferrari, clickable!) ---------- */
  const dioCss = document.createElement('style');
  dioCss.textContent = `
  #vi-dio-tags{position:fixed;inset:0;z-index:32;pointer-events:none;display:none}
  #vi-dio-tags.show{display:block}
  .vi-dtag{position:absolute;transform:translate(-50%,-100%);pointer-events:auto;cursor:pointer;
    padding:4px 6px 5px;border:0;border-radius:0;background:transparent;
    color:rgba(255,255,255,.76);font:800 15px/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:3.6px;
    text-transform:uppercase;text-shadow:0 2px 10px rgba(0,0,0,.92),0 0 2px rgba(0,0,0,.85);
    transition:transform .2s cubic-bezier(.2,.9,.2,1),color .2s,opacity .2s;opacity:.82}
  .vi-dtag::after{content:"";display:block;height:2px;width:24px;margin:5px auto 0;border-radius:2px;
    background:rgba(255,255,255,.35);transition:width .24s cubic-bezier(.2,.9,.2,1),background .24s,box-shadow .24s}
  .vi-dtag:hover{transform:translate(-50%,-108%);color:#fff;opacity:1}
  .vi-dtag:hover::after{width:40px;background:#ff9a4a}
  .vi-dtag.sel{color:#fff;opacity:1}
  .vi-dtag.sel::after{width:46px;background:linear-gradient(90deg,#ff4fa3,#ff9a4a);box-shadow:0 0 12px rgba(255,92,168,.8)}
  .vi-dtag small{display:block;font:600 8.5px/1.2 Inter,sans-serif;letter-spacing:2px;color:rgba(255,240,248,.68);
    margin-top:4px;text-align:center;text-shadow:0 1px 6px rgba(0,0,0,.95)}
  .vi-dtag.sel small{color:#ff9ac8;font-weight:700}
  @media (max-height: 480px) { .vi-dtag{font-size:13px;letter-spacing:2.8px} .vi-dtag small{font-size:7.5px} }`;
  document.head.appendChild(dioCss);
  const dioWrap = document.createElement('div'); dioWrap.id = 'vi-dio-tags';
  dioWrap.innerHTML = `<button class="vi-dtag" data-k="lucy" type="button">LUCY<small>SELECT</small></button>
    <button class="vi-dtag" data-k="jason" type="button">JASON<small>SELECT</small></button>`;
  document.body.appendChild(dioWrap);
  const dioTags = { lucy: dioWrap.querySelector('[data-k="lucy"]'), jason: dioWrap.querySelector('[data-k="jason"]') };
  Object.entries(dioTags).forEach(([k, btn]) => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      setActive(k, true);
      try { tone(k === 'lucy' ? 780 : 620, 0.05, 0.06, 'triangle'); } catch (er) {}
    });
  });

  const dioRings = {};
  const ringGeo = new THREE.RingGeometry(0.36, 0.39, 36).rotateX(-Math.PI / 2);
  for (const k of ['lucy', 'jason']) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff6f91, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }));
    m.visible = false; m.renderOrder = 3;
    scene.add(m); dioRings[k] = m;
  }

  let inTitleDiorama = false;
  const hiddenDioNpcs = new Set();
  const _dProj = new V3(), _dRay = new THREE.Raycaster(), _dNdc = new THREE.Vector2();
  const _dFwd = new V3(), _dRight = new V3(), _dLeft = new V3();

  // Direct 3D click selection on Lucy or Jason while on the title screen
  addEventListener('click', e => {
    if (!inTitleDiorama || !CH.ready) return;
    if (e.target.closest('#vi-menu ul, #vi-menu .pane, #vi-dtag, .vi-dtag')) return;
    _dNdc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    _dRay.setFromCamera(_dNdc, cam);
    for (const k of ['lucy', 'jason']) {
      const C = CH.chars[k]; if (!C) continue;
      if (_dRay.intersectObject(C.model, true).length) {
        setActive(k, true);
        try { tone(k === 'lucy' ? 780 : 620, 0.05, 0.06, 'triangle'); } catch (er) {}
        break;
      }
    }
  });

  function exitTitleDiorama() {
    if (!inTitleDiorama) return;
    inTitleDiorama = false;
    dioWrap.classList.remove('show');
    for (const n of hiddenDioNpcs) { if (n && n.g) n.g.visible = true; }
    hiddenDioNpcs.clear();
    for (const k of ['lucy', 'jason']) {
      dioRings[k].visible = false;
      const C = CH.chars[k]; if (!C) continue;
      pl.add(C.model);
      C.model.position.set(0, 0, 0);
      C.model.rotation.set(0, 0, 0);
      C.inner.rotation.set(0, 0, 0);
      C.model.visible = (k === CH.active);
    }
    gun.visible = !S.inCar;
  }

  let _dioMenuEl = null, _dioNpcTick = 0, _dioShowCache = null;
  const _dioTagState = { lucy: { x: -1, y: -1, vis: null, sel: null, sm: null }, jason: { x: -1, y: -1, vis: null, sel: null, sm: null } };
  const _dHips = new V3(), _dPalm = new V3(), _dPole = new V3(), _dDir = new V3();

  function stepTitleDiorama(dt, tt) {
    if (!CH.ready || typeof heroCar === 'undefined' || !heroCar) return;
    const hs = window.__viHud ? __viHud.state : { started: true };
    if (!_dioMenuEl) _dioMenuEl = document.getElementById('vi-menu');
    const paneOpen = _dioMenuEl && _dioMenuEl.querySelector('.pane.show');
    if (!inTitleDiorama) {
      inTitleDiorama = true;
      gun.visible = false;
      for (const k of ['lucy', 'jason']) {
        const C = CH.chars[k]; if (!C) continue;
        scene.add(C.model);
        C.model.visible = true;
      }
    }
    const showTags = !hs.started && !paneOpen && !hs.mapOpen && (!window.__viBoot || __viBoot.isReady());
    if (_dioShowCache !== showTags) { _dioShowCache = showTags; dioWrap.classList.toggle('show', !!showTags); }

    const cp = heroCar.g.position;
    // Keep random street pedestrians out of the hero title diorama frame (throttled to 4 Hz!)
    if (((_dioNpcTick++) & 15) === 0 && typeof npcs !== 'undefined') {
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        if (!n || !n.g || n.cop) continue;
        const dx = n.g.position.x - cp.x, dz = n.g.position.z - cp.z;
        if (dx * dx + dz * dz < 14 * 14) {
          if (n.g.visible) { n.g.visible = false; hiddenDioNpcs.add(n); }
        } else if (hiddenDioNpcs.has(n)) {
          n.g.visible = true; hiddenDioNpcs.delete(n);
        }
      }
    }

    // Authentic GTA VI promotional diorama (zero allocations, chain-only matrix updates instead of 4x 80-bone UMW!)
    const spots = {
      lucy:  { x: cp.x - 1.92, z: cp.z + 1.04, yawOff: -0.14, leanX: -0.15, leanZ: 0.05 },
      jason: { x: cp.x + 1.24, z: cp.z + 1.14, yawOff:  0.22, leanX: -0.12, leanZ: -0.09 }
    };
    for (const k of ['lucy', 'jason']) {
      const C = CH.chars[k]; if (!C) continue;
      const sp = spots[k], gy = typeof gY === 'function' ? gY(sp.x, sp.z) : 0;
      const sel = CH.active === k;
      C.model.visible = true;
      C.model.position.set(sp.x, gy, sp.z);
      const yawToCam = Math.atan2(cam.position.x - sp.x, cam.position.z - sp.z);
      const bodyYaw = yawToCam + sp.yawOff;
      C.model.rotation.set(0, bodyYaw, 0);
      weights(C, dt, _wIdleOnly);
      C.mixer.update(dt);
      C.inner.position.set(0, C.baseY, 0);
      C.inner.rotation.set(sp.leanX, 0, sp.leanZ);

      const B = C.bones;
      if (B.Hips && B.LeftArm && B.RightArm) {
        updateOne(C.model); updateOne(C.inner); updateOne(B.Hips);
        updateOne(B.Spine); updateOne(B.Spine1); updateOne(B.Spine2); updateOne(B.Neck); updateOne(B.Head);
        updateOne(B.LeftUpLeg); updateOne(B.LeftLeg); updateOne(B.RightUpLeg); updateOne(B.RightLeg);

        _dFwd.set(Math.sin(bodyYaw), 0, Math.cos(bodyYaw));
        _dRight.set(-_dFwd.z, 0, _dFwd.x);
        _dLeft.copy(_dRight).negate();
        const breath = Math.sin((tt || 0) * 1.7 + (k === 'lucy' ? 0 : 1.9)) * 0.011;

        if (k === 'lucy') {
          if (B.RightUpLeg && B.RightLeg) {
            rotW(B.RightUpLeg, _dRight, -0.16);
            rotW(B.RightLeg, _dRight, 0.26);
          }
          if (B.Spine1) rotW(B.Spine1, _dRight, -0.06);
          if (B.Head) rotW(B.Head, up, 0.16);
          updateOne(B.Spine2);
          updateOne(B.LeftShoulder); updateOne(B.LeftArm); updateOne(B.LeftForeArm); updateOne(B.LeftHand);
          updateOne(B.RightShoulder); updateOne(B.RightArm); updateOne(B.RightForeArm); updateOne(B.RightHand);
          _dHips.setFromMatrixPosition(B.Hips.matrixWorld);
          _dPalm.set(cp.x - 1.56, gy + 0.77 + breath * 0.3, cp.z + 0.74);
          _dPole.copy(_dHips).addScaledVector(_dLeft, 0.55).addScaledVector(up, 0.08).addScaledVector(_dFwd, -0.25);
          ik2(B.LeftArm, B.LeftForeArm, B.LeftHand, _dPalm, _dPole);
          _dDir.set(0.4, -0.82, -0.4).normalize();
          orientHand(B, 'Left', _dDir, _dFwd);
          _dPalm.copy(_dHips).addScaledVector(_dRight, 0.20).addScaledVector(up, 0.03 + breath).addScaledVector(_dFwd, 0.08);
          _dPole.copy(_dHips).addScaledVector(_dRight, 0.68).addScaledVector(up, 0.06).addScaledVector(_dFwd, -0.18);
          ik2(B.RightArm, B.RightForeArm, B.RightHand, _dPalm, _dPole);
          _dDir.copy(_dLeft).multiplyScalar(0.55).addScaledVector(up, -0.78).addScaledVector(_dFwd, 0.25).normalize();
          orientHand(B, 'Right', _dDir, _dFwd);
          curlHand(C, 'Left', 0.22); curlHand(C, 'Right', 0.45);
        } else {
          if (B.LeftUpLeg && B.LeftLeg) {
            rotW(B.LeftUpLeg, _dRight, -0.14);
            rotW(B.LeftLeg, _dRight, 0.22);
          }
          if (B.Spine1) rotW(B.Spine1, _dRight, -0.05);
          if (B.Head) rotW(B.Head, up, -0.20);
          updateOne(B.Spine2);
          updateOne(B.LeftShoulder); updateOne(B.LeftArm); updateOne(B.LeftForeArm); updateOne(B.LeftHand);
          updateOne(B.RightShoulder); updateOne(B.RightArm); updateOne(B.RightForeArm); updateOne(B.RightHand);
          _dHips.setFromMatrixPosition(B.Hips.matrixWorld);
          _dPalm.set(cp.x + 1.18, gy + 0.90 + breath * 0.3, cp.z + 0.88);
          _dPole.copy(_dHips).addScaledVector(_dRight, 0.56).addScaledVector(up, 0.04).addScaledVector(_dFwd, -0.28);
          ik2(B.RightArm, B.RightForeArm, B.RightHand, _dPalm, _dPole);
          _dDir.set(-0.35, -0.85, -0.38).normalize();
          orientHand(B, 'Right', _dDir, _dFwd);
          _dPalm.copy(_dHips).addScaledVector(_dLeft, 0.21).addScaledVector(up, -0.07 + breath).addScaledVector(_dFwd, 0.09);
          _dPole.copy(_dHips).addScaledVector(_dLeft, 0.52).addScaledVector(up, -0.04).addScaledVector(_dFwd, -0.22);
          ik2(B.LeftArm, B.LeftForeArm, B.LeftHand, _dPalm, _dPole);
          _dDir.copy(up).multiplyScalar(-0.92).addScaledVector(_dFwd, 0.30);
          orientHand(B, 'Left', _dDir, _dFwd);
          curlHand(C, 'Left', 0.38); curlHand(C, 'Right', 0.24);
        }
      }

      // Whisper-subtle selection ground ring (no loud disc)
      const ring = dioRings[k];
      ring.visible = sel;
      if (sel) {
        ring.position.set(sp.x, gy + 0.02, sp.z);
        ring.material.color.setHex(0xff6f91);
        ring.material.opacity = 0.28 + 0.14 * Math.sin((tt || 0) * 3.2);
        ring.scale.setScalar(1.0);
      }
    }
    updateDioramaTags(showTags);
  }

  function updateDioramaTags(preShow) {
    if (!inTitleDiorama || !CH.ready || typeof heroCar === 'undefined' || !heroCar) return;
    let showTags = preShow;
    if (showTags === undefined) {
      const hs = window.__viHud ? __viHud.state : { started: true };
      if (!_dioMenuEl) _dioMenuEl = document.getElementById('vi-menu');
      const paneOpen = _dioMenuEl && _dioMenuEl.querySelector('.pane.show');
      showTags = !hs.started && !paneOpen && !hs.mapOpen && (!window.__viBoot || __viBoot.isReady());
      if (_dioShowCache !== showTags) { _dioShowCache = showTags; dioWrap.classList.toggle('show', !!showTags); }
    }
    if (!showTags) return;
    cam.updateMatrixWorld(false);
    const iw = innerWidth, ih = innerHeight;
    for (const k of ['lucy', 'jason']) {
      const C = CH.chars[k], tag = dioTags[k];
      if (!C || !tag) continue;
      const st = _dioTagState[k];
      const p = C.model.position, sel = CH.active === k;
      _dProj.set(p.x, p.y + ROSTER[k].height + 0.18, p.z).project(cam);
      if (_dProj.z < 1) {
        const nx = Math.round((_dProj.x * 0.5 + 0.5) * iw * 2) * 0.5;
        const ny = Math.round((-_dProj.y * 0.5 + 0.5) * ih * 2) * 0.5;
        if (st.x !== nx) { st.x = nx; tag.style.left = nx + 'px'; }
        if (st.y !== ny) { st.y = ny; tag.style.top = ny + 'px'; }
        if (st.vis !== true) { st.vis = true; tag.style.display = 'block'; }
        if (st.sel !== sel) {
          st.sel = sel;
          tag.classList.toggle('sel', sel);
          if (!st.sm) st.sm = tag.querySelector('small');
          if (st.sm) st.sm.textContent = sel ? 'ACTIVE' : 'SELECT';
        }
      } else if (st.vis !== false) {
        st.vis = false;
        tag.style.display = 'none';
      }
    }
  }

  /* ---------- per-frame ---------- */
  const tmp = new V3(), tmp2 = new V3(), up = new V3(0, 1, 0), fwd = new V3(), right = new V3(), left = new V3();
  const _hips = new V3(), _freeL = new V3(), _freeR = new V3(), _dirL = new V3(), _dirR = new V3(), _tPt = new V3();
  const _rT = new V3(), _lT = new V3(), _gf = new V3(), _gfR = new V3(), _gfL = new V3(), _upL = new V3();
  const _cf = new V3(), _cr = new V3(), _sock = new V3(), _thigh = new V3(), _thighS = new V3(), _shin = new V3();
  const _spAxis = new V3(), _wl = new V3(), _wr = new V3();
  const _wState = { idle: 0, walk: 0, run: 0, dance: 0 };
  const _wIdleOnly = { idle: 1 };
  let lastFaceYaw = 0, swayYaw = 0, swayPitch = 0, lastPitch = 0, animClock = 0;
  const _handPosW = new V3(), _handQuatW = new Q(), _chestPosW = new V3(), _plInvM = new THREE.Matrix4(), _plInvQ = new Q();
  function weights(C, dt, want) {
    for (const k in C.acts) { const a = C.acts[k]; a.weight += ((want[k] || 0) - a.weight) * Math.min(1, dt * 10); }
  }
  function tick(dt, tt) {
    animClock += dt;
    const hs = window.__viHud ? __viHud.state : { started: true };
    if (!hs.started) {
      stepTitleDiorama(dt, tt || animClock);
      return;
    }
    if (inTitleDiorama) exitTitleDiorama();

    const C = CH.ready && CH.chars[CH.active]; if (!C) return;
    const B = C.bones, m = C.inner;
    const driving = S.inCar && (S.carState === 'driving' || S.carState === 'entering');
    fwd.set(Math.sin(pl.rotation.y), 0, Math.cos(pl.rotation.y)); right.set(-fwd.z, 0, fwd.x); left.copy(right).negate();

    // Realistic slow-motion articulated death collapse when HP <= 0
    if (S.hp <= 0) {
      stepDeath(C, B, m, dt, driving);
      return;
    }
    if (death) resetAfterRespawn();
    m.rotation.set(0, 0, 0);

    if (!driving) {
      // ---- on foot: locomotion blend, stride-matched ----
      const v = S.vel ? Math.hypot(S.vel.x, S.vel.z) : 0;
      if (v > 0.3) CH.dance = false;
      _wState.idle = 0; _wState.walk = 0; _wState.run = 0; _wState.dance = 0;
      if (CH.dance) _wState.dance = 1;
      else if (v < 0.25) _wState.idle = 1;
      else if (v < 2.6) { const k = clampN((v - 0.25) / 1.2, 0, 1); _wState.idle = 1 - k; _wState.walk = k; }
      else { const k = clampN((v - 2.6) / 1.6, 0, 1); _wState.walk = 1 - k; _wState.run = k; }
      weights(C, dt, _wState);
      if (C.acts.walk) C.acts.walk.timeScale = clampN(v / C.walkV, 0.6, 1.8);
      if (C.acts.run) C.acts.run.timeScale = clampN(v / C.runV, 0.7, 2.2);
      m.position.y = C.baseY; m.position.z = 0;
      C.mixer.update(dt);
      m.updateMatrixWorld(true);
      // airborne: tuck the legs a little (hip flexion forward, knees back)
      if (!S.ground && B.LeftUpLeg) {
        rotW(B.LeftUpLeg, right, 0.5); rotW(B.LeftLeg, left, 0.8);
        rotW(B.RightUpLeg, right, 0.5); rotW(B.RightLeg, left, 0.8);
      }

      // Compute organic turn-inertia lag, breathing heave, stride bob & landing dip
      let dYaw = pl.rotation.y - lastFaceYaw;
      dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
      lastFaceYaw = pl.rotation.y;
      const dPit = (S.pitch || 0) - lastPitch; lastPitch = S.pitch || 0;
      swayYaw = clampN(swayYaw * Math.max(0, 1 - dt * 9) + dYaw * 0.55, -0.22, 0.22);
      swayPitch = clampN(swayPitch * Math.max(0, 1 - dt * 9) + dPit * 0.45, -0.15, 0.15);

      const moveK = clampN(v / 4.5, 0, 1);
      const sprintK = clampN((v - 5.2) / 2.4, 0, 1) * (1 - S.aim);
      const breath = Math.sin(animClock * 2.15) * 0.008 * (1 - S.aim * 0.5);
      const bobX = Math.sin(S.ph || 0) * (0.018 + sprintK * 0.024) * moveK * (1 - S.aim * 0.78);
      const bobY = Math.abs(Math.cos(S.ph || 0)) * (0.022 + sprintK * 0.028) * moveK * (1 - S.aim * 0.78);
      const landDip = Math.sin(((S.land || 0) / 0.3) * Math.PI) * 0.055;
      const rollSway = Math.sin(S.ph || 0) * (0.045 + sprintK * 0.08) * moveK * (1 - S.aim * 0.8);

      // Measure live animated skinned Spine2 height delta so weapons ride the REAL breathing/walking torso!
      let chestBobY = 0;
      if (B.Spine2) {
        B.Spine2.getWorldPosition(_chestPosW);
        const relChest = _chestPosW.y - pl.position.y;
        const baseChest = ROSTER[C.key].height * 0.72;
        chestBobY = clampN((relChest - baseChest) * 0.75, -0.14, 0.14);
      }

      if (!CH.dance && gun.visible) {
        const wId = window.__viWeapons && window.__viWeapons.getActive ? window.__viWeapons.getActive().id : 'smg';
        const oneHandIdle = (wId === 'grenade' || wId === 'pistol') && S.aim < 0.22 && S.rel <= 0;
        const tw = (pl.upper ? pl.upper.rotation.y : 0);
        rotW(B.Spine1, up, tw * 0.45);
        updateOne(B.Spine2);
        rotW(B.Spine2, up, tw * 0.45);
        if (S.aim > 0.2) rotW(B.Spine2, right, S.pitch * 0.35 * S.aim);
        // Only update the 2 shoulder->hand chains (6 bones) instead of entire 80-bone skeleton!
        updateOne(B.LeftShoulder); updateOne(B.LeftArm); updateOne(B.LeftForeArm); updateOne(B.LeftHand);
        updateOne(B.RightShoulder); updateOne(B.RightArm); updateOne(B.RightForeArm); updateOne(B.RightHand);

        B.Hips.getWorldPosition(_hips);
        const walkSw = Math.sin(S.ph || 0) * Math.min(1, v / 2.2) * (0.16 + sprintK * 0.12);

        if (oneHandIdle) {
          _freeL.copy(_hips).addScaledVector(left, 0.31).addScaledVector(up, -0.08 + breath).addScaledVector(fwd, 0.08 - walkSw);
          _freeR.copy(_hips).addScaledVector(right, 0.30).addScaledVector(up, (wId === 'pistol' ? -0.02 : -0.07) + breath - landDip).addScaledVector(fwd, (wId === 'pistol' ? 0.17 : 0.11) + walkSw);
          ik2(B.LeftArm, B.LeftForeArm, B.LeftHand, _freeL, tmp2.copy(_hips).addScaledVector(left, 0.65).addScaledVector(up, -0.15).addScaledVector(fwd, -0.35));
          ik2(B.RightArm, B.RightForeArm, B.RightHand, _freeR, tmp.copy(_hips).addScaledVector(right, 0.65).addScaledVector(up, -0.18).addScaledVector(fwd, -0.35));
          _dirL.copy(up).multiplyScalar(-0.92).addScaledVector(fwd, 0.32 - walkSw * 0.8);
          orientHand(B, 'Left', _dirL, fwd);
          if (wId === 'pistol') _dirR.copy(fwd).multiplyScalar(0.85).addScaledVector(up, -0.52).normalize();
          else _dirR.copy(up).multiplyScalar(-0.78).addScaledVector(fwd, 0.62 + walkSw).normalize();
          orientHand(B, 'Right', _dirR, wId === 'pistol' ? up : fwd);
          curlHand(C, 'Right', 0.90); curlHand(C, 'Left', 0.34);

          B.RightHand.updateMatrixWorld(true);
          B.RightHand.getWorldPosition(_handPosW);
          B.RightHand.getWorldQuaternion(_handQuatW);
          _handPosW.addScaledVector(_dirR, wId === 'pistol' ? 0.085 : 0.055);
          pl.upper.updateMatrixWorld(true);
          _plInvM.copy(pl.upper.matrixWorld).invert();
          gun.position.copy(_handPosW).applyMatrix4(_plInvM);
          _tPt.copy(_handPosW).addScaledVector(_dirR, 1.0);
          gun.updateMatrixWorld(true);
          gun.lookAt(_tPt);
          gun.rotateZ(rollSway * 0.5);
        } else {
          if (S.aim < 0.22) {
            if (wId === 'rpg') {
              gun.position.set(-0.26 + bobX * 0.7, 0.43 + chestBobY + breath - bobY * 0.6 - landDip, 0.06);
              gun.rotation.set(-0.06 + swayPitch, 0.06 + swayYaw, rollSway * 0.6);
            } else if (wId === 'minigun') {
              gun.position.set(-0.18 + bobX * 0.8, 0.06 + chestBobY + breath - bobY * 0.7 - landDip, 0.25);
              gun.rotation.set(0.14 + swayPitch, 0.16 + swayYaw, rollSway * 0.5);
            } else {
              gun.position.set(
                gun.position.x + bobX + sprintK * 0.05,
                gun.position.y + chestBobY + breath - bobY - landDip - sprintK * 0.04,
                Math.max(gun.position.z, 0.26) - sprintK * 0.03
              );
              gun.rotation.x += swayPitch + sprintK * 0.18 - bobY * 1.4;
              gun.rotation.y += swayYaw + sprintK * 0.36;
              gun.rotation.z += rollSway + sprintK * 0.16;
            }
          } else {
            gun.position.y += breath * 0.6 + chestBobY * 0.45 - landDip * 0.5;
            gun.position.x += bobX * 0.35;
          }

          pl.upper.updateMatrixWorld(true);
          gripR.getWorldPosition(_rT);
          (S.rel > 0 && typeof magGripSocket !== 'undefined' ? magGripSocket : gripL).getWorldPosition(_lT);
          ik2(B.RightArm, B.RightForeArm, B.RightHand, _rT, tmp.copy(_hips).addScaledVector(right, 0.65).addScaledVector(up, -0.35).addScaledVector(fwd, -0.35));
          ik2(B.LeftArm, B.LeftForeArm, B.LeftHand, _lT, tmp2.copy(_hips).addScaledVector(left, 0.65).addScaledVector(up, -0.35).addScaledVector(fwd, -0.35));
          _gf.set(0, 0, 1).transformDirection(gun.matrixWorld);
          _gfR.copy(_gf).addScaledVector(up, -0.18);
          _gfL.copy(_gf).addScaledVector(right, 0.35).addScaledVector(up, -0.10);
          _upL.copy(up).addScaledVector(left, 0.35);
          orientHand(B, 'Right', _gfR, up);
          orientHand(B, 'Left', _gfL, _upL);
          curlHand(C, 'Right', 0.88); curlHand(C, 'Left', 0.84);
        }
      } else {
        if (!CH.dance && B.Hips && B.LeftArm && B.RightArm) {
          B.Hips.getWorldPosition(_hips);
          const walkSw = Math.sin(S.ph || 0) * Math.min(1, v / 2.2) * 0.16;
          _freeL.copy(_hips).addScaledVector(left, 0.31).addScaledVector(up, -0.08 + breath).addScaledVector(fwd, 0.08 - walkSw);
          _freeR.copy(_hips).addScaledVector(right, 0.31).addScaledVector(up, -0.08 + breath).addScaledVector(fwd, 0.08 + walkSw);
          ik2(B.LeftArm, B.LeftForeArm, B.LeftHand, _freeL, tmp2.copy(_hips).addScaledVector(left, 0.65).addScaledVector(up, -0.15).addScaledVector(fwd, -0.35));
          ik2(B.RightArm, B.RightForeArm, B.RightHand, _freeR, tmp.copy(_hips).addScaledVector(right, 0.65).addScaledVector(up, -0.15).addScaledVector(fwd, -0.35));
          _dirL.copy(up).multiplyScalar(-0.92).addScaledVector(fwd, 0.32 - walkSw * 0.8);
          _dirR.copy(up).multiplyScalar(-0.92).addScaledVector(fwd, 0.32 + walkSw * 0.8);
          orientHand(B, 'Left', _dirL, fwd);
          orientHand(B, 'Right', _dirR, fwd);
        }
        curlHand(C, 'Left', 0.34); curlHand(C, 'Right', 0.34);
      }
      if (B.Head) { let e = (S.yaw + Math.PI) - pl.rotation.y; e = Math.atan2(Math.sin(e), Math.cos(e)); rotW(B.Head, up, clampN(e, -0.9, 0.9) * 0.5); }
    } else {
      // ---- seated: legs forward, hands on the wheel (zero allocations, minimal matrix updates!) ----
      weights(C, dt, _wIdleOnly); C.mixer.update(dt);
      const car = S.inCar;
      // Update only car root + seat/wheel sockets + player root instead of full 200-node car+skeleton tree!
      updateOne(car.g);
      if (car._ph && car._ph.body) updateOne(car._ph.body);
      updateOne(car.seatSocket);
      updateOne(car.steerPivot); updateOne(car.wheelL); updateOne(car.wheelR);
      updateOne(pl); updateOne(m); updateOne(B.Hips);
      _cf.set(0, 0, 1).transformDirection(car.g.matrixWorld);
      _cr.set(-_cf.z, 0, _cf.x);
      _hips.setFromMatrixPosition(B.Hips.matrixWorld);
      _sock.setFromMatrixPosition(car.seatSocket.matrixWorld);
      m.position.y += (_sock.y + 0.08 - _hips.y) / (pl.matrixWorld.getMaxScaleOnAxis() || 1);
      m.position.z = -0.12;
      updateOne(m); updateOne(B.Hips);
      updateOne(B.LeftUpLeg); updateOne(B.LeftLeg); updateOne(B.LeftFoot);
      updateOne(B.RightUpLeg); updateOne(B.RightLeg); updateOne(B.RightFoot);
      updateOne(B.Spine); updateOne(B.Spine1); updateOne(B.Spine2); updateOne(B.Head);
      _thigh.copy(_cf).multiplyScalar(0.95).addScaledVector(up, 0.12);
      _shin.copy(_cf).multiplyScalar(0.55).addScaledVector(up, -0.85);
      _thighS.copy(_thigh).addScaledVector(_cr, 0.08);
      aimBone(B.LeftUpLeg, B.LeftLeg, _thighS); aimBone(B.LeftLeg, B.LeftFoot, _shin);
      _thighS.copy(_thigh).addScaledVector(_cr, -0.08);
      aimBone(B.RightUpLeg, B.RightLeg, _thighS); aimBone(B.RightLeg, B.RightFoot, _shin);
      _spAxis.crossVectors(up, _cf).normalize();
      rotW(B.Spine, _spAxis, -0.18);
      updateOne(B.Spine1); updateOne(B.Spine2);
      updateOne(B.LeftShoulder); updateOne(B.LeftArm); updateOne(B.LeftForeArm); updateOne(B.LeftHand);
      updateOne(B.RightShoulder); updateOne(B.RightArm); updateOne(B.RightForeArm); updateOne(B.RightHand);
      _wl.setFromMatrixPosition(car.wheelL.matrixWorld); _wr.setFromMatrixPosition(car.wheelR.matrixWorld);
      _hips.setFromMatrixPosition(B.Hips.matrixWorld);
      ik2(B.LeftArm, B.LeftForeArm, B.LeftHand, _wl, tmp.copy(_hips).addScaledVector(_cr, -0.65).addScaledVector(up, -0.45).addScaledVector(_cf, -0.25));
      ik2(B.RightArm, B.RightForeArm, B.RightHand, _wr, tmp2.copy(_hips).addScaledVector(_cr, 0.65).addScaledVector(up, -0.45).addScaledVector(_cf, -0.25));
      curlHand(C, 'Left', 0.82); curlHand(C, 'Right', 0.82);
      if (B.Head) { let e = (S.yaw + Math.PI) - car.g.rotation.y; e = Math.atan2(Math.sin(e), Math.cos(e)); rotW(B.Head, up, clampN(e, -0.8, 0.8) * 0.4 + (car.steerAng || 0) * 0.5); }
    }
  }
  const prev = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try { tick(dt, tt); } catch (e) { console.warn('vi-character', e); }
  };
  window.__viChar = { state: CH, setActive, ik2, aimBone, bake, boneMap, rotW, resetAfterRespawn, updateDioramaTags, isTitleDiorama: () => inTitleDiorama, get current() { return CH.chars[CH.active] || null; } };
})();
