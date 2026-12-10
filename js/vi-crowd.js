/* vi-crowd.js — real people for the streets and the YEN NEETHI stage.
 *
 *  Cast: 12 Microsoft Rocketbox avatars (MIT licence, assets/models/crowd/{f01..m20}.glb) with their
 *  native motion-capture clips (anims-f.glb / anims-m.glb: walk, run, idle, look-around, dancing,
 *  cheering, clapping, talking, texting). No retargeting: the clips were authored on this rig.
 *
 *  - Pedestrians: every street NPC from game.html keeps its game logic (loop path, panic, hit
 *    boxes, ragdoll launch); its procedural mesh is hidden (still used for ray hits) and a skinned
 *    person follows it with stride-matched walk / run. On death the mixer freezes and the body
 *    blends into a limp pose while the game's fall / ragdoll moves the root.
 *  - Stage crowd: ~84 people in front of the stage dance / cheer / clap. They are game NPCs too
 *    (n.hold = true, pushed into npcs + targets) so shooting, explosions and cars kill them and
 *    count as civilian kills. Shots nearby make them flee from the player; when it calms down
 *    they wander back to their spot and resume.
 *  - Off-screen or distant people are not animated; > 45 m away they animate at a lower rate.
 * Exposes window.__viCrowd. Disable with ?vi-off=crowd.
 */
(() => {
  'use strict';
  if (typeof THREE === 'undefined' || typeof npcs === 'undefined' || /[?&]vi-off=[^&]*crowd/.test(location.search)) return;
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const CAST = { f: ['f01', 'f03', 'f08', 'f12', 'f17', 'fp02'], m: ['m01', 'm04', 'm10', 'm16', 'm17', 'm20'] };
  const BASE = 'assets/models/crowd/';
  const ST = { ready: false, peds: [], crowd: [], templates: {}, clips: {}, speeds: {}, visible: 0, animated: 0 };

  const ld = new THREE.GLTFLoader(); { const dl = window.__viDracoShared(); ld.setDRACOLoader(dl); }
  const load = u => new Promise((res, rej) => ld.load(u, res, undefined, rej));

  /* ---------- skinned clone (r128 has no SkeletonUtils) ---------- */
  function cloneSkinned(src) {
    const dst = src.clone(true), a = [], b = [];
    src.traverse(o => a.push(o)); dst.traverse(o => b.push(o));
    const map = new Map(a.map((o, i) => [o, b[i]]));
    b.forEach((o, i) => {
      if (!o.isSkinnedMesh) return;
      const s = a[i].skeleton;
      o.bind(new THREE.Skeleton(s.bones.map(x => map.get(x)), s.boneInverses), a[i].bindMatrix);
    });
    return dst;
  }

  /* ---------- clips: keep rotations + vertical Bip01 walk-bounce (strip horizontal root drift!) ---------- */
  const _rootWalkSpeed = {};
  function clipsFor(id, lib, rigScene, tpl) {
    const bip = tpl.getObjectByName('Bip01'), rigBip = rigScene.getObjectByName('Bip01');
    const bip0 = bip ? bip.position.clone() : new V3();
    const rigBip0 = rigBip ? rigBip.position.clone() : new V3();
    const dyBip = bip0.y - rigBip0.y;
    const pel = tpl.getObjectByName('Bip01_Pelvis'), rigPel = rigScene.getObjectByName('Bip01_Pelvis');
    const dPel = pel && rigPel ? pel.position.clone().sub(rigPel.position) : new V3();
    const out = {};
    for (const c of lib) {
      const name = c.name.replace(/^[fm]_/, '');
      const tracks = [];
      for (const t of c.tracks) {
        if (t.name.endsWith('.position')) {
          if (/^Bip01\.position$/.test(t.name)) {
            // Measure authentic ground-truth mocap travel distance along Z before locking horizontal X/Z in-place!
            const src = t.values;
            if (src.length >= 6 && (name === 'walk_neutral_01' || name === 'run_neutral')) {
              const dist = Math.hypot(src[src.length - 3] - src[0], src[src.length - 1] - src[2]);
              const spd = dist / Math.max(0.1, c.duration);
              if (spd > 0.6 && spd < 7.5) _rootWalkSpeed[id[0] + (name === 'run_neutral' ? 'run' : 'walk')] = spd;
            }
            const v = src.slice();
            for (let i = 0; i < v.length; i += 3) {
              v[i] = bip0.x;
              v[i + 1] = v[i + 1] + dyBip; // preserve real human vertical walk bob!
              v[i + 2] = bip0.z;
            }
            tracks.push(new THREE.VectorKeyframeTrack(t.name, t.times, v));
          } else if (/Bip01_Pelvis\.position$/.test(t.name)) {
            const v = t.values.slice();
            for (let i = 0; i < v.length; i += 3) { v[i] += dPel.x; v[i + 1] += dPel.y; v[i + 2] += dPel.z; }
            tracks.push(new THREE.VectorKeyframeTrack(t.name, t.times, v));
          }
          continue;
        }
        if (!t.name.endsWith('.scale')) tracks.push(t);
      }
      out[name] = new THREE.AnimationClip(name, c.duration, tracks);
    }
    return out;
  }

  // Calibrate exact sole-to-ground offset per avatar across walk_neutral_01 so shoes NEVER sink or float!
  const _soleY = {};
  function calibrateSole(id, tpl, clip) {
    if (!clip) return 0;
    const m = cloneSkinned(tpl);
    const mixer = new THREE.AnimationMixer(m), act = mixer.clipAction(clip); act.play();
    const bones = ['Bip01_L_Toe0', 'Bip01_R_Toe0', 'Bip01_L_Foot', 'Bip01_R_Foot'].map(n => m.getObjectByName(n)).filter(Boolean);
    if (!bones.length) { act.stop(); mixer.uncacheRoot(m); return 0; }
    let minY = Infinity;
    const p = new V3();
    for (let i = 0; i <= 18; i++) {
      mixer.setTime((i / 18) * clip.duration);
      m.updateMatrixWorld(true);
      for (const b of bones) {
        b.getWorldPosition(p);
        if (p.y < minY) minY = p.y;
      }
    }
    // Use actual lowest toe joint (or ankle - 7cm) so shoe soles rest 100% flush on the y=0.15 concrete pavers!
    const toeBones = ['Bip01_L_Toe0', 'Bip01_R_Toe0'].map(n => m.getObjectByName(n)).filter(Boolean);
    const useBones = toeBones.length ? toeBones : bones;
    minY = Infinity;
    for (let i = 0; i <= 14; i++) {
      mixer.setTime((i / 14) * clip.duration);
      m.updateMatrixWorld(true);
      for (const b of useBones) { b.getWorldPosition(p); if (p.y < minY) minY = p.y; }
    }
    act.stop(); mixer.uncacheRoot(m);
    const wantMin = toeBones.length ? 0.022 : 0.085;
    return Number.isFinite(minY) ? Math.max(-0.08, Math.min(0.06, wantMin - minY)) : 0;
  }

  // ground speed of a locomotion clip: mean backward speed of the planted foot in the model frame
  function strideSpeed(model, clip) {
    const mixer = new THREE.AnimationMixer(model), act = mixer.clipAction(clip); act.play();
    const L = model.getObjectByName('Bip01_L_Foot'), R = model.getObjectByName('Bip01_R_Foot');
    if (!L || !R) return 0;
    const steps = 90, dt = clip.duration / steps, inv = new THREE.Matrix4(), p = new V3(), sm = [];
    for (let i = 0; i <= steps; i++) {
      mixer.setTime(i * dt); model.updateMatrixWorld(true); inv.copy(model.matrixWorld).invert();
      L.getWorldPosition(p).applyMatrix4(inv); const ly = p.y, lz = p.z;
      R.getWorldPosition(p).applyMatrix4(inv); sm.push([ly, lz, p.y, p.z]);
    }
    act.stop(); mixer.uncacheRoot(model);
    // support foot = the lower foot at each sample (robust to heel lift on these clips)
    let sum = 0, n = 0;
    for (let i = 1; i < sm.length; i++) {
      const o = sm[i][0] < sm[i][2] ? 0 : 2;
      if ((sm[i - 1][0] < sm[i - 1][2] ? 0 : 2) !== o) continue;
      sum += (sm[i][o + 1] - sm[i - 1][o + 1]) / dt; n++;
    }
    const v = n ? Math.abs(sum / n) : 0;
    return v > 0.3 && v < 9 ? v : 0;
  }

  /* ---------- one person ---------- */
  const noRay = () => {};
  const _fq = new Q(), _fAxisZ = new V3(0, 0, 1), _fAxisY = new V3(0, 1, 0), _fAxisX = new V3(1, 0, 0);
  function collectFingers(root) {
    const out = [];
    root.traverse(o => {
      if (!o.isBone) return;
      const nm = o.name;
      if (/Finger[1-4]/.test(nm)) {
        const seg = /Finger[1-4]2/.test(nm) ? 3 : /Finger[1-4]1/.test(nm) ? 2 : 1;
        out.push({ b: o, thumb: false, seg, side: /_L_| L /.test(nm) ? 1 : -1 });
      } else if (/Finger0/.test(nm)) {
        const seg = /Finger02/.test(nm) ? 3 : /Finger01/.test(nm) ? 2 : 1;
        out.push({ b: o, thumb: true, seg, side: /_L_| L /.test(nm) ? 1 : -1 });
      }
    });
    return out;
  }
  function curlFingers(P, amt) {
    if (!P.fingers || !P.fingers.length) return;
    for (let i = 0; i < P.fingers.length; i++) {
      const f = P.fingers[i];
      if (f.thumb) {
        _fq.setFromAxisAngle(_fAxisY, f.side * amt * (f.seg === 1 ? 0.22 : 0.30));
        f.b.quaternion.multiply(_fq);
      } else {
        const a = amt * (f.seg === 1 ? 0.42 : f.seg === 2 ? 0.62 : 0.48);
        _fq.setFromAxisAngle(_fAxisZ, -a);
        f.b.quaternion.multiply(_fq);
      }
    }
  }
  // Fix Rocketbox walk/run A-pose arm abduction (brings arms close to hips with natural bent elbows!)
  // Zero-alloc, chain-only matrix update (updates only the ~8 torso/arm bones instead of all 80 bones + 30 fingers = 20x faster!)
  const _armP = new V3(), _elP = new V3(), _haP = new V3(), _armDir = new V3(), _wantArm = new V3(), _rootQ = new Q(), _invRootQ = new Q();
  function buildBoneChain(root, leaf) {
    const chain = [];
    for (let b = leaf; b && b !== root; b = b.parent) chain.push(b);
    chain.reverse();
    return chain;
  }
  function updateBoneChain(root, chain) {
    for (let i = 0; i < chain.length; i++) {
      const b = chain[i];
      b.updateMatrix();
      if (b.parent) b.matrixWorld.multiplyMatrices(b.parent.matrixWorld, b.matrix);
      else b.matrixWorld.copy(b.matrix);
    }
  }
  function aimLocalFast(bone, child, dirG, gq) {
    _armP.setFromMatrixPosition(bone.matrixWorld);
    _elP.setFromMatrixPosition(child.matrixWorld);
    _dir.copy(dirG).applyQuaternion(gq).normalize();
    _q.setFromUnitVectors(_elP.sub(_armP).normalize(), _dir);
    bone.getWorldQuaternion(_w); _w.premultiply(_q);
    bone.parent.getWorldQuaternion(_pq); bone.quaternion.copy(_pq.invert().multiply(_w));
    bone.updateMatrix();
    bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
    child.updateMatrix();
    child.matrixWorld.multiplyMatrices(bone.matrixWorld, child.matrix);
  }
  function relaxOneArm(ua, fa, ha, sgn, pullIn, elbowBend) {
    if (!ua || !fa || !ha) return;
    _armP.setFromMatrixPosition(ua.matrixWorld);
    _elP.setFromMatrixPosition(fa.matrixWorld);
    _armDir.copy(_elP).sub(_armP).applyQuaternion(_invRootQ).normalize();
    _wantArm.set(_armDir.x * (1 - pullIn), Math.min(-0.82, _armDir.y - 0.16), _armDir.z + (elbowBend > 0.5 ? 0.12 : 0.05)).normalize();
    aimLocalFast(ua, fa, _wantArm, _rootQ);
    ha.updateMatrix();
    ha.matrixWorld.multiplyMatrices(fa.matrixWorld, ha.matrix);
    _elP.setFromMatrixPosition(fa.matrixWorld);
    _haP.setFromMatrixPosition(ha.matrixWorld);
    _armDir.copy(_haP).sub(_elP).applyQuaternion(_invRootQ).normalize();
    _wantArm.set(_armDir.x * 0.55 - sgn * 0.06, _armDir.y * (elbowBend > 0.5 ? 0.55 : 0.92), _armDir.z + elbowBend).normalize();
    aimLocalFast(fa, ha, _wantArm, _rootQ);
  }
  function relaxArms(P, root, running) {
    const ab = P.armBones; if (!ab || !ab.la || !ab.ra) return;
    // Update root + only the two shoulder-to-hand bone chains (zero 80-bone recursion, zero GC!)
    root.updateMatrix();
    if (root.parent) root.matrixWorld.multiplyMatrices(root.parent.matrixWorld, root.matrix);
    else root.matrixWorld.copy(root.matrix);
    if (ab.lChain) updateBoneChain(root, ab.lChain);
    if (ab.rChain) updateBoneChain(root, ab.rChain);
    root.getWorldQuaternion(_rootQ);
    _invRootQ.copy(_rootQ).invert();
    const pullIn = running ? 0.48 : 0.62;
    const elbowBend = running ? 0.72 : 0.24;
    relaxOneArm(ab.la, ab.lf, ab.lh, 1, pullIn, elbowBend);
    relaxOneArm(ab.ra, ab.rf, ab.rh, -1, pullIn, elbowBend);
  }
  function person(id) {
    const tpl = ST.templates[id], inner = cloneSkinned(tpl);
    // CRITICAL PERF: Hide skeleton root bone(s) from Three.js projectObject() traversal!
    // Object3D.updateMatrixWorld() & Skeleton.update() ignore bone.visible, so skinning is 100%
    // unaffected, while projectObject() skips traversing all 80 child bones per ped (-69% At CPU!).
    inner.traverse(o => {
      if (o.isMesh) o.raycast = noRay;
      if (o.isBone && (!o.parent || !o.parent.isBone)) o.visible = false;
    });
    const holder = new THREE.Group(); holder.add(inner); holder.name = 'viPerson';
    const mixer = new THREE.AnimationMixer(inner), acts = {};
    const fingers = collectFingers(inner);
    const la = inner.getObjectByName('Bip01_L_UpperArm'), lf = inner.getObjectByName('Bip01_L_Forearm'), lh = inner.getObjectByName('Bip01_L_Hand');
    const ra = inner.getObjectByName('Bip01_R_UpperArm'), rf = inner.getObjectByName('Bip01_R_Forearm'), rh = inner.getObjectByName('Bip01_R_Hand');
    const armBones = {
      la, lf, lh, ra, rf, rh,
      lChain: lh ? buildBoneChain(holder, lh) : null,
      rChain: rh ? buildBoneChain(holder, rh) : null
    };
    const baseY = _soleY[id] || 0;
    inner.position.y = baseY;
    const P = { id, g: id[0], holder, inner, baseY, mixer, acts, fingers, fingersFrozen: false, lastDist: 0, armBones, cur: null, acc: 0, frame: (Math.random() * 4) | 0, deadT: -1, limp: null, ragBones: null };
    return P;
  }
  function act(P, name) {
    let a = P.acts[name];
    if (!a) { const c = ST.clips[P.id][name]; if (!c) return null; a = P.acts[name] = P.mixer.clipAction(c); }
    return a;
  }
  function play(P, name, fade, time) {
    if (P.cur === name) return P.acts[name];
    const a = act(P, name); if (!a) return null;
    const prev = P.cur && P.acts[P.cur];
    a.reset(); a.enabled = true; a.setEffectiveWeight(1); a.timeScale = 1;
    if (time != null) a.time = time % a.getClip().duration;
    a.play();
    if (prev && fade > 0) prev.crossFadeTo(a, fade, false); else if (prev) prev.stop();
    P.cur = name; return a;
  }

  /* ---------- varied natural collapse & dynamic airborne ragdoll (never rigid starfish T-pose) ---------- */
  const _a = new V3(), _b = new V3(), _q = new Q(), _w = new Q(), _pq = new Q(), _gq = new Q(), _dir = new V3();
  function aimLocal(bone, child, dirG, gq) {
    bone.updateMatrixWorld(true);
    bone.getWorldPosition(_a); child.getWorldPosition(_b);
    _dir.copy(dirG).applyQuaternion(gq).normalize();
    _q.setFromUnitVectors(_b.sub(_a).normalize(), _dir);
    bone.getWorldQuaternion(_w); _w.premultiply(_q);
    bone.parent.getWorldQuaternion(_pq); bone.quaternion.copy(_pq.invert().multiply(_w));
    bone.updateMatrixWorld(true);
  }
  // 3 distinct realistic human ground-collapse silhouettes!
  // Note: when fallen on back (g.rotation.x = -1.52), local +Y points along the ground toward head,
  // local -Y points along the ground toward feet, local -Z presses DOWN into asphalt, +Z points UP!
  // Keeping Z <= 0.12 ensures arms and legs rest naturally FLAT on the asphalt (never sticking straight up!)
  const LIMP_PRESETS = [
    // Preset 0: Sprawled on back, right forearm bent across ribs, left elbow bent beside waist, left knee gently bent
    [
      ['Bip01_L_UpperArm', 'Bip01_L_Forearm', [0.55, -0.78, -0.06]], ['Bip01_L_Forearm', 'Bip01_L_Hand', [0.22, -0.94, 0.04]],
      ['Bip01_R_UpperArm', 'Bip01_R_Forearm', [-0.42, -0.84, 0.06]], ['Bip01_R_Forearm', 'Bip01_R_Hand', [0.58, -0.58, 0.14]],
      ['Bip01_L_Thigh', 'Bip01_L_Calf', [0.28, -0.88, 0.18]], ['Bip01_L_Calf', 'Bip01_L_Foot', [0.16, -0.96, -0.16]],
      ['Bip01_R_Thigh', 'Bip01_R_Calf', [-0.14, -0.98, 0.02]], ['Bip01_R_Calf', 'Bip01_R_Foot', [-0.22, -0.97, -0.06]]
    ],
    // Preset 1: Relaxed back-side slump, one arm bent near shoulder on pavement, other tucked near hip
    [
      ['Bip01_L_UpperArm', 'Bip01_L_Forearm', [0.76, 0.25, -0.08]], ['Bip01_L_Forearm', 'Bip01_L_Hand', [0.32, 0.88, -0.05]],
      ['Bip01_R_UpperArm', 'Bip01_R_Forearm', [-0.36, -0.90, -0.04]], ['Bip01_R_Forearm', 'Bip01_R_Hand', [0.18, -0.92, 0.08]],
      ['Bip01_L_Thigh', 'Bip01_L_Calf', [0.18, -0.94, 0.10]], ['Bip01_L_Calf', 'Bip01_L_Foot', [0.26, -0.94, -0.10]],
      ['Bip01_R_Thigh', 'Bip01_R_Calf', [-0.28, -0.88, 0.16]], ['Bip01_R_Calf', 'Bip01_R_Foot', [-0.14, -0.95, -0.16]]
    ],
    // Preset 2: Loose collapse with both elbows softly bent resting on pavement
    [
      ['Bip01_L_UpperArm', 'Bip01_L_Forearm', [0.46, -0.85, -0.04]], ['Bip01_L_Forearm', 'Bip01_L_Hand', [-0.35, -0.84, 0.12]],
      ['Bip01_R_UpperArm', 'Bip01_R_Forearm', [-0.68, -0.58, -0.08]], ['Bip01_R_Forearm', 'Bip01_R_Hand', [-0.55, 0.42, -0.06]],
      ['Bip01_L_Thigh', 'Bip01_L_Calf', [0.16, -0.97, 0.04]], ['Bip01_L_Calf', 'Bip01_L_Foot', [0.24, -0.96, -0.06]],
      ['Bip01_R_Thigh', 'Bip01_R_Calf', [-0.26, -0.90, 0.14]], ['Bip01_R_Calf', 'Bip01_R_Foot', [-0.16, -0.96, -0.12]]
    ]
  ].map(preset => preset.map(([b, c, d]) => [b, c, new V3(...d)]));

  function freeze(P) {
    const snap = []; P.inner.traverse(o => { if (o.isBone) snap.push([o, o.quaternion.clone(), o.position.clone()]); });
    P.mixer.stopAllAction(); P.cur = null;
    for (const [b, q, p] of snap) { b.quaternion.copy(q); b.position.copy(p); }
  }
  function startLimp(P, root) {
    const bones = [];
    root.updateMatrixWorld(true); root.getWorldQuaternion(_gq);
    const gq = _gq.clone();
    const start = new Map();
    P.inner.traverse(o => { if (o.isBone) start.set(o, o.quaternion.clone()); });
    const side = Math.random() < 0.5 ? 1 : -1;
    const preset = LIMP_PRESETS[(Math.random() * LIMP_PRESETS.length) | 0];
    for (const [bn, cn, d] of preset) {
      const b = P.inner.getObjectByName(bn), c = P.inner.getObjectByName(cn);
      if (b && c) {
        const dv = d.clone();
        if (side < 0) dv.x = -dv.x;
        aimLocal(b, c, dv, gq);
      }
    }
    const spine = P.inner.getObjectByName('Bip01_Spine1') || P.inner.getObjectByName('Bip01_Spine');
    const head = P.inner.getObjectByName('Bip01_Head'), neck = P.inner.getObjectByName('Bip01_Neck');
    const applyAxis = (bone, ax, ang) => {
      if (!bone) return;
      _q.setFromAxisAngle(ax.clone().applyQuaternion(gq), ang);
      bone.getWorldQuaternion(_w); _w.premultiply(_q);
      bone.parent.getWorldQuaternion(_pq); bone.quaternion.copy(_pq.invert().multiply(_w));
    };
    applyAxis(spine, new V3(0, 1, 0), 0.22 * side);
    applyAxis(head, new V3(0, 0, 1), 0.58 * side);
    applyAxis(neck, new V3(1, 0, 0), -0.28);
    curlFingers(P, 0.72);
    for (const [b, q0] of start) { const q1 = b.quaternion.clone(); bones.push([b, q0, q1]); b.quaternion.copy(q0); }
    P.limp = { bones, k: 0, side };
    // Cache key ragdoll limb bones for dynamic airborne flail during vehicle/explosion launch
    P.ragBones = {
      la: P.inner.getObjectByName('Bip01_L_UpperArm'), ra: P.inner.getObjectByName('Bip01_R_UpperArm'),
      lf: P.inner.getObjectByName('Bip01_L_Forearm'),  rf: P.inner.getObjectByName('Bip01_R_Forearm'),
      lt: P.inner.getObjectByName('Bip01_L_Thigh'),    rt: P.inner.getObjectByName('Bip01_R_Thigh'),
      lc: P.inner.getObjectByName('Bip01_L_Calf'),     rc: P.inner.getObjectByName('Bip01_R_Calf')
    };
  }
  function stepLimp(P, n, dt) {
    const L = P.limp; if (!L) return;
    // Keep body resting flush on street surface once collapsed (undo ped standing offset)
    if (P.inner.position.y < -0.02) P.inner.position.y += (0 - P.inner.position.y) * Math.min(1, dt * 8);
    if (L.k < 1) {
      L.k = Math.min(1, L.k + dt / 0.42);
      const e = 1 - Math.pow(1 - L.k, 3);
      for (const [b, q0, q1] of L.bones) b.quaternion.copy(q0).slerp(q1, e);
    }
    // Dynamic airborne ragdoll limb inertia when launched by car or explosion
    const airborne = n.ragdoll && n.g.position.y > 0.45 && (Math.abs(n.vy) > 0.8 || Math.hypot(n.vx, n.vz) > 2.0);
    if (airborne && P.ragBones) {
      const w = Math.sin(P.deadT * 14) * 0.28;
      const rb = P.ragBones;
      const nudge = (b, ax, ang) => { if (!b) return; _q.setFromAxisAngle(ax, ang * dt * 8); b.quaternion.multiply(_q); };
      nudge(rb.la, _fAxisZ, w); nudge(rb.ra, _fAxisZ, -w);
      nudge(rb.lf, _fAxisZ, -Math.abs(w) * 0.8); nudge(rb.rf, _fAxisZ, -Math.abs(w) * 0.8);
      nudge(rb.lc, _fAxisZ, Math.abs(w) * 0.9); nudge(rb.rc, _fAxisZ, -Math.abs(w) * 0.6);
    }
  }

  /* ---------- per-person animation update with visibility + distance LOD + per-frame budget ---------- */
  const frus = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere(new V3(), 1.2);
  let frameNo = 0, limpBudget = 3, animBudget = 20;
  /* Hard distance cull. The frustum test below only gates the *animation* update — an
     off-screen or 200 m away pedestrian still kept root.visible = true and therefore
     still cost a skinned draw call. At 4x CPU throttle the frame is draw-call bound
     (measured: hiding 75% of meshes = +58%, quartering pixels = +0%), so every skinned
     mesh we stop submitting is worth real milliseconds. Beyond this radius a 1.7 m
     figure is a couple of pixels, so dropping it is invisible. */
  let pedCull = 85;
  function setPedCull(tier) {
    pedCull = tier === 'discrete' ? 120 : tier === 'integrated' ? 85 : 70;
  }
  function setFingersFrozen(P, frozen) {
    if (P.fingersFrozen === frozen || !P.fingers || !P.fingers.length) return;
    P.fingersFrozen = frozen;
    for (let i = 0; i < P.fingers.length; i++) {
      const b = P.fingers[i].b;
      if (frozen) { b.updateMatrix(); b.matrixAutoUpdate = false; }
      else b.matrixAutoUpdate = true;
    }
  }
  function shouldAnimate(P, root, dt) {
    if (!P.holder.visible) return 0;
    sph.center.copy(root.position); sph.center.y += 0.9;
    const dx = sph.center.x - cam.position.x, dy = sph.center.y - cam.position.y, dz = sph.center.z - cam.position.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    // Frustum + distance cull MUST hide root.visible — previously setting root.visible=true BEFORE
    // checking frus.intersectsSphere overrode vi-perf's frustum culling and rendered ~15 behind-camera peds!
    if (d2 > pedCull * pedCull || !frus.intersectsSphere(sph)) {
      if (root.visible) root.visible = false;
      return 0;
    }
    if (!root.visible) root.visible = true;
    const d = Math.sqrt(d2);
    P.lastDist = d;
    setFingersFrozen(P, d > 15);
    ST.visible++;
    P.acc += dt;
    const every = d > 52 ? 4 : d > 26 ? 2 : 1;
    if ((frameNo + P.frame) % every) return 0;
    if (ST.animated >= animBudget && d > 20) return 0;
    const t = P.acc; P.acc = 0; ST.animated++;
    return t;
  }

  /* ---------- pedestrians (purge dead procedural fallback meshes & free ~135MB dead VRAM!) ---------- */
  function hideProcedural(g, keep) {
    const dead = [];
    for (let i = 0; i < g.children.length; i++) {
      const ch = g.children[i];
      if (!keep.has(ch)) dead.push(ch);
    }
    for (let i = 0; i < dead.length; i++) {
      const ch = dead[i];
      g.remove(ch);
      ch.traverse(o => {
        if (!o.isMesh) return;
        const m = o.material;
        if (m && !Array.isArray(m) && m.dispose && m.userData && m.userData._disposable) m.dispose();
      });
    }
    // Single lightweight invisible hit cylinder for bullet/car raycasts (replaces ~35 dead meshes per NPC!)
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.name = 'viPedHit';
    g.add(proxy);
    // Keep dummy limb handles so any legacy code touching g.A/g.L never throws
    const dummy = () => [new THREE.Object3D(), new THREE.Object3D()];
    g.A = dummy(); g.L = dummy(); g.E = dummy(); g.K = dummy(); g.H = dummy(); g.F = dummy();
  }
  function purgeFallbackNpcTextures() {
    try {
      const caches = [typeof faceTexCache !== 'undefined' && faceTexCache, typeof hairTexCache !== 'undefined' && hairTexCache, typeof denimCache !== 'undefined' && denimCache];
      for (const c of caches) {
        if (!c) continue;
        for (const k in c) { if (c[k] && c[k].dispose) c[k].dispose(); delete c[k]; }
      }
    } catch (e) {}
  }
  // High-quality mipmapped downscaler for small Rocketbox crowd textures (1024 -> 512 desktop / 256 mobile: -95 MB VRAM, zero visual loss!)
  const isMobileCrowd = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const CROWD_TEX_MAX = isMobileCrowd ? 256 : 512;
  const _downscaledTex = new Set();
  function capCrowdTex(tex) {
    if (!tex || !tex.image || _downscaledTex.has(tex)) return;
    _downscaledTex.add(tex);
    const img = tex.image;
    const w = img.width || 0, h = img.height || 0;
    if (w <= CROWD_TEX_MAX && h <= CROWD_TEX_MAX) return;
    try {
      const sc = CROWD_TEX_MAX / Math.max(w, h);
      const nw = Math.max(64, Math.round(w * sc)), nh = Math.max(64, Math.round(h * sc));
      const cv2 = document.createElement('canvas'); cv2.width = nw; cv2.height = nh;
      const ctx2 = cv2.getContext('2d');
      ctx2.imageSmoothingEnabled = true; ctx2.imageSmoothingQuality = 'high';
      ctx2.drawImage(img, 0, 0, nw, nh);
      tex.image = cv2;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.needsUpdate = true;
    } catch (e) {}
  }
  function dressPed(n, i) {
    const list = i % 2 ? CAST.m : CAST.f, id = list[(i >> 1) % list.length];
    const P = person(id);
    P.inner.position.y = P.baseY; // calibrated shoe soles flush on the y=0.15 sidewalk surface!
    P.inner.rotation.y = 0;
    const keep = new Set(); P.holder.traverse(o => keep.add(o));
    n.g.add(P.holder);
    hideProcedural(n.g, keep);
    n.viP = P;
    // walk the loop at the clip's exact mocap speed (± 10 %) so feet plant solidly with zero sliding!
    const wv = ST.speeds[P.g + 'walk'] || 1.38;
    n.s = Math.sign(n.s || 1) * wv * rnd(0.90, 1.10);
    play(P, 'walk_neutral_01', 0, Math.random() * 2);
    P.mixer.update(0.016); relaxArms(P, n.g, false); curlFingers(P, 0.48);
    ST.peds.push(n);
  }
  function updPed(n, dt) {
    const P = n.viP, g = n.g;
    if (n.dead) {
      if (P.deadT < 0) {
        if (limpBudget <= 0) return; // stagger mass ragdoll setups across frames (zero freeze on crowd ram!)
        limpBudget--; P.deadT = 0; freeze(P); startLimp(P, g);
        if (n._inst && ST.instanced) { setCpuPartsVisible(n, true); zeroInstanced(n); } // Round-4: CPU path owns the corpse (street twin of stage hook)
      }
      P.deadT += dt;
      if (g.visible) stepLimp(P, n, dt);
      return;
    }
    if (P.deadT >= 0) { P.deadT = -1; P.limp = null; P.inner.position.y = P.baseY; play(P, 'walk_neutral_01', 0, Math.random()); P._animT = 1; P.mixer.update(0.016); relaxArms(P, g, false); curlFingers(P, 0.48); }
    const t = shouldAnimate(P, g, dt); P._animT = t;
    if (n._inst && ST.instanced) {
      const _pmul = n.panic > 0 ? 2.4 : 1, _v = Math.abs(n.s) * _pmul * (n.flinch > 0 ? 0.25 : 1);
      const _idle = (n.idle || 0) > 0 && !(n.panic > 0);
      const _run = !_idle && _v > 2.6;
      const _name = _idle ? IDLE_CLIPS[(n.idleKind || 0) % IDLE_CLIPS.length] : (_run ? 'run_neutral' : 'walk_neutral_01');
      const _rate = _idle ? 1 : Math.min(2.2, Math.max(0.45, _v / (ST.speeds[P.g + (_run ? 'run' : 'walk')] || (_run ? 3.6 : 1.35))));
      if (driveInstanced(n, _name, t, _rate)) return; // Round-4 A3.1 street extension (false -> CPU below)
    }
    if (!t) return;
    const pmul = n.panic > 0 ? 2.4 : 1, v = Math.abs(n.s) * pmul * (n.flinch > 0 ? 0.25 : 1);
    /* Idle scenarios. game.html stops advancing the pedestrian along its ring for a few
       seconds and sets n.idleKind; here that turns into one of the four idle clips the
       Rocketbox cast ships with. Panic cancels it — a fleeing pedestrian does not stop to
       check their phone. */
    const idle = (n.idle || 0) > 0 && !(n.panic > 0);
    const run = !idle && v > 2.6;
    const name = idle ? IDLE_CLIPS[(n.idleKind || 0) % IDLE_CLIPS.length]
                      : (run ? 'run_neutral' : 'walk_neutral_01');
    const a = play(P, name, idle ? 0.35 : 0.25);
    if (a) {
      if (idle) a.timeScale = 1;
      else {
        const base = ST.speeds[P.g + (run ? 'run' : 'walk')] || (run ? 3.6 : 1.35);
        a.timeScale = Math.min(2.2, Math.max(0.45, v / base));
      }
    }
    P.mixer.update(t);
    if (P.lastDist < 28) relaxArms(P, g, run);
    if (P.lastDist < 15) curlFingers(P, run ? 0.78 : 0.48);
  }

  /* ---------- stage crowd ---------- */
  const STAGE_DANCE = ['dancing_cool', 'dancing_neutral', 'cheer_01', 'claphands_01', 'dancing_cool', 'cheer_01'];
  /* Idle scenarios a street pedestrian can stop and perform. All four ship with the
     Rocketbox cast, so no extra assets. */
  const IDLE_CLIPS = ['idle_look_around_01', 'cell_phone_textmessage', 'gestic_talk_neutral_01', 'idle_neutral_01'];
  const proxyGeo = new THREE.CylinderGeometry(0.26, 0.26, 1.76, 8).translate(0, 0.88, 0);
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  function spots(n) {
    // jittered rows facing the stage (stage front edge at z ≈ 326), denser near the barrier
    const out = [];
    let tries = 0;
    while (out.length < n && tries++ < n * 60) {
      const z = 324.5 - Math.pow(Math.random(), 1.6) * 19, half = 16 - (324.5 - z) * 0.12, x = rnd(-half, half);
      if (out.every(p => (p.x - x) ** 2 + (p.z - z) ** 2 > 0.8 * 0.8)) out.push({ x, z });
    }
    return out;
  }
  function makeCrowd(count) {
    const pts = spots(count);
    pts.forEach((p, i) => {
      const list = i % 2 ? CAST.m : CAST.f, id = list[(i * 7 + (i >> 1)) % list.length];
      const P = person(id);
      const g = new THREE.Group(); g.rotation.order = 'YXZ'; g.name = 'viCrowd';
      const ry = rnd(-0.35, 0.35) - Math.atan2(p.x, 340 - p.z) * 0.6;
      g.position.set(p.x, 0, p.z); g.rotation.y = ry;
      g.add(P.holder);
      const proxy = new THREE.Mesh(proxyGeo, proxyMat); g.add(proxy);
      const dummy = () => [new THREE.Object3D(), new THREE.Object3D()];
      g.A = dummy(); g.L = dummy(); g.E = dummy(); g.K = dummy(); g.H = dummy(); g.F = dummy();
      const n = { g, cx: 0, cz: 0, t: 0, s: 0, ph: 0, dead: 0, hp: 100, flinch: 0, panic: 0, fallRoll: 0, ragdoll: false, vx: 0, vy: 0, vz: 0, spinX: 0, spinY: 0, spinZ: 0,
        hold: true, crowd: true, home: { x: p.x, z: p.z, ry }, mood: STAGE_DANCE[i % STAGE_DANCE.length], calm: 0, viP: P };
      g.userData.kind = 'npc'; g.userData.npc = n;
      scene.add(g); targets.push(g); npcs.push(n);
      play(P, n.mood, 0, Math.random() * 20);
      P.mixer.update(0.016); curlFingers(P, 0.45);
      ST.crowd.push(n);
    });
  }
  const _v = new V3();
  /* ============ Round-3 A3.1: instanced stage crowd (baked bone textures) ============
   * The stage crowd (~108 skinned dancers) cost ~330 draw calls + 330 skeleton
   * flattens/bone-texture uploads + per-ped mixers every frame — at 4x throttle
   * that is ~58ms of the ~84ms stage frame (ablation oracle, Round 3). Replacement:
   * for each avatar bake every needed clip's boneMatrices at 30fps into one float
   * DataTexture; render each body part as ONE InstancedMesh (11 draws total for the
   * stage set) whose vertex shader fetches baked bones with texelFetch — the same
   * LBS math three.js itself uses for bone textures. Per frame CPU per ped collapses
   * to: root compose (already computed by gameplay) + 1 phase float.
   * Bounds (sign-off list): phase quantised to the 1/30s bake grid (<=1/60s pose
   * shift); clip switches hard-cut instead of 0.3s crossfade (rare: panic/return only);
   * runtime finger curl not reproduced (fingers frozen >15m already; baked mocap
   * fingers). Death/limp/revive stay on the CPU skinned path. Any failure -> CPU path. */
  const _instM1 = new THREE.Matrix4(), _instM2 = new THREE.Matrix4(), _instZero = new THREE.Matrix4().makeScale(0, 0, 0);
  const _f32 = new Float32Array(1), _u32 = new Uint32Array(_f32.buffer);
  function _toHalf(v) { // float32 -> float16 bits (round-to-nearest-even, standard bit algorithm)
    _f32[0] = v;
    const x = _u32[0];
    const sign = (x >> 16) & 0x8000;
    let e = ((x >> 23) & 0xff) - 112;
    let m = x & 0x7fffff;
    if (e >= 31) return sign | 0x7c00;
    if (e <= 0) {
      if (e < -10) return sign;
      m |= 0x800000;
      const shift = 14 - e;
      let h = m >> shift;
      const rem = m & ((1 << shift) - 1);
      const halfway = 1 << (shift - 1);
      if (rem > halfway || (rem === halfway && (h & 1))) h++;
      return sign | h;
    }
    let h = sign | (e << 10) | (m >> 13);
    const rem = m & 0x1fff;
    if (rem > 0x1000 || (rem === 0x1000 && (h & 1))) h++;
    return h;
  }
  const INST_CLIPS = ['run_neutral', 'walk_neutral_01', 'idle_look_around_01', 'cell_phone_textmessage', 'gestic_talk_neutral_01', 'idle_neutral_01'];
  function patchInstancedSkin(mat, bakeTex, bindMat) {
    const orig = mat.onBeforeCompile;
    const bindInv = bindMat.clone().invert();
    mat.onBeforeCompile = (shader) => {
      if (orig) orig(shader);
      shader.uniforms.uBoneTex = { value: bakeTex };
      shader.uniforms.uBindMat = { value: bindMat };
      shader.uniforms.uBindInv = { value: bindInv };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 skinIndex; attribute vec4 skinWeight;
          attribute float aPhase; attribute float aClipBase; attribute float aClipFrames;
          uniform sampler2D uBoneTex; uniform mat4 uBindMat; uniform mat4 uBindInv;
          mat4 getBakedBone(int row, float boneF){
            int b = int(boneF + 0.5);
            return mat4(
              texelFetch(uBoneTex, ivec2(b*4+0, row), 0), texelFetch(uBoneTex, ivec2(b*4+1, row), 0),
              texelFetch(uBoneTex, ivec2(b*4+2, row), 0), texelFetch(uBoneTex, ivec2(b*4+3, row), 0));
          }
          int bakedRow(){ return int(aClipBase + mod(floor(aPhase * 30.0 + 0.5), aClipFrames) + 0.5); }`)
        .replace('#include <skinning_vertex>', `
          { int row = bakedRow();
            vec4 skinVertex = uBindMat * vec4( transformed, 1.0 );
            vec4 skinned = vec4( 0.0 );
            skinned += getBakedBone(row, skinIndex.x) * skinVertex * skinWeight.x;
            skinned += getBakedBone(row, skinIndex.y) * skinVertex * skinWeight.y;
            skinned += getBakedBone(row, skinIndex.z) * skinVertex * skinWeight.z;
            skinned += getBakedBone(row, skinIndex.w) * skinVertex * skinWeight.w;
            transformed = ( uBindInv * skinned ).xyz; }`)
        .replace('#include <skinnormal_vertex>', `
          { int row = bakedRow();
            mat4 skinMatrix = mat4( 0.0 );
            skinMatrix += skinWeight.x * getBakedBone(row, skinIndex.x);
            skinMatrix += skinWeight.y * getBakedBone(row, skinIndex.y);
            skinMatrix += skinWeight.z * getBakedBone(row, skinIndex.z);
            skinMatrix += skinWeight.w * getBakedBone(row, skinIndex.w);
            skinMatrix = uBindInv * skinMatrix * uBindMat;
            objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
            #ifdef USE_TANGENT
              objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
            #endif
          }`);
    };
    mat.customProgramCacheKey = () => 'viInstCrowdA31';
    mat.needsUpdate = true;
  }
  function initInstancedCrowd() {
    const FPS = 30;
    const byAvatar = {};
    for (const n of ST.crowd.concat(ST.peds)) { if (n.viP) (byAvatar[n.viP.id] = byAvatar[n.viP.id] || []).push(n); } // Round-4: stage crowd + street peds share the bake
    const avatars = Object.keys(byAvatar);
    if (!avatars.length) return null;
    const group = new THREE.Group(); group.name = 'viInstCrowd';
    const A = {};
    for (const id of avatars) {
      const tpl = ST.templates[id]; if (!tpl) continue;
      let bones = 0;
      tpl.traverse(o => { if (o.isSkinnedMesh && o.skeleton) bones = Math.max(bones, o.skeleton.bones.length); });
      const hasCrowd = byAvatar[id].some(n => n.crowd);
      const clipNames = [...new Set((hasCrowd ? STAGE_DANCE : []).concat(INST_CLIPS))].filter(cn => ST.clips[id] && ST.clips[id][cn]); // Round-4: street-only avatars skip dance clips (bake memory)
      const clips = {}; const rows = []; let totalFrames = 0;
      for (const cn of clipNames) {
        const clip = ST.clips[id][cn];
        const frames = Math.max(1, Math.floor(clip.duration * FPS) + 1);
        const clone = cloneSkinned(tpl);
        const mixer = new THREE.AnimationMixer(clone);
        const act = mixer.clipAction(clip); act.play();
        let skel = null;
        clone.traverse(o => { if (!skel && o.isSkinnedMesh) skel = o.skeleton; });
        const arr = new Float32Array(frames * bones * 16);
        for (let k = 0; k < frames; k++) {
          act.time = k / FPS; mixer.update(0); clone.updateMatrixWorld(true);
          if (skel) { skel.update(); arr.set(skel.boneMatrices, k * bones * 16); }
        }
        clips[cn] = { base: totalFrames, frames, dur: clip.duration };
        rows.push(arr); totalFrames += frames;
      }
      /* Round-15: half-float bake storage. Float32 bakes were 187MB CPU+GPU (45% of
       * JS heap — mem-256 profile GC-thrashed). fp16 relative error ~2^-11 on bone
       * matrix entries (~1-3mm at rig scale, sign-off bound, gate-verified). */
      const data = new Uint16Array(bones * 4 * totalFrames * 4);
      let off = 0;
      for (const a of rows) {
        for (let i = 0; i < a.length; i++) data[off + i] = _toHalf(a[i]);
        off += a.length;
      }
      const tex = new THREE.DataTexture(data, bones * 4, totalFrames, THREE.RGBAFormat, THREE.HalfFloatType);
      tex.userData = tex.userData || {}; tex.userData.__viBake = true; // Round-22: vi-perf frees CPU data after first upload (94MB)
      tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
      if (window.__viPerf && __viPerf.warmTexture) { try { __viPerf.warmTexture(tex); } catch (e) {} } // Round-6: custom uniform slot — queue explicitly or first-draw eats 200ms/teleport
      const tplParts = [];
      tpl.traverse(o => { if (o.isSkinnedMesh) tplParts.push(o); });
      const members = byAvatar[id];
      const meshes = [];
      for (let pi = 0; pi < tplParts.length; pi++) {
        const tp = tplParts[pi];
        const geo = tp.geometry.clone();
        const srcMat = Array.isArray(tp.material) ? tp.material[0] : tp.material;
        const mat = srcMat.clone();
        patchInstancedSkin(mat, tex, tp.bindMatrix.clone());
        const im = new THREE.InstancedMesh(geo, mat, members.length);
        im.name = 'viInstCrowd_' + id + '_' + pi;
        im.frustumCulled = false;
        im.castShadow = tp.castShadow;
        const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
        patchInstancedSkin(dm, tex, tp.bindMatrix.clone());
        im.customDepthMaterial = dm;
        im.userData.__noMerge = true;
        geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(members.length), 1).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('aClipBase', new THREE.InstancedBufferAttribute(new Float32Array(members.length), 1).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('aClipFrames', new THREE.InstancedBufferAttribute(new Float32Array(members.length), 1).setUsage(THREE.DynamicDrawUsage));
        group.add(im); meshes.push(im);
      }
      A[id] = { meshes, clips, members };
      members.forEach((n, slot) => { n._inst = { slot, avatar: A[id] }; });
    }
    scene.add(group);
    return { group, A };
  }
  function setCpuPartsVisible(n, vis) {
    const P = n.viP; if (!P || n._cpuShown === vis) return;
    n._cpuShown = vis;
    P.inner.traverse(o => { if (o.isSkinnedMesh) o.visible = vis; });
  }
  function zeroInstanced(n) {
    const inst = n._inst; if (!inst) return;
    for (const m of inst.avatar.meshes) { m.setMatrixAt(inst.slot, _instZero); m.instanceMatrix.needsUpdate = true; }
  }
  function driveInstanced(n, name, t, rate) {
    const P = n.viP, g = n.g, inst = n._inst;
    const ci = inst.avatar.clips[name];
    if (!ci) { n._inst = null; setCpuPartsVisible(n, true); return false; }
    setCpuPartsVisible(n, false);
    if (P._instClip !== name) {
      P._instClip = name; P._instPhase = 0;
      for (const m of inst.avatar.meshes) {
        m.geometry.getAttribute('aClipBase').setX(inst.slot, ci.base);
        m.geometry.getAttribute('aClipFrames').setX(inst.slot, ci.frames);
      }
    }
    if (t) {
      P._instPhase = ((P._instPhase || 0) + t * (rate || 1)) % ci.dur;
    }
    if (!g.visible || !g.parent) { zeroInstanced(n); return true; } // !parent = stream-detached: original hides by detachment, mirror it
    inst.avatar._shown = (inst.avatar._shown || 0) + 1; // Round-4: per-avatar submit gating (zero-scale instances still cost submission+vertex)
    g.updateMatrix(); P.holder.updateMatrix(); P.inner.updateMatrix();
    _instM1.multiplyMatrices(g.matrix, P.holder.matrix).multiply(P.inner.matrix);
    for (const m of inst.avatar.meshes) {
      m.setMatrixAt(inst.slot, _instM1);
      m.instanceMatrix.needsUpdate = true;
      const pa = m.geometry.getAttribute('aPhase');
      pa.setX(inst.slot, P._instPhase || 0); pa.needsUpdate = true;
      const ba = m.geometry.getAttribute('aClipBase'); if (ba) ba.needsUpdate = true;
      const fa = m.geometry.getAttribute('aClipFrames'); if (fa) fa.needsUpdate = true;
    }
    return true;
  }

  function updCrowdMember(n, dt) {
    const P = n.viP, g = n.g;
    if (n.dead) {
      if (P.deadT < 0) {
        if (limpBudget <= 0) return; // stagger mass stage-crowd ragdolls cleanly across frames!
        limpBudget--; P.deadT = 0; freeze(P); startLimp(P, g);
        if (n._inst && ST.instanced) { setCpuPartsVisible(n, true); zeroInstanced(n); } // Round-3: CPU path owns the corpse
      }
      P.deadT += dt; if (g.visible) stepLimp(P, n, dt);
      return;
    }
    if (P.deadT >= 0) { // the game revived the body off-screen: back to the spot
      P.deadT = -1; P.limp = null; g.position.set(n.home.x, 0, n.home.z); g.rotation.set(0, n.home.ry, 0); play(P, n.mood, 0, Math.random() * 10); P._animT = 1; P.mixer.update(0.016); curlFingers(P, 0.45);
    }
    let mode = 'dance', speed = 0;
    if (n.panic > 0) { mode = 'flee'; n.calm = 9 + Math.random() * 6; }
    else if (n.calm > 0) { n.calm -= dt; mode = 'idle'; }
    else if ((g.position.x - n.home.x) ** 2 + (g.position.z - n.home.z) ** 2 > 0.25) mode = 'return';
    if (mode === 'flee') {
      _v.set(g.position.x - S.pos.x, 0, g.position.z - S.pos.z); if (_v.lengthSq() < 1e-4) _v.set(rnd(-1, 1), 0, -1);
      _v.normalize(); _v.z -= 0.35; _v.normalize(); speed = 4.4;
      const yaw = Math.atan2(_v.x, _v.z); g.rotation.y += Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y)) * Math.min(1, dt * 6);
    } else if (mode === 'return') {
      _v.set(n.home.x - g.position.x, 0, n.home.z - g.position.z); _v.normalize(); speed = 1.3;
      const yaw = Math.atan2(_v.x, _v.z); g.rotation.y += Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y)) * Math.min(1, dt * 4);
    } else if (mode === 'dance') {
      const dAng = Math.atan2(Math.sin(n.home.ry - g.rotation.y), Math.cos(n.home.ry - g.rotation.y));
      /* Round-2: snap the exponential ease at convergence (1e-4 rad ≈ 0.03px at closest
       * range — rasterizer-identical). Without the snap rotation.y changes by <1ulp/frame
       * forever and still-detection (below) could never fire for dancers. */
      if (Math.abs(dAng) < 1e-4) g.rotation.y = n.home.ry;
      else g.rotation.y += dAng * Math.min(1, dt * 2);
    }
    if (speed) {
      const f = speed * dt, nx = g.position.x + Math.sin(g.rotation.y) * f, nz = g.position.z + Math.cos(g.rotation.y) * f;
      if (nz < 325 && nz > 240 && Math.abs(nx) < 120) { g.position.x = nx; g.position.z = nz; }
    }
    const t = shouldAnimate(P, g, dt); P._animT = t;
    const name = mode === 'flee' ? 'run_neutral' : mode === 'return' ? 'walk_neutral_01' : mode === 'idle' ? (n.home.x > 0 ? 'idle_look_around_01' : 'cell_phone_textmessage') : n.mood;
    if (n._inst && ST.instanced) {
      const rate = speed ? Math.min(2.2, Math.max(0.45, speed / (ST.speeds[P.g + (mode === 'flee' ? 'run' : 'walk')] || speed))) : 1;
      if (driveInstanced(n, name, t, rate)) return; // Round-3 A3.1 (false -> CPU fallback below)
    }
    if (!t) return;
    const a = play(P, name, 0.3);
    if (a && speed) a.timeScale = speed / (ST.speeds[P.g + (mode === 'flee' ? 'run' : 'walk')] || speed);
    P.mixer.update(t);
    if (P.lastDist < 15) curlFingers(P, mode === 'flee' ? 0.78 : 0.48);
  }

  /* ---------- load ---------- */
  const ids = [...CAST.f, ...CAST.m];
  Promise.all([load(BASE + 'anims-f.glb'), load(BASE + 'anims-m.glb'), ...ids.map(id => load(BASE + id + '.glb').catch(e => (console.warn('vi-crowd: ' + id, e), null)))]).then(([af, am, ...av]) => {
    ids.forEach((id, i) => {
      const g = av[i]; if (!g) return;
      const m = g.scene;
      m.traverse(o => {
        if (!o.isMesh) return;
        o.frustumCulled = false; o.receiveShadow = false;
        const mat = o.material;
        o.castShadow = !/opacity|head/.test(mat.name);
        mat.envMapIntensity = 0.55; mat.metalness = 0;
        if (/opacity/.test(mat.name)) { mat.transparent = false; mat.alphaTest = 0.45; mat.depthWrite = true; mat.side = THREE.DoubleSide; }
        if (mat.map) capCrowdTex(mat.map);
        if (mat.normalMap) capCrowdTex(mat.normalMap);
        if (mat.roughnessMap) capCrowdTex(mat.roughnessMap);
        /* Fresnel rim light. The city is dark and the cast is lit mostly from one side, so
           people read as flat silhouettes against the background. A view-dependent rim picks
           out the silhouette edge and makes them pop — without adding a light, which would
           force a shader recompile of the whole scene (the 8-second hitch). */
        mat.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <output_fragment>',
            `{
              vec3 viRimDir = normalize(vViewPosition);
              float viRim = pow(1.0 - clamp(dot(normalize(normal), viRimDir), 0.0, 1.0), 3.0);
              outgoingLight += vec3(0.30, 0.42, 0.62) * viRim * 1.55;
            }
            #include <output_fragment>`
          );
        };
        mat.needsUpdate = true;
      });
      ST.templates[id] = m;
      const lib = id[0] === 'f' ? af : am;
      ST.clips[id] = clipsFor(id, lib.animations, lib.scene, m);
      _soleY[id] = calibrateSole(id, m, ST.clips[id].walk_neutral_01);
    });
    for (const gk of ['f', 'm']) {
      const id = CAST[gk].find(x => ST.templates[x]); if (!id) continue;
      const P = person(id);
      // Prefer exact Bip01 root-motion travel speed from mocap; fall back to foot plant estimator
      const w = _rootWalkSpeed[gk + 'walk'] || strideSpeed(P.inner, ST.clips[id].walk_neutral_01);
      const r = _rootWalkSpeed[gk + 'run'] || strideSpeed(P.inner, ST.clips[id].run_neutral);
      ST.speeds[gk + 'walk'] = w > 0.9 && w < 2.2 ? w : 1.38;
      ST.speeds[gk + 'run'] = r > 2.5 && r < 6 ? r : 3.6;
    }
    // CAST filtered to what actually loaded
    CAST.f = CAST.f.filter(x => ST.templates[x]); CAST.m = CAST.m.filter(x => ST.templates[x]);
    if (!CAST.f.length && !CAST.m.length) return;
    if (!CAST.f.length) CAST.f = CAST.m; if (!CAST.m.length) CAST.m = CAST.f;
    npcs.slice().forEach((n, i) => { if (!n.hold) dressPed(n, i); });
    purgeFallbackNpcTextures();
    makeCrowd(108);
    if (window.__viStageCrowd) { __viStageCrowd.body.visible = false; __viStageCrowd.head.visible = false; }
    if (window.__viPerf && __viPerf.rewarmTextures) { try { __viPerf.rewarmTextures(); } catch (e) {} } // Round-3: async textures upload on budget, not first-sight
    try { ST.instanced = initInstancedCrowd(); } catch (e) { console.warn('vi-crowd instanced init failed, CPU path:', e); ST.instanced = null; } // Round-3 A3.1
    if (window.__viPerf && __viPerf.rewarmTextures) { try { __viPerf.rewarmTextures(); } catch (e) {} } // Round-6: bake textures (11-26MB each) must queue NOW, not first-draw at teleport arrival
    ST.ready = true;
  }).catch(e => console.warn('vi-crowd: load failed, keeping procedural people', e));

  /* ---------- scene-graph streaming ----------
     Distance culling sets root.visible = false, which stops the draw call but leaves the
     object in the scene graph. The renderer still walks every one of them each frame
     (projectObject returns early on !visible, but the walk itself is not free), and the
     measured cost is real: detaching the crowd and the cars from the graph entirely was
     worth +55% at 4x CPU throttle (5.1 -> 7.9 fps, H-3). Most of that is reachable by
     detaching only the ones already well past the cull radius — which is what this does.
     Hysteresis (detach past 1.6x pedCull, re-attach inside 1.25x) keeps a pedestrian
     walking along the boundary from thrashing add/remove every pass. */
  let streamTick = 0;
  function streamCrowd() {
    if (ST.stream === false) return;
    if ((streamTick++ % 20) !== 0) return;
    const cx = cam.position.x, cz = cam.position.z;
    const out2 = (pedCull * 1.6) * (pedCull * 1.6);
    const in2 = (pedCull * 1.25) * (pedCull * 1.25);
    const lists = [ST.peds, ST.crowd];
    for (let li = 0; li < lists.length; li++) {
      const L = lists[li];
      if (!L) continue;
      for (let i = 0; i < L.length; i++) {
        const g = L[i].g;
        if (!g) continue;
        const dx = g.position.x - cx, dz = g.position.z - cz;
        const d2 = dx * dx + dz * dz;
        if (g.parent) { if (d2 > out2) scene.remove(g); }
        else if (d2 < in2) scene.add(g);
      }
    }
  }

  /* Round-2 lossless still-freeze. Bones are written ONLY inside this tick (game.html
   * poses fallback peds only when !n.viP — audited). When a ped was not animated this
   * frame (mixer idle: _animT==0), fingers state is unchanged, and its root transform is
   * BIT-IDENTICAL to last frame, every matrixWorld in its subtree is already correct —
   * vi-perf's prune override skips the walk (the profile showed matrix updates ≈45% of
   * JS at the stage crowd). Any external move is caught by the transform compare. */
  /* Round-3 (research A3.10): r128's renderer calls Skeleton.update() per rendered
   * skinned mesh per frame — flattening every bone and re-uploading the whole bone
   * texture — even when nothing moved. For a still ped the resident bone texture is
   * already correct, so swap update() to a noop until the ped animates again.
   * Wake path: markStill recomputes every tick BEFORE render, restoring first. */
  function setSkeletonFrozen(P, frozen) {
    if (!P || P._skelFrozen === frozen) return;
    P._skelFrozen = frozen;
    if (!P._skins) {
      P._skins = [];
      P.inner.traverse(o => { if (o.isSkinnedMesh && o.skeleton) P._skins.push(o.skeleton); });
    }
    for (let i = 0; i < P._skins.length; i++) {
      const s = P._skins[i];
      if (frozen) { if (!s._viOrigUpdate) s._viOrigUpdate = s.update; s.update = function () {}; }
      else if (s._viOrigUpdate) s.update = s._viOrigUpdate;
    }
  }
  function markStill(n) {
    const P = n.viP, g = n.g;
    if (!P || !g) return;
    const instanced = !!(n._inst && ST.instanced && !n.dead);
    const still = instanced ? true : (!n.dead && g.visible && !P._animT && P.fingersFrozen === P._ff
      && g.position.x === P._px && g.position.y === P._py && g.position.z === P._pz
      && g.rotation.x === P._rx && g.rotation.y === P._ry && g.rotation.z === P._rz
      && g.quaternion.x === P._qx && g.quaternion.y === P._qy && g.quaternion.z === P._qz && g.quaternion.w === P._qw);
    g._viStill = !!still; // Round-3: instanced members' CPU subtrees never render (bones static) — walk always skippable
    setSkeletonFrozen(P, !!still && !instanced);
    P._px = g.position.x; P._py = g.position.y; P._pz = g.position.z;
    P._rx = g.rotation.x; P._ry = g.rotation.y; P._rz = g.rotation.z;
    P._qx = g.quaternion.x; P._qy = g.quaternion.y; P._qz = g.quaternion.z; P._qw = g.quaternion.w;
    P._ff = P.fingersFrozen;
  }

  /* ---------- per-frame ---------- */
  const prev = window.__viceTick;
  window.__viceTick = (dt, tm) => {
    if (prev) { try { prev(dt, tm); } catch (e) { console.warn(e); } }
    if (!ST.ready) return;
    try {
      frameNo++; ST.visible = 0; ST.animated = 0;
      limpBudget = 3;
      const tier = window.__viPerf && __viPerf.hwTier;
      animBudget = tier === 'discrete' ? 40 : tier === 'integrated' ? 28 : 20;
      setPedCull(tier);
      cam.updateMatrixWorld(); pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frus.setFromProjectionMatrix(pm);
      const d = Math.min(dt, 0.1);
      if (ST.instanced) for (const _id in ST.instanced.A) ST.instanced.A[_id]._shown = 0; // Round-4 submit gating reset
      for (const n of ST.peds) { updPed(n, d); markStill(n); }
      const nearStage = Math.hypot(cam.position.x, cam.position.z - 316) < 170;
      /* Was `n.g.visible = nearStage && n.g.visible`, which latched to false the first
         time the player left the stage and never came back. Recompute from distance
         every frame instead, and cull each member individually. */
      for (const n of ST.crowd) {
        const dd = Math.hypot(n.g.position.x - cam.position.x, n.g.position.z - cam.position.z);
        const show = nearStage && dd < pedCull;
        if (n.g.visible !== show) n.g.visible = show;
        if (show || n.dead) { updCrowdMember(n, d); markStill(n); }
        else if (n._inst && ST.instanced && !n.dead) zeroInstanced(n); // Round-3: scene-level instances need explicit hide (group visible flag does not reach them)
      }
      if (ST.instanced) for (const _id in ST.instanced.A) { const _A = ST.instanced.A[_id]; const _v = _A._shown > 0; for (const _m of _A.meshes) _m.visible = _v; } // Round-4: skip submitting zero-instance avatars
      streamCrowd();
    } catch (e) { console.warn('vi-crowd tick', e); }
  };
  window.__viCrowd = { state: ST, cloneSkinned, person, play, curlFingers, relaxArms, CAST };
})();
