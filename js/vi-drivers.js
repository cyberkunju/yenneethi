/* VI DRIVERS — Seated Rocketbox Public Traffic Drivers + Realistic GTA Carjacking
 *
 * - Populates every moving public traffic car (`traffic`) with a real skinned Rocketbox
 *   driver seated inside `car.seatSocket`, legs angled to pedals, spine reclined, and
 *   BOTH hands gripping `car.wheelL` / `car.wheelR` via 2-bone IK + curled fingers.
 * - When the player steals an occupied traffic car (`window.__viDrivers.carjack(car)`):
 *   brakes the vehicle, swings the driver door open, pulls/throws the driver out onto
 *   the asphalt with tumble physics + voice line, then has them scramble up and sprint
 *   away in panic as a live physical NPC!
 * Exposes window.__viDrivers.
 */
(() => {
  'use strict';
  if (typeof THREE === 'undefined' || typeof traffic === 'undefined' || /[?&]vi-off=[^&]*drivers/.test(location.search)) return;

  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const up = new V3(0, 1, 0), tmp = new V3(), tmp2 = new V3();
  const SHOUTS = [
    "Hey! That's my car!!",
    "Whoa! Take it — don't shoot!",
    "Are you crazy?! Somebody call 911!",
    "My Ferrari! Get out of there!",
    "Okay, okay, take the keys!!"
  ];

  const drivers = []; // { car, P, B, root, id, ejected, posedOnce, headPhase }
  const ejectedList = []; // { n, P, phase: 'thrown'|'getup'|'flee', t, gx, gz, vx, vy, vz, yaw, dirX, dirZ }
  let ready = false;
  let initialized = false;

  function getDriverBones(inner) {
    return {
      pelvis: inner.getObjectByName('Bip01_Pelvis'),
      spine: inner.getObjectByName('Bip01_Spine'),
      spine1: inner.getObjectByName('Bip01_Spine1'),
      head: inner.getObjectByName('Bip01_Head'),
      lThigh: inner.getObjectByName('Bip01_L_Thigh'),
      lCalf: inner.getObjectByName('Bip01_L_Calf'),
      lFoot: inner.getObjectByName('Bip01_L_Foot'),
      rThigh: inner.getObjectByName('Bip01_R_Thigh'),
      rCalf: inner.getObjectByName('Bip01_R_Calf'),
      rFoot: inner.getObjectByName('Bip01_R_Foot'),
      lUA: inner.getObjectByName('Bip01_L_UpperArm'),
      lFA: inner.getObjectByName('Bip01_L_Forearm'),
      lHa: inner.getObjectByName('Bip01_L_Hand'),
      rUA: inner.getObjectByName('Bip01_R_UpperArm'),
      rFA: inner.getObjectByName('Bip01_R_Forearm'),
      rHa: inner.getObjectByName('Bip01_R_Hand')
    };
  }

  function poseSeatedDriver(d, t) {
    const ch = window.__viChar, cr = window.__viCrowd;
    if (!ch || !ch.ik2 || !ch.aimBone || !ch.rotW || !cr) return;
    const { car, P, B } = d;
    if (!B.pelvis || !B.lUA || !B.rUA || !car.seatSocket || !car.wheelL || !car.wheelR) return;

    // Capture a clean upright neutral skeleton rest pose ONCE so repeated updates NEVER accumulate drift!
    if (!d.restPose) {
      const clipName = (cr.state.clips[d.id] && cr.state.clips[d.id].idle_look_around_01) ? 'idle_look_around_01' : 'walk_neutral_01';
      cr.play(P, clipName, 0, 0.05);
      P.mixer.update(0.016);
      P.mixer.stopAllAction();
      P.cur = null;
      d.restPose = [];
      P.inner.traverse(o => { if (o.isBone) d.restPose.push([o, o.quaternion.clone(), o.position.clone()]); });
    }
    for (let i = 0; i < d.restPose.length; i++) {
      const [b, q, p] = d.restPose[i];
      b.quaternion.copy(q);
      b.position.copy(p);
    }
    P.inner.position.set(0, 0, 0);
    P.inner.rotation.set(0, 0, 0);
    car.g.updateMatrixWorld(true);

    const cf = new V3(0, 0, 1).transformDirection(car.g.matrixWorld);
    const crLeft = new V3().crossVectors(up, cf).normalize(); // +X in car local = anatomical LEFT
    const crRight = crLeft.clone().negate();                  // -X in car local = anatomical RIGHT
    const sock = car.seatSocket.getWorldPosition(new V3());
    const hipsW = B.pelvis.getWorldPosition(new V3());

    // Seat hips snugly on the Ferrari bucket seat cushion so head aligns cleanly with headrest
    const sc = d.root.matrixWorld.getMaxScaleOnAxis() || 1;
    P.inner.position.y += (sock.y + 0.14 - hipsW.y) / sc;
    P.inner.position.z = 0.04;
    car.g.updateMatrixWorld(true);

    // Legs bent naturally forward toward the footwell pedals
    const thighDir = cf.clone().multiplyScalar(0.94).addScaledVector(up, 0.16);
    const shinDir = cf.clone().multiplyScalar(0.50).addScaledVector(up, -0.86);
    if (B.lThigh && B.lCalf) ch.aimBone(B.lThigh, B.lCalf, thighDir.clone().addScaledVector(crLeft, 0.09));
    if (B.rThigh && B.rCalf) ch.aimBone(B.rThigh, B.rCalf, thighDir.clone().addScaledVector(crRight, 0.09));
    if (B.lCalf && B.lFoot) ch.aimBone(B.lCalf, B.lFoot, shinDir);
    if (B.rCalf && B.rFoot) ch.aimBone(B.rCalf, B.rFoot, shinDir);

    // Slight sporty seatback recline BACKWARD against the headrest (same axis as vi-character.js!)
    if (B.spine) ch.rotW(B.spine, crLeft, -0.15);
    if (B.spine1) ch.rotW(B.spine1, crLeft, -0.05);
    car.g.updateMatrixWorld(true);

    // Both hands locked onto real steering-wheel sockets with natural outward elbow poles
    const wL = car.wheelL.getWorldPosition(new V3());
    const wR = car.wheelR.getWorldPosition(new V3());
    const hips = B.pelvis.getWorldPosition(new V3());
    ch.ik2(B.lUA, B.lFA, B.lHa, wL, tmp.copy(hips).addScaledVector(crLeft, 0.62).addScaledVector(up, -0.25).addScaledVector(cf, -0.18));
    ch.ik2(B.rUA, B.rFA, B.rHa, wR, tmp2.copy(hips).addScaledVector(crRight, 0.62).addScaledVector(up, -0.25).addScaledVector(cf, -0.18));
    cr.curlFingers(P, 0.84);

    // Natural upright road-scanning head turn
    if (B.head) {
      d.headBaseQ = B.head.quaternion.clone();
      const glance = Math.sin((t || 0) * 0.65 + d.headPhase) * 0.14;
      ch.rotW(B.head, up, glance);
    }
    // Freeze local bone matrices after posing so visible traffic cars do ZERO per-frame bone matrix math!
    d.root.updateMatrixWorld(true);
    P.inner.traverse(o => { if (o.isBone) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
    d.posedOnce = true;
  }
  const _headQ = new Q();

  function populateTrafficDrivers() {
    const cr = window.__viCrowd, ch = window.__viChar;
    if (!cr || !cr.state || !cr.state.ready || !ch || !ch.ik2) return;
    if (!traffic || !traffic.length) return;
    initialized = true;

    const pool = [...(cr.CAST.m || []), ...(cr.CAST.f || [])];
    if (!pool.length) { ready = true; return; }

    for (let i = 0; i < traffic.length; i++) {
      const car = traffic[i];
      if (!car || !car.seatSocket || car.isPolice || car === (typeof heroCar !== 'undefined' ? heroCar : null) || car._driver) continue;
      const id = pool[(i * 5 + 3) % pool.length];
      // Parametric fleet cars have 100% opaque tinted windows — an 8,000-tri 80-bone driver inside
      // is completely invisible. Keep the lightweight driver record so carjacking still ejects a full
      // Rocketbox driver onto the street, while saving ~60 skinned meshes and ~400ms boot!
      const isOpaqueCab = !!car.g.getObjectByName('C_Body_Color');
      if (isOpaqueCab) {
        const d = { car, P: null, B: null, root: null, id, ejected: false, posedOnce: true, opaque: true, headPhase: i * 1.37 };
        car._driver = d;
        drivers.push(d);
        continue;
      }
      const P = cr.person(id);
      const root = new THREE.Group();
      root.name = 'viTrafficDriver';
      root.add(P.holder);
      if (window.__viPerf && __viPerf.pruneMatrixTree) __viPerf.pruneMatrixTree(root);
      car.seatSocket.add(root);

      const B = getDriverBones(P.inner);
      const d = { car, P, B, root, id, ejected: false, posedOnce: false, opaque: false, headPhase: i * 1.37, headBaseQ: null };
      car._driver = d;
      drivers.push(d);
      poseSeatedDriver(d, 0);
    }
    ready = true;
  }

  /* ---------- Realistic GTA Carjacking: Pull-Out, Throw & Flee ---------- */
  const proxyGeo = new THREE.CylinderGeometry(0.26, 0.26, 1.76, 8).translate(0, 0.88, 0);
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });

  function carjack(car) {
    if (!car || !car._driver || car._driver.ejected) return false;
    const d = car._driver;
    const cr = window.__viCrowd;
    if (!cr || !cr.state || !cr.state.ready) return false;

    d.ejected = true;
    if (d.root) d.root.visible = false;
    car.hijacked = true;
    car.spd = 0; car.vx = 0; car.vz = 0;
    car.doorOpen = 1.18;

    // Driver-side door is +X in car local frame (Ferrari left-hand drive facing +Z)
    car.g.updateMatrixWorld(true);
    const doorOutW = car.g.localToWorld(new V3(1.55, 0.15, 0.15));
    const sideDir = new V3(1, 0, 0).transformDirection(car.g.matrixWorld).setY(0).normalize();
    const gy = typeof gY === 'function' ? gY(doorOutW.x, doorOutW.z) : 0;

    // Spawn live physical ejected civilian NPC right outside the open door
    const P = cr.person(d.id);
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    g.name = 'viEjectedDriver';
    g.position.set(doorOutW.x, Math.max(gy, doorOutW.y), doorOutW.z);
    const fleeYaw = Math.atan2(sideDir.x, sideDir.z);
    g.rotation.y = fleeYaw;
    g.add(P.holder);
    g.add(new THREE.Mesh(proxyGeo, proxyMat));
    const dummy = () => [new THREE.Object3D(), new THREE.Object3D()];
    g.A = dummy(); g.L = dummy(); g.E = dummy(); g.K = dummy(); g.H = dummy(); g.F = dummy();

    const n = {
      g, cx: 0, cz: 0, t: 0, s: 1.4, ph: 0, dead: 0, hp: 100, flinch: 0, panic: 16,
      fallRoll: 0, ragdoll: false, vx: sideDir.x * 4.2, vy: 1.9, vz: sideDir.z * 4.2,
      spinX: 0, spinY: 0, spinZ: 0, hold: true, crowd: false, ejected: true, viP: P
    };
    g.userData.kind = 'npc';
    g.userData.npc = n;
    scene.add(g);
    targets.push(g);
    npcs.push(n);

    cr.play(P, 'run_neutral', 0, 0.1);
    P.mixer.update(0.016);

    ejectedList.push({
      n, P, phase: 'thrown', t: 0,
      vx: sideDir.x * 4.2, vy: 1.9, vz: sideDir.z * 4.2,
      dirX: sideDir.x, dirZ: sideDir.z, yaw: fleeYaw
    });

    // Audio impact + panicked GTA shout
    try { if (typeof tone === 'function') { tone(135, 0.08, 0.10, 'sawtooth'); setTimeout(() => tone(88, 0.10, 0.09, 'triangle'), 240); } } catch (e) {}
    try {
      if (window.__viHud && __viHud.say) {
        __viHud.say('Driver', SHOUTS[Math.floor(Math.random() * SHOUTS.length)], 3.0);
      }
    } catch (e) {}

    // If police are nearby, report Grand Theft Auto
    try {
      if (window.__viPolice && __viPolice.raise && typeof allCars !== 'undefined') {
        const copNear = allCars.some(c => c.isPolice && Math.hypot(c.g.position.x - car.g.position.x, c.g.position.z - car.g.position.z) < 55);
        if (copNear) __viPolice.raise(1, 'Grand theft auto reported!');
      }
    } catch (e) {}

    return true;
  }

  function stepEjected(dt) {
    const cr = window.__viCrowd;
    for (let i = ejectedList.length - 1; i >= 0; i--) {
      const e = ejectedList[i];
      const n = e.n, g = n.g, P = e.P;
      if (n.dead) {
        // Let vi-crowd / game death take over if shot/run over
        ejectedList.splice(i, 1);
        continue;
      }
      e.t += dt;
      const gy = typeof gY === 'function' ? gY(g.position.x, g.position.z) : 0;

      if (e.phase === 'thrown') {
        // Pulled out of seat & thrown onto the street asphalt (tumble + slide)
        e.vy -= 14.5 * dt;
        g.position.x += e.vx * dt;
        g.position.z += e.vz * dt;
        g.position.y += e.vy * dt;
        if (g.position.y <= gy) {
          g.position.y = gy;
          e.vy = 0;
          e.vx *= Math.max(0, 1 - dt * 5.2);
          e.vz *= Math.max(0, 1 - dt * 5.2);
        }
        const k = Math.min(1, e.t / 0.42);
        const s = k * k * (3 - 2 * k);
        // Roll sideways/backwards onto the pavement
        P.inner.rotation.set(-s * 1.48, 0, s * 0.45);
        P.inner.position.y = s * 0.16;
        P.mixer.update(dt * 0.25);
        if (e.t >= 1.05) { e.phase = 'getup'; e.t = 0; }
      } else if (e.phase === 'getup') {
        // Scramble back onto their feet
        const k = Math.min(1, e.t / 0.48);
        const s = 1 - (k * k * (3 - 2 * k));
        P.inner.rotation.set(-s * 1.48, 0, s * 0.45);
        P.inner.position.y = s * 0.16;
        g.position.y = gy;
        P.mixer.update(dt * 0.7);
        if (e.t >= 0.48) {
          P.inner.rotation.set(0, 0, 0);
          P.inner.position.y = 0;
          e.phase = 'flee';
          e.t = 0;
          if (cr) cr.play(P, 'run_neutral', 0.15);
        }
      } else {
        // Sprint away in full panic down the avenue!
        const dx = g.position.x - S.pos.x, dz = g.position.z - S.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 110 || e.t > 28) {
          scene.remove(g);
          ejectedList.splice(i, 1);
          continue;
        }
        const fx = dist > 0.1 ? dx / dist : e.dirX;
        const fz = dist > 0.1 ? dz / dist : e.dirZ;
        const yaw = Math.atan2(fx, fz);
        g.rotation.y += Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y)) * Math.min(1, dt * 7);
        const spd = 4.6;
        g.position.x += Math.sin(g.rotation.y) * spd * dt;
        g.position.z += Math.cos(g.rotation.y) * spd * dt;
        g.position.y = gy;
        const a = cr && cr.play(P, 'run_neutral', 0.2);
        if (a) a.timeScale = 1.25;
        P.mixer.update(dt);
        if (cr) { cr.relaxArms(P, g, true); cr.curlFingers(P, 0.8); }
      }
    }
  }

  let frameNo = 0;
  const prev = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try {
      if (!initialized) populateTrafficDrivers();
      if (!ready) return;
      frameNo++;
      const d = Math.min(dt, 0.1);
      for (let i = 0; i < drivers.length; i++) {
        const drv = drivers[i];
        if (drv.ejected || drv.opaque || !drv.root) continue;
        const car = drv.car;
        // If someone hijacked the car without calling carjack(), hide the traffic driver
        if (S.inCar === car || car.hijacked || !car.g.visible) {
          drv.root.visible = false;
          continue;
        }
        const maxD = (window.__viPerf && __viPerf.eff && __viPerf.eff.driverMaxDist) || 80;
        const dx = cam.position.x - car.g.position.x, dz = cam.position.z - car.g.position.z;
        const d2 = dx * dx + dz * dz;
        const vis = d2 < maxD * maxD;
        drv.root.visible = vis;
        if (!vis) continue;
        if (!drv.posedOnce) {
          drv.P.inner.traverse(o => { if (o.isBone) o.matrixAutoUpdate = true; });
          poseSeatedDriver(drv, tt || 0);
        } else if (d2 < 22 * 22 && ((frameNo + i) & 7) === 0 && drv.B && drv.B.head && drv.headBaseQ) {
          // Ultra-cheap head-only glance (1 bone instead of full 80-bone IK re-solve!)
          const glance = Math.sin((tt || 0) * 0.65 + drv.headPhase) * 0.14;
          _headQ.setFromAxisAngle(up, glance);
          drv.B.head.quaternion.copy(drv.headBaseQ).multiply(_headQ);
          drv.B.head.updateMatrix();
        }
      }
      if (ejectedList.length) stepEjected(d);
    } catch (e) { console.warn('vi-drivers tick', e); }
  };

  window.__viDrivers = {
    isReady: () => ready,
    carjack,
    count: () => drivers.length,
    get ejectedCount() { return ejectedList.length; },
    get drivers() { return drivers; },
    get ejected() { return ejectedList; }
  };
})();
