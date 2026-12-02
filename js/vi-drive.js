/* VI DRIVE — vehicle dynamics, crash damage and engine audio for game.html
 *
 * Replaces the arcade speed/yaw integration in the inline frame loop (game.html calls
 * window.__viDrive.step when present) with:
 *  - fixed 120 Hz dynamic bicycle model: per-axle tyre slip angles, Pacejka-style lateral
 *    curve, friction circle, longitudinal + lateral load transfer, aero drag and downforce
 *  - RWD drivetrain: torque curve, 6-speed auto box with shift cut, rev limiter, reverse,
 *    ABS brakes, handbrake that locks the rear axle, nitrous, traction control
 *  - steering: speed-sensitive lock, counter-steer assist, low-speed kinematic blend
 *  - sprung body: pitch / roll / heave spring-dampers driven by real accelerations
 *  - collisions: 3-circle hull vs building rects and other cars, impulse + friction,
 *    traffic cars become physics wrecks when hit, damage, vertex deformation, smoke,
 *    fire, explosion
 *  - audio: synthesized V12 (rpm-locked oscillators), tyre squeal from slip, crash hits
 * Exposes window.__viDrive = { step, simulate, dress, SPEC, damage, explode, state }.
 */
(() => {
  'use strict';
  if (typeof THREE === 'undefined' || typeof scene === 'undefined' || /[?&]vi-off=[^&]*drive/.test(location.search)) return;
  const G = 9.81, H = 1 / 120;
  const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ---------- 1. Vehicle specs (metric, SI) ---------- */
  const BASE = {
    m: 1690, Iz: 2750, a: 1.32, b: 1.38, h: 0.47, track: 1.69,
    mu: 1.34, B: 9.8, C: 1.46, rr: 0.012, drag: 0.39, down: 0.92,
    torque: 650, peak: 5600, idle: 950, red: 8400, power: 485000, eff: 0.88,
    gears: [3.15, 2.18, 1.62, 1.27, 1.03, 0.84], fd: 4.18, rw: 0.345, rev: 3.65, revMax: 19.5,
    brake: 2.75, bias: 0.60, steerMax: 0.66, tc: 0.86, hull: 0.98, health: 1000
  };
  const SPEC = {
    hero: Object.assign({}, BASE),
    police: Object.assign({}, BASE, { torque: 520, power: 330000, mu: 1.12, health: 1300, tc: 0.9 }),
    public: Object.assign({}, BASE, { torque: 340, power: 180000, mu: 1.02, red: 6800, peak: 4400, drag: 0.46, down: 0.2, tc: 0.9 })
  };
  const specOf = c => c._spec || (c._spec = c.isPolice ? SPEC.police : (c === heroCar || (c.spec && c.spec.paint && /rosso/i.test(c.spec.paint))) ? SPEC.hero : SPEC.public);

  function torqueAt(sp, rpm) {
    const x = clampN((rpm - sp.idle) / (sp.red - sp.idle), 0, 1), p = (sp.peak - sp.idle) / (sp.red - sp.idle);
    const k = x < p ? 0.62 + 0.38 * Math.sin((x / p) * Math.PI / 2) : 1 - 0.22 * Math.pow((x - p) / (1 - p), 1.6);
    return sp.torque * k;
  }
  const tyre = (alpha, B, C) => Math.sin(C * Math.atan(B * alpha)); // normalised lateral force (-1..1)

  /* ---------- 2. Per-car physics state + sprung body ---------- */
  function dress(c) {
    if (c._ph) return c._ph;
    const g = c.g;
    // insert an identity rig between the car root and its children: the rig pitches / rolls on
    // its springs while every child keeps its exact local transform (the game writes absolute
    // Euler steer / spin angles on the wheel nodes, so they must not be re-parented)
    const body = new THREE.Group(); body.name = 'viRig';
    while (g.children.length) body.add(g.children[0]);
    g.add(body);
    c._ph = {
      body, r: 0, gear: 1, rpm: 950, shiftT: 0, ax: 0, ay: 0, delta: 0,
      pitch: 0, pv: 0, roll: 0, rv: 0, heave: 0, hv: 0, slipR: 0, slipF: 0, spinR: 0,
      health: specOf(c).health, burn: 0, dead: false, deformed: false, smokeT: 0, lastHit: 0
    };
    if (c.vx == null) c.vx = 0; if (c.vz == null) c.vz = 0;
    return c._ph;
  }

  /* ---------- 3. Collision geometry ---------- */
  const near = [];
  function gatherCols(x, z, R) {
    near.length = 0;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.length >= 6 && (c[4] > 1.6 || c[5] < 0.35)) continue; // only ground-level walls stop cars
      if (c[1] < x - R || c[0] > x + R || c[3] < z - R || c[2] > z + R) continue;
      near.push(c);
    }
    return near;
  }
  const OFFS = [1.42, 0, -1.42];
  function impulse(c, ph, sp, px, pz, nx, nz, depth, other) {
    const g = c.g, s = Math.sin(g.rotation.y), co = Math.cos(g.rotation.y);
    g.position.x += nx * depth; g.position.z += nz * depth;
    const rx = px - g.position.x, rz = pz - g.position.z;
    let vpx = c.vx + ph.r * rz, vpz = c.vz - ph.r * rx;
    let ovx = 0, ovz = 0, om = Infinity;
    if (other) { ovx = other.vx || 0; ovz = other.vz || 0; om = other._ph ? specOf(other).m : 1500; }
    const rvx = vpx - ovx, rvz = vpz - ovz, vn = rvx * nx + rvz * nz;
    if (vn >= 0) return 0;
    const rc = rz * nx - rx * nz, e = 0.18;
    const j = -(1 + e) * vn / (1 / sp.m + (om === Infinity ? 0 : 1 / om) + rc * rc / sp.Iz);
    c.vx += j * nx / sp.m; c.vz += j * nz / sp.m; ph.r += j * rc / sp.Iz;
    // tangential friction impulse
    const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz, jt = clampN(-vt / (1 / sp.m + (om === Infinity ? 0 : 1 / om)), -0.35 * j, 0.35 * j);
    c.vx += jt * tx / sp.m; c.vz += jt * tz / sp.m;
    if (other && om !== Infinity) {
      other.vx = (other.vx || 0) - (j * nx + jt * tx) / om; other.vz = (other.vz || 0) - (j * nz + jt * tz) / om;
      if (other._ph) other._ph.r -= j * rc / specOf(other).Iz * 0.5;
    }
    // keep the forward speed the game reads in sync
    c.spd = c.vx * s + c.vz * co;
    return -vn;
  }
  function circleRect(cx, cz, r, b) {
    const qx = clampN(cx, b[0], b[1]), qz = clampN(cz, b[2], b[3]);
    let dx = cx - qx, dz = cz - qz, d2 = dx * dx + dz * dz;
    if (d2 > r * r) return null;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); return [dx / d, dz / d, r - d, qx, qz]; }
    // centre inside the rect: push out along the shallowest axis
    const l = cx - b[0], rr = b[1] - cx, t = cz - b[2], bb = b[3] - cz, m = Math.min(l, rr, t, bb);
    if (m === l) return [-1, 0, l + r, b[0], cz]; if (m === rr) return [1, 0, rr + r, b[1], cz];
    if (m === t) return [0, -1, t + r, cx, b[2]]; return [0, 1, bb + r, cx, b[3]];
  }
  function collide(c, ph, sp) {
    const g = c.g, s = Math.sin(g.rotation.y), co = Math.cos(g.rotation.y);
    let worst = 0, hx = 0, hz = 0, hnx = 0, hnz = 0;
    for (const off of OFFS) {
      const cx = g.position.x + s * off, cz = g.position.z + co * off;
      for (const b of near) {
        const h = circleRect(cx, cz, sp.hull, b);
        if (!h) continue;
        const dv = impulse(c, ph, sp, h[3], h[4], h[0], h[1], h[2], null);
        if (dv > worst) { worst = dv; hx = h[3]; hz = h[4]; hnx = h[0]; hnz = h[1]; }
      }
    }
    // other cars (3 circles each)
    for (let i = 0; i < allCars.length; i++) {
      const o = allCars[i];
      if (o === c || (o._ph && o._ph.gone)) continue;
      const ox = o.g.position.x, oz = o.g.position.z;
      if (Math.abs(ox - g.position.x) > 6 || Math.abs(oz - g.position.z) > 6) continue;
      const os = Math.sin(o.g.rotation.y), oc = Math.cos(o.g.rotation.y);
      for (const a of OFFS) for (const bOff of OFFS) {
        const ax = g.position.x + s * a, az = g.position.z + co * a, bx = ox + os * bOff, bz = oz + oc * bOff;
        const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz), R2 = sp.hull * 2;
        if (d >= R2 || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d;
        if (o.isTraffic && !o.hijacked) wreckTraffic(o); else if (!o._ph) dress(o);
        const share = o._ph ? 0.5 : 0.7;
        if (!o.isTraffic || o.hijacked) { o.g.position.x -= nx * (R2 - d) * (1 - share); o.g.position.z -= nz * (R2 - d) * (1 - share); }
        const dv = impulse(c, ph, sp, bx + nx * sp.hull, bz + nz * sp.hull, nx, nz, (R2 - d) * share, o);
        if (dv > worst) { worst = dv; hx = bx + nx * sp.hull; hz = bz + nz * sp.hull; hnx = nx; hnz = nz; }
        if (dv > 3 && o._ph) damage(o, dv * 0.8, bx + nx * sp.hull, 0.7, bz + nz * sp.hull, -nx, -nz);
      }
    }
    if (worst > 2.2) onCrash(c, ph, worst, hx, hz, hnx, hnz);
  }

  /* ---------- 4. Traffic → physics wreck when hit ---------- */
  function wreckTraffic(o) {
    o.hijacked = true; o._wreck = true; o._wreckT = 0;
    const s = Math.sin(o.g.rotation.y), co = Math.cos(o.g.rotation.y), v = o.spd || 0;
    o.vx = s * Math.abs(v); o.vz = co * Math.abs(v);
    dress(o);
  }

  /* ---------- 5. Core integrator ---------- */
  // input: { throt -1..1, steer -1..1, hb bool, nitro bool, assist bool }
  function simulate(c, dt, inp) {
    const ph = dress(c), sp = specOf(c), g = c.g;
    if (ph.dead) { inp = { throt: 0, steer: 0, hb: true, nitro: false }; }
    const L = sp.a + sp.b;
    gatherCols(g.position.x, g.position.z, 12 + Math.hypot(c.vx, c.vz) * dt * 2);
    let n = Math.max(1, Math.ceil(dt / H)); const h = dt / n;
    const hpK = ph.dead ? 0 : clampN(ph.health / sp.health, 0.25, 1) * 0.5 + 0.5;
    for (let it = 0; it < n; it++) {
      const psi = g.rotation.y, s = Math.sin(psi), co = Math.cos(psi);
      let u = c.vx * s + c.vz * co, v = c.vx * co - c.vz * s, r = ph.r;
      const au = Math.abs(u);
      // Responsive GTA VI steering: generous cornering lock, fast rack turn-in/recenter, light stability assist
      const lock = sp.steerMax / (1 + Math.pow(au / 32, 2) * 0.95);
      let dTarget = inp.steer * lock;
      const beta = au > 8 ? Math.atan2(v, au) : 0;
      if (inp.assist !== false && u > 12 && Math.abs(beta) > 0.08 && Math.abs(inp.steer) < 0.15) {
        dTarget += clampN(beta * 0.26, -0.18, 0.18) * (inp.hb ? 0.35 : 1);
      }
      const rackRate = Math.abs(inp.steer) > 0.05 ? 6.8 : 9.2;
      ph.delta += clampN(dTarget - ph.delta, -rackRate * h, rackRate * h);
      const dl = ph.delta, cd = Math.cos(dl), sd = Math.sin(dl);
      // loads
      const dn = sp.down * u * u;
      let Fzf = sp.m * G * sp.b / L - sp.m * ph.ax * sp.h / L + dn * 0.46;
      let Fzr = sp.m * G * sp.a / L + sp.m * ph.ax * sp.h / L + dn * 0.54;
      Fzf = Math.max(Fzf, 0.18 * sp.m * G); Fzr = Math.max(Fzr, 0.18 * sp.m * G);
      // Crisp GTA VI Drivetrain + Instant Carbon-Ceramic Braking + Fast Reverse (zero dead-zone!)
      let Fdrive = 0, Fbf = 0, Fbr = 0;
      const gr = sp.gears[ph.gear - 1], wheelRpm = au / sp.rw * 60 / (2 * Math.PI);
      const throt = inp.throt;
      const brakingFwd = (throt < -0.05 && u > 0.85);
      const brakingRev = (throt > 0.05 && u < -0.45);
      const drivingRev = (throt < -0.05 && u <= 0.85);
      const drivingFwd = (throt > 0.05 && u >= -0.45);

      if (brakingFwd || brakingRev) {
        // High-authority carbon-ceramic ABS brakes: stops smoothly & fast from any speed!
        const B = sp.brake * sp.m * G * Math.abs(throt);
        Fbf = B * sp.bias;
        Fbr = B * (1 - sp.bias);
        ph.rpm = lerp(ph.rpm, Math.max(sp.idle, wheelRpm * gr * sp.fd * 0.8), 0.18);
      } else if (drivingRev) {
        // Immediate punchy supercar Reverse gear (up to ~70 km/h, zero waiting!)
        const rMax = sp.revMax || 19.5;
        const rRpm = clampN(sp.idle + 2400 + wheelRpm * sp.rev * sp.fd, sp.idle, sp.red * 0.86);
        ph.rpm = lerp(ph.rpm, rRpm, 0.32);
        if (u > -rMax) {
          const revCurve = clampN(1 - Math.abs(u) / (rMax * 1.08), 0.3, 1.0);
          Fdrive = throt * torqueAt(sp, ph.rpm) * sp.rev * sp.fd * sp.eff / sp.rw * 1.32 * revCurve;
        }
      } else if (drivingFwd) {
        // Auto 6-speed gearbox with crisp upshift/downshift & nitro thrust
        let rpm = wheelRpm * gr * sp.fd;
        if (ph.gear === 1) rpm = Math.max(rpm, sp.idle + throt * 4000 * clampN(1 - au / 14, 0, 1));
        rpm = Math.max(rpm, sp.idle);
        if (ph.shiftT <= 0) {
          if (rpm > sp.red * 0.94 && ph.gear < sp.gears.length) {
            ph.gear++; ph.shiftT = 0.14;
            if (c === S.inCar) c._backfireT = 0.18; // crisp exhaust pop on redline upshift!
          } else if (ph.gear > 1 && rpm < sp.red * 0.42 && wheelRpm * sp.gears[ph.gear - 2] * sp.fd < sp.red * 0.86) {
            ph.gear--; ph.shiftT = 0.10;
          }
        }
        ph.rpm = lerp(ph.rpm, Math.min(rpm, sp.red + 80), 0.35);
        ph.shiftT -= h;
        if (ph.shiftT <= 0 && ph.rpm < sp.red) {
          const nk = inp.nitro ? 1.52 : 1;
          const Ft = torqueAt(sp, ph.rpm) * gr * sp.fd * sp.eff / sp.rw * nk;
          Fdrive = Math.min(Ft, sp.power * nk * hpK / Math.max(au, 2.2)) * throt;
        }
      } else {
        // Coasting: smooth downshift + high-RPM lift-off exhaust crackle
        let rpm = Math.max(sp.idle, wheelRpm * gr * sp.fd);
        if (ph.gear > 1 && rpm < sp.red * 0.38) ph.gear--;
        if (ph.rpm > 6200 && ph._prevThrot > 0.4 && c === S.inCar) c._backfireT = 0.22;
        ph.rpm = lerp(ph.rpm, rpm, 0.22);
        ph.shiftT = Math.max(0, ph.shiftT - h);
      }
      ph._prevThrot = throt;
      if (inp.hb) Fbr = Math.max(Fbr, sp.mu * Fzr * 1.15);
      // front axle in wheel frame
      const ufw = u * cd + (v + sp.a * r) * sd, vfw = -u * sd + (v + sp.a * r) * cd;
      const af = Math.atan2(vfw, Math.max(Math.abs(ufw), 2.0));
      const limF = sp.mu * Fzf;
      const Fxf = (brakingFwd || brakingRev)
        ? -Math.sign(u || ufw) * Math.min(Fbf, limF * 1.65)
        : -Math.sign(ufw) * Math.min(Fbf, limF);
      const Fyf = -limF * tyre(af, sp.B, sp.C) * Math.sqrt(Math.max(0.18, 1 - Math.min(0.82, (Fxf / (limF * 1.65)) ** 2)));
      // rear axle + friction circle (braking NEVER nerfed by traction control!)
      const vr = v - sp.b * r, ar = Math.atan2(vr, Math.max(au, 2.0));
      const muR = inp.hb ? sp.mu * 0.44 : sp.mu, limR = muR * Fzr;
      let Fxr = Fdrive - Math.sign(u) * Fbr;
      if (!brakingFwd && !brakingRev) {
        const tcCap = inp.hb ? limR : (drivingRev ? limR * 1.25 : limR * sp.tc);
        if (Math.abs(Fxr) > tcCap) { ph.spinR = Math.min(1, (Math.abs(Fxr) - tcCap) / tcCap); Fxr = Math.sign(Fxr) * tcCap; }
        else ph.spinR *= 0.9;
      } else {
        Fxr = -Math.sign(u) * Math.min(Fbr, limR * 1.65);
        ph.spinR *= 0.85;
      }
      const Fyr = -limR * tyre(ar, sp.B, sp.C) * Math.sqrt(Math.max(0.18, 1 - Math.min(0.82, (Fxr / (limR * 1.65)) ** 2)));
      // resistances
      const Fdrag = -sp.drag * u * au - (au > 0.05 ? Math.sign(u) * sp.rr * sp.m * G : 0);
      // equations of motion (car frame: x fwd, y left)
      const Fx = Fxr + Fxf * cd - Fyf * sd + Fdrag;
      const Fy = Fyr + Fyf * cd + Fxf * sd;
      const Mz = sp.a * (Fyf * cd + Fxf * sd) - sp.b * Fyr;
      const axl = Fx / sp.m, ayl = Fy / sp.m;
      const prevU = u;
      u += (axl + v * r) * h; v += (ayl - u * r) * h; r += (Mz / sp.Iz) * h;
      // Clean stop snap when braking crosses zero (no micro-oscillation)
      if (brakingFwd && prevU > 0 && u < 0) { u = 0; v *= 0.5; }
      if (brakingRev && prevU < 0 && u > 0) { u = 0; v *= 0.5; }
      // Low-speed & reverse kinematic blend so parking, tight turns & reversing feel ultra-crisp
      const kinLim = u < 0 ? 7.5 : 4.2;
      if (Math.abs(u) < kinLim) {
        const k = 1 - Math.abs(u) / kinLim, rk = u * Math.tan(dl) / L;
        r = lerp(r, rk, k * (u < 0 ? 0.78 : 0.65));
        v *= 1 - k * 0.55;
        if (throt === 0 && Math.abs(u) < 0.35) u *= 0.55;
        if (inp.hb && Math.abs(u) < 1.2) u *= 0.72;
      }
      r *= 1 - h * 0.38; // tyre relaxation / yaw damping
      ph.ax = lerp(ph.ax, axl, 0.10); ph.ay = lerp(ph.ay, ayl, 0.10);
      ph.slipR = Math.max(Math.abs(ar) * (au > 4 ? 1 : 0), ph.spinR * 0.6, inp.hb && au > 4 ? 0.35 : 0);
      ph.slipF = Math.abs(af) * (au > 4 ? 1 : 0);
      g.rotation.y = psi + r * h; ph.r = r;
      const s2 = Math.sin(g.rotation.y), c2 = Math.cos(g.rotation.y);
      c.vx = u * s2 + v * c2; c.vz = u * c2 - v * s2;
      g.position.x += c.vx * h; g.position.z += c.vz * h;
      collide(c, ph, sp);
    }
    g.position.x = clampN(g.position.x, VB.x0, VB.x1); g.position.z = clampN(g.position.z, VB.z0, VB.z1);
    // Ride smoothly up/down 15cm urban sidewalk curbs with authentic suspension heave (tires NEVER clip inside pavement!)
    if (typeof gY === 'function') {
      const targetY = gY(g.position.x, g.position.z);
      const dy = targetY - g.position.y;
      if (Math.abs(dy) > 0.002) {
        if (Math.abs(dy) > 0.08 && Math.abs(c.spd || 0) > 2) ph.hv += Math.sign(dy) * Math.min(1.4, Math.abs(c.spd) * 0.09);
        g.position.y += dy * Math.min(1, dt * 18);
      } else {
        g.position.y = targetY;
      }
    }
    const s = Math.sin(g.rotation.y), co = Math.cos(g.rotation.y);
    c.spd = c.vx * s + c.vz * co;
    c.steerAng = ph.delta;
    // sprung body: pitch from longitudinal accel, roll from lateral accel, heave settles
    const kS = 120, kD = 16;
    const tp = clampN(-ph.ax * 0.0075, -0.07, 0.07), tr = clampN(ph.ay * 0.0085, -0.075, 0.075);
    ph.pv += ((tp - ph.pitch) * kS - ph.pv * kD) * dt; ph.pitch += ph.pv * dt;
    ph.rv += ((tr - ph.roll) * kS - ph.rv * kD) * dt; ph.roll += ph.rv * dt;
    ph.hv += ((-ph.heave) * kS - ph.hv * kD) * dt; ph.heave += ph.hv * dt;
    if (ph.body) { ph.body.rotation.set(ph.pitch, 0, ph.roll); ph.body.position.y = ph.heave; }
    g.rotation.x = 0; g.rotation.z = 0;
    // wheels: steer the fronts, spin all
    if (c.wheelSteerPivots) c.wheelSteerPivots.forEach(p => { if (c.steerAxis) p.rotation[c.steerAxis] = ph.delta; else p.rotation.y = ph.delta; });
    if (c !== S.inCar && c.wheelSpinMeshes) c.wheelSpinMeshes.forEach(w => { w.rotation.x += (c.spinDir || 1) * (c.spd / 0.35) * dt; });
    updateDamageFx(c, ph, sp, dt);
    return ph;
  }

  /* ---------- 6. Player step (called from game.html) ---------- */
  function step(car, dt, throt, steerIn, handbrake, nitroOn) {
    if (car._ph && car._ph.dead) { throt = 0; nitroOn = false; }
    const ph = simulate(car, dt, { throt, steer: steerIn, hb: handbrake, nitro: nitroOn, assist: settings.assist });
    // camera shake decays here; applied in tick
    return ph;
  }
  const settings = { assist: true };

  /* ---------- 7. Damage, deformation, smoke, fire, explosion ---------- */
  const tmpV = new THREE.Vector3(), tmpD = new THREE.Vector3(), inv = new THREE.Matrix4();
  function isPlayerNode(o) {
    if (typeof pl === 'undefined') return false;
    for (let p = o; p; p = p.parent) if (p === pl) return true;
    return false;
  }
  function deform(c, px, py, pz, dx, dz, amt) {
    const cp = cam.position; if ((px - cp.x) ** 2 + (pz - cp.z) ** 2 > 90 * 90) return;
    const ph = c._ph, R = 0.85;
    ph.body.traverseVisible(o => { // visible LOD level only, NEVER deform player character or weapon
      if (!o.isMesh || o.isSkinnedMesh || isPlayerNode(o) || !o.geometry || !o.geometry.attributes.position) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && m.transparent && m.opacity < 0.9) return;
      if (!o.userData.viOwnGeo) { o.geometry = o.geometry.clone(); o.userData.viOwnGeo = true; }
      o.updateMatrixWorld(true); inv.copy(o.matrixWorld).invert();
      const lp = tmpV.set(px, py, pz).applyMatrix4(inv);
      const ld = tmpD.set(dx, -0.15, dz).transformDirection(inv);
      const sc = o.matrixWorld.getMaxScaleOnAxis() || 1, Rl = R / sc, A = amt / sc;
      const P = o.geometry.attributes.position; let moved = false;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        const d = Math.sqrt((x - lp.x) ** 2 + (y - lp.y) ** 2 + (z - lp.z) ** 2);
        if (d > Rl) continue;
        const f = (1 - d / Rl) ** 2 * A * (0.75 + 0.5 * Math.sin(i * 12.9898));
        P.setXYZ(i, x + ld.x * f, y + ld.y * f, z + ld.z * f); moved = true;
      }
      if (moved) { P.needsUpdate = true; o.geometry.computeVertexNormals(); o.geometry.computeBoundingSphere(); }
    });
    ph.deformed = true;
  }
  function damage(c, dv, px, py, pz, dx, dz) {
    const ph = dress(c), sp = specOf(c);
    if (ph.dead) return;
    const dmg = Math.max(0, dv - 3) * 13;
    ph.health -= dmg;
    if (dv > 5) deform(c, px, py, pz, dx, dz, clampN((dv - 4) * 0.012, 0.02, 0.16));
    if (ph.health <= 0) explode(c);
  }
  function onCrash(c, ph, dv, hx, hz, nx, nz) {
    const now = performance.now();
    if (now - ph.lastHit < 140) return; ph.lastHit = now;
    damage(c, dv, hx, 0.62, hz, -nx, -nz);
    if (c === S.inCar) {
      state.shake = Math.min(1.2, state.shake + dv * 0.05);
      crashSound(dv);
      if (dv > 14) { const hurt = (dv - 14) * 2.2; const ab = Math.min(S.armor, hurt * 0.5); S.armor -= ab; S.hp = Math.max(0, S.hp - (hurt - ab)); }
    } else if (Math.hypot(c.g.position.x - cam.position.x, c.g.position.z - cam.position.z) < 60) crashSound(dv * 0.6);
  }
  // particles: one pooled sprite system for smoke, fire, sparks, flash
  const soft = (() => { const cvs = document.createElement('canvas'); cvs.width = cvs.height = 64; const g = cvs.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cvs); })();
  const POOL = 120, parts = [];
  const smokeMat = new THREE.SpriteMaterial({ map: soft, color: 0x5d5a5c, transparent: true, depthWrite: false, opacity: 0.5 });
  const tyreMat = new THREE.SpriteMaterial({ map: soft, color: 0xd9dbe2, transparent: true, depthWrite: false, opacity: 0.34 });
  const fireMat = new THREE.SpriteMaterial({ map: soft, color: new THREE.Color(1.0, 0.45, 0.12).multiplyScalar(3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  for (let i = 0; i < POOL; i++) { const s = new THREE.Sprite(smokeMat); s.visible = false; s.userData = { life: 0 }; scene.add(s); parts.push(s); }
  let pI = 0;
  function emit(mat, x, y, z, vx, vy, vz, size, life, grow) {
    const s = parts[pI++ % POOL], mm = s.userData.mats || (s.userData.mats = {});
    // per-sprite material clone so each particle can fade out instead of popping (sprites never batch, so no extra draw calls)
    const m = mm[mat.uuid] || (mm[mat.uuid] = mat.clone()); m.userData.base = mat.opacity; s.material = m; s.position.set(x, y, z); s.scale.setScalar(size); s.visible = true;
    Object.assign(s.userData, { life, max: life, vx, vy, vz, grow, size }); return s;
  }
  function updateParts(dt) {
    for (const s of parts) {
      const u = s.userData; if (!s.visible) continue;
      u.life -= dt; if (u.life <= 0) { s.visible = false; continue; }
      s.position.x += u.vx * dt; s.position.y += u.vy * dt; s.position.z += u.vz * dt;
      u.size *= 1 + u.grow * dt; s.scale.setScalar(u.size);
      s.material.opacity = (s.material.userData.base ?? 1) * Math.min(1, (u.life / u.max) * 1.8);
    }
  }
  const burnt = new THREE.MeshStandardMaterial({ color: 0x141211, roughness: 0.92, metalness: 0.2 });
  function updateDamageFx(c, ph, sp, dt) {
    const k = ph.health / sp.health, g = c.g;
    if (k > 0.45 && !ph.dead) return;
    const cp = cam.position; if ((g.position.x - cp.x) ** 2 + (g.position.z - cp.z) ** 2 > 140 * 140) return;
    ph.smokeT -= dt; if (ph.smokeT > 0) return;
    ph.smokeT = ph.dead ? 0.05 : k < 0.08 ? 0.04 : 0.09;
    const s = Math.sin(g.rotation.y), co = Math.cos(g.rotation.y), hx = g.position.x + s * 1.5, hz = g.position.z + co * 1.5;
    const dark = k < 0.25 || ph.dead;
    const sm = emit(smokeMat, hx + (Math.random() - 0.5) * 0.6, 1.05, hz + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, 1.4 + Math.random(), (Math.random() - 0.5) * 0.6, 0.6, 2.2, 0.9);
    sm.material = dark ? smokeDark : smokeMat;
    if (k < 0.08 || ph.dead) {
      emit(fireMat, hx + (Math.random() - 0.5) * 0.8, 0.95 + Math.random() * 0.3, hz + (Math.random() - 0.5) * 0.8, 0, 1.6, 0, 0.55 + Math.random() * 0.5, 0.35, 0.4);
      if (!ph.dead) { ph.burn += dt * 9; if (ph.burn > 6) explode(c); }
    }
  }
  const smokeDark = new THREE.SpriteMaterial({ map: soft, color: 0x1b1a1b, transparent: true, depthWrite: false, opacity: 0.7 });
  function explode(c) {
    const ph = dress(c); if (ph.dead) return; ph.dead = true; ph.health = 0;
    const g = c.g, x = g.position.x, z = g.position.z;
    ph.body.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && !isPlayerNode(o) && o.material && !o.material.transparent) o.material = burnt; });
    c.nitroFlames && c.nitroFlames.forEach(f => (f.visible = false));
    for (let i = 0; i < 26; i++) emit(fireMat, x, 1, z, (Math.random() - 0.5) * 12, Math.random() * 9, (Math.random() - 0.5) * 12, 1.2 + Math.random() * 1.8, 0.5 + Math.random() * 0.4, 1.5);
    for (let i = 0; i < 18; i++) emit(smokeDark, x, 1.5, z, (Math.random() - 0.5) * 5, 2 + Math.random() * 4, (Math.random() - 0.5) * 5, 2, 3.5, 0.7);
    c.vx += (Math.random() - 0.5) * 2; c.vz += (Math.random() - 0.5) * 2; ph.hv += 3.5;
    const d = Math.hypot(x - cam.position.x, z - cam.position.z);
    state.shake = Math.min(2, state.shake + 1.6 * Math.max(0, 1 - d / 60));
    boom(Math.max(0, 1 - d / 120));
    // blast: pedestrians, the player, other cars
    for (const n of npcs) {
      if (n.dead) continue; const dx = n.g.position.x - x, dz = n.g.position.z - z, dd = Math.hypot(dx, dz);
      if (dd < 9) {
        n.dead = 0.001; n.hp = 0; n.ragdoll = true; const k = (9 - dd) * 2;
        n.vx = dx / (dd + 0.1) * k; n.vz = dz / (dd + 0.1) * k; n.vy = 4 + k * 0.4;
        n.spinX = -6; n.spinY = 2; n.spinZ = 3; n.fallRoll = 0.3;
        S.kills++; if (typeof UI !== 'undefined' && UI.kills) UI.kills.textContent = S.kills;
        if (!n.cop && window.__viOnCivKill) window.__viOnCivKill(n, 'explosion');
      }
    }
    const pd = S.inCar === c ? 0 : Math.hypot(S.pos.x - x, S.pos.z - z);
    if (pd < 10) { const hurt = S.inCar === c ? 200 : (10 - pd) * 14; const ab = Math.min(S.armor, hurt * 0.4); S.armor -= ab; S.hp = Math.max(0, S.hp - (hurt - ab)); }
    for (const o of allCars) { if (o === c) continue; const dd = Math.hypot(o.g.position.x - x, o.g.position.z - z); if (dd < 8 && o._ph) damage(o, 18 * (1 - dd / 8) + 3, x, 0.6, z, 0, 0); }
    if (window.__viPolice && __viPolice.onExplosion) __viPolice.onExplosion(x, z);
  }

  /* ---------- 8. Audio: Exotic Multi-Formant Ferrari V12, DCT Shift Pops, Reverse Whine, Nitro Roar & Tyre Screech ---------- */
  let eng = null;
  function exhaustPop(strength) {
    if (!eng || !state.vol) return;
    try {
      const a = eng.a, t = a.currentTime, v = clampN(strength, 0.2, 1.0) * state.vol;
      // Punchy sub-thump + metallic tailpipe crackle!
      const o = a.createOscillator(), og = a.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(145, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.085);
      og.gain.setValueAtTime(0.001, t); og.gain.linearRampToValueAtTime(0.18 * v, t + 0.006); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      o.connect(og); og.connect(a.destination); o.start(t); o.stop(t + 0.12);
      const ns = a.createBufferSource(); ns.buffer = NB;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(680 + Math.random() * 420, t); bp.Q.value = 1.6;
      const ng = a.createGain(); ng.gain.setValueAtTime(0.001, t); ng.gain.linearRampToValueAtTime(0.22 * v, t + 0.005); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
      ns.connect(bp); bp.connect(ng); ng.connect(a.destination); ns.start(t, Math.random() * 0.4); ns.stop(t + 0.11);
    } catch (e) {}
  }
  function engineInit() {
    // browsers refuse audio before a user gesture; wait instead of logging autoplay errors
    if (eng || typeof ac !== 'function' || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return eng;
    try {
      const a = ac();
      const comp = a.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 4.5; comp.attack.value = 0.006; comp.release.value = 0.12;
      const out = a.createGain(); out.gain.value = 0; out.connect(comp); comp.connect(a.destination);

      // Warm asymmetric exhaust manifold waveshaper (rich even+odd combustion harmonics, zero harsh digital fizz!)
      const ws = a.createWaveShaper();
      const cur = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) {
        const x = i / 512 - 1;
        cur[i] = Math.tanh(x * 2.1 + 0.18 * x * x) * 0.92;
      }
      ws.curve = cur; ws.oversample = '2x';

      // 3-Band Parallel Exhaust Formant Resonator Bank:
      //  1) Deep muffler rumble (lowpass ~150-340 Hz)
      //  2) Mid-range Italian V12 growl (peaking/bandpass ~340-720 Hz)
      //  3) High-RPM F1 scream harmonic resonance (~1150-2600 Hz, blooms above 4800 RPM)
      const fLow = a.createBiquadFilter(); fLow.type = 'lowpass'; fLow.frequency.value = 210; fLow.Q.value = 1.6;
      const gLow = a.createGain(); gLow.gain.value = 0.85;
      const fMid = a.createBiquadFilter(); fMid.type = 'bandpass'; fMid.frequency.value = 440; fMid.Q.value = 1.8;
      const gMid = a.createGain(); gMid.gain.value = 0.65;
      const fHi = a.createBiquadFilter(); fHi.type = 'bandpass'; fHi.frequency.value = 1350; fHi.Q.value = 2.4;
      const gHi = a.createGain(); gHi.gain.value = 0.18;
      const masterLP = a.createBiquadFilter(); masterLP.type = 'lowpass'; masterLP.frequency.value = 2800; masterLP.Q.value = 0.8;
      ws.connect(fLow); fLow.connect(gLow); gLow.connect(masterLP);
      ws.connect(fMid); fMid.connect(gMid); gMid.connect(masterLP);
      ws.connect(fHi); fHi.connect(gHi); gHi.connect(masterLP);
      masterLP.connect(out);

      // 6 Multi-Order Firing Voices (0.5x sub-rumble, 1x & 1.006x twin-bank fundamental, 1.5x V12 harmonic, 2x, 3x scream)
      const mk = (type, gain) => {
        const o = a.createOscillator(), gn = a.createGain();
        o.type = type; gn.gain.value = gain; o.connect(gn); gn.connect(ws); o.start();
        return { o, g: gn };
      };
      const vSub = mk('triangle', 0.44);
      const vF1  = mk('sawtooth', 0.34);
      const vF2  = mk('sawtooth', 0.24); // slightly detuned second cylinder bank for fat chorused V12 tone!
      const v15  = mk('triangle', 0.26); // 1.5x firing harmonic = signature exotic Italian growl
      const v20  = mk('sawtooth', 0.18);
      const v30  = mk('sine', 0.14);     // smooth high-RPM shriek harmonic

      // Organic idle cam-lope / exhaust pulse LFO (makes idling sound like a real lumpy supercar!)
      const lfo = a.createOscillator(), lfoG = a.createGain();
      lfo.type = 'sine'; lfo.frequency.value = 9.5; lfoG.gain.value = 0.08;
      lfo.connect(lfoG); lfoG.connect(gLow.gain); lfo.start();

      // Mechanical intake & exhaust air-rush rasp
      const nz = a.createBufferSource(); nz.buffer = NB; nz.loop = true;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.6;
      const ng = a.createGain(); ng.gain.value = 0;
      nz.connect(bp); bp.connect(ng); ng.connect(out); nz.start();

      // Straight-cut reverse gear whine (heard authentically ONLY when reversing!)
      const revOsc = a.createOscillator(), revG = a.createGain(), revBP = a.createBiquadFilter();
      revOsc.type = 'triangle'; revOsc.frequency.value = 420;
      revBP.type = 'bandpass'; revBP.frequency.value = 900; revBP.Q.value = 3.2;
      revG.gain.value = 0;
      revOsc.connect(revBP); revBP.connect(revG); revG.connect(out); revOsc.start();

      // Dedicated Nitrous Afterburner Jet Roar (sub-rush + blazing jet hiss)
      const nNz = a.createBufferSource(); nNz.buffer = NB; nNz.loop = true;
      const nLP = a.createBiquadFilter(); nLP.type = 'bandpass'; nLP.frequency.value = 520; nLP.Q.value = 0.75;
      const nGain = a.createGain(); nGain.gain.value = 0;
      nNz.connect(nLP); nLP.connect(nGain); nGain.connect(comp); nNz.start();

      // Dual-band realistic rubber tire screech (prevents thin single-frequency whistle!)
      const sq = a.createBufferSource(); sq.buffer = NB; sq.loop = true;
      const sf1 = a.createBiquadFilter(); sf1.type = 'bandpass'; sf1.frequency.value = 1480; sf1.Q.value = 6.5;
      const sf2 = a.createBiquadFilter(); sf2.type = 'bandpass'; sf2.frequency.value = 2350; sf2.Q.value = 8.0;
      const sg2 = a.createGain(); sg2.gain.value = 0;
      sq.connect(sf1); sq.connect(sf2); sf1.connect(sg2); sf2.connect(sg2); sg2.connect(a.destination); sq.start();

      eng = { a, out, fLow, gLow, fMid, gMid, fHi, gHi, masterLP, vSub, vF1, vF2, v15, v20, v30, lfo, lfoG, bp, ng, revOsc, revBP, revG, nLP, nGain, sf1, sf2, sg: sg2, prevShift: 0, prevBf: 0 };
    } catch (e) { eng = null; }
    return eng;
  }
  function engineUpdate(car, throt, dt) {
    const e = engineInit(); if (!e) return;
    const t = e.a.currentTime, ph = car && car._ph, sp = car ? specOf(car) : BASE;
    const live = !!(car && ph && !ph.dead && S.carState === 'driving' && on && !(window.__viHud && __viHud.state.menuOpen));
    const rpm = live ? ph.rpm : 0;
    const rpmN = clampN((rpm - sp.idle) / Math.max(1, sp.red - sp.idle), 0, 1.05);
    const f = Math.max(22, (rpm / 60) * 1.5); // True V12 fundamental (30Hz idle -> 210Hz @ 8400 RPM!)
    const thr = Math.max(0, throt);
    const revOn = live && car.spd < -0.35;
    const nitroOn = !!(live && car._nitroActive);

    if (live) {
      // Smooth pitch-coupled twin-bank V12 harmonics
      e.vSub.o.frequency.setTargetAtTime(f * 0.5, t, 0.025);
      e.vF1.o.frequency.setTargetAtTime(f, t, 0.025);
      e.vF2.o.frequency.setTargetAtTime(f * 1.007, t, 0.025);
      e.v15.o.frequency.setTargetAtTime(f * 1.5, t, 0.025);
      e.v20.o.frequency.setTargetAtTime(f * 2.003, t, 0.025);
      e.v30.o.frequency.setTargetAtTime(f * 3.0, t, 0.025);

      // Morph formants organically with RPM & throttle load (deep idle burble -> ferocious Italian F1 wail at 8000 RPM!)
      e.fLow.frequency.setTargetAtTime(145 + rpmN * 240 + thr * 95, t, 0.04);
      e.fMid.frequency.setTargetAtTime(310 + rpmN * 480 + thr * 160, t, 0.04);
      e.fHi.frequency.setTargetAtTime(980 + rpmN * 1650 + (nitroOn ? 400 : 0), t, 0.04);
      e.gHi.gain.setTargetAtTime(0.08 + Math.pow(rpmN, 1.7) * (0.48 + thr * 0.42), t, 0.045);
      e.masterLP.frequency.setTargetAtTime(750 + thr * 1950 + rpmN * 2100 + (nitroOn ? 900 : 0), t, 0.04);
      e.v30.g.gain.setTargetAtTime(0.04 + Math.pow(rpmN, 2.0) * 0.24, t, 0.05);

      // Lumpy idle cam-pulse fades out cleanly above 2500 RPM
      e.lfo.frequency.setTargetAtTime(7.5 + rpmN * 14, t, 0.06);
      e.lfoG.gain.setTargetAtTime((1 - clampN(rpmN * 2.5, 0, 1)) * 0.14, t, 0.06);

      // Intake air roar
      e.bp.frequency.setTargetAtTime(520 + rpm * 0.28 + thr * 450, t, 0.05);
      e.ng.gain.setTargetAtTime(0.015 + thr * 0.045 + rpmN * 0.028, t, 0.05);

      // Authentic reverse straight-cut gear whine
      const revSpd = revOn ? Math.min(1, Math.abs(car.spd) / 16) : 0;
      e.revOsc.frequency.setTargetAtTime(340 + revSpd * 880, t, 0.04);
      e.revBP.frequency.setTargetAtTime(650 + revSpd * 1100, t, 0.04);
      e.revG.gain.setTargetAtTime(revOn ? (0.04 + revSpd * 0.11) : 0, t, 0.05);

      // Fire crisp DCT shift ignition-cut pop & high-RPM lift-off crackle synced to exhaust flames!
      if ((ph.shiftT > 0.08 && e.prevShift <= 0.08) || (car._backfireT > 0.16 && e.prevBf <= 0.16)) {
        exhaustPop(0.55 + rpmN * 0.45);
      }
      e.prevShift = ph.shiftT || 0;
      e.prevBf = car._backfireT || 0;
    }

    // Master engine gain with momentary DCT shift ignition cut
    const loadBoost = thr * 0.095 + rpmN * 0.055 + (nitroOn ? 0.04 : 0);
    const vol = live ? (0.065 + loadBoost) * (ph.shiftT > 0.04 ? 0.42 : 1.0) * state.vol : 0;
    e.out.gain.setTargetAtTime(vol, t, 0.045);

    // Visceral Nitrous afterburner jet roar
    e.nLP.frequency.setTargetAtTime(nitroOn ? (440 + rpmN * 520) : 320, t, 0.05);
    e.nGain.gain.setTargetAtTime(nitroOn ? 0.18 * state.vol : 0, t, 0.05);

    // Dual-band modulated rubber tire screech
    const slip = live ? clampN((Math.max(ph.slipR, ph.slipF * 0.65) - 0.11) * 2.3, 0, 1) * clampN(Math.hypot(car.vx, car.vz) / 9, 0, 1) : 0;
    e.sg.gain.setTargetAtTime(slip * 0.075 * state.vol, t, 0.045);
    e.sf1.frequency.setTargetAtTime(1250 + slip * 480, t, 0.07);
    e.sf2.frequency.setTargetAtTime(2050 + slip * 720, t, 0.07);
  }
  function crashSound(dv) {
    const v = clampN(dv / 18, 0.08, 1) * state.vol;
    if (typeof noise === 'function') { noise(0.35, 650, 0.6 * v); noise(0.18, 2400, 0.35 * v, 'bandpass'); if (dv > 10) setTimeout(() => noise(0.5, 6500, 0.22 * v, 'highpass'), 40); }
    if (typeof tone === 'function') tone(70, 0.3, 0.5 * v, 'sine', 35);
  }
  function boom(v) {
    if (typeof noise !== 'function' || v <= 0) return;
    noise(1.8, 220, 0.9 * v); noise(0.6, 1200, 0.6 * v); tone(48, 1.2, 0.8 * v, 'sine', 22);
  }

  /* ---------- 9. Per-frame: physics for non-player dynamic cars, HUD, camera shake ---------- */
  const state = { shake: 0, vol: 1 };
  try { const st = JSON.parse(localStorage.getItem('vi-settings') || '{}'); if (st.sfx != null) state.vol = st.sfx / 100; if (st.assist === false) settings.assist = false; } catch (e) {}
  const prev = window.__viceTick;
  let lastThrot = 0;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try {
      // wrecked traffic + idle dynamic cars keep sliding until they stop
      for (let i = 0; i < allCars.length; i++) {
        const c = allCars[i];
        if (c === S.inCar || c.isPolice || !c._ph) continue;
        if (!c._wreck && !c._ph.dead && Math.hypot(c.vx || 0, c.vz || 0) < 0.05) continue;
        simulate(c, dt, { throt: 0, steer: 0, hb: Math.hypot(c.vx, c.vz) < 6, nitro: false, assist: false });
        c.vx *= Math.pow(0.6, dt); c.vz *= Math.pow(0.6, dt);
        if (c._wreck) {
          c._wreckT += dt;
          const far = Math.hypot(c.g.position.x - cam.position.x, c.g.position.z - cam.position.z) > 150;
          if (c._wreckT > 25 && far && !c._ph.dead) restoreTraffic(c);
        }
      }
      // player car HUD: real gear + rpm + hot nitro exhaust ember stream + backfire pop decay
      const car = S.inCar;
      if (car && car._ph && S.carState === 'driving') {
        const ph = car._ph, sp = specOf(car);
        const rev = car.spd < -0.4;
        if (UI.carGear) UI.carGear.textContent = rev ? 'R' : Math.hypot(car.vx, car.vz) < 0.8 && lastThrot <= 0 ? 'N' : String(ph.gear);
        if (UI.rpmFill) UI.rpmFill.style.width = clampN(ph.rpm / sp.red * 100, 8, 100).toFixed(0) + '%';
        state.health = ph.health / sp.health;
        const brkH = Boolean(keys.KeyS || keys.ArrowDown), gasH = Boolean(keys.KeyW || keys.ArrowUp);
        lastThrot = brkH ? -1 : (gasH ? 1 : 0);
        if (car._backfireT > 0) car._backfireT = Math.max(0, car._backfireT - dt);
        // Emit hot glowing fire embers directly out of the Ferrari's exact triple exhaust tips during nitro!
        if (car._nitroActive || (car._backfireT > 0 && Math.random() < 0.6)) {
          const cg = car.g, sy = Math.sin(cg.rotation.y), cy = Math.cos(cg.rotation.y);
          const tips = car.exhaustTips || [-0.115, 0, 0.115];
          const exY = (car.exhaustPos ? car.exhaustPos.y : 0.285);
          const exZ = (car.exhaustPos ? car.exhaustPos.z : -2.14);
          const tipX = tips[(Math.random() * tips.length) | 0];
          const wx = cg.position.x + sy * exZ + cy * tipX;
          const wz = cg.position.z + cy * exZ - sy * tipX;
          // Sharp flying hot exhaust embers (small & crisp so the 3 volumetric Mach-diamond jet flames stay razor-clear!)
          const jetSpd = car._nitroActive ? 14.0 : 7.0;
          emit(fireMat, wx, exY + (Math.random() - 0.5) * 0.03, wz,
            car.vx - sy * jetSpd + (Math.random() - 0.5) * 1.6,
            0.25 + Math.random() * 0.65,
            car.vz - cy * jetSpd + (Math.random() - 0.5) * 1.6,
            car._nitroActive ? 0.065 + Math.random() * 0.045 : 0.05,
            car._nitroActive ? 0.13 + Math.random() * 0.08 : 0.09,
            -0.65);
          // Subtle rear asphalt orange-blue glow flash via permanent fxPoint pool when not in gun muzzle flash
          if (window.__viLights && __viLights.fxPoint && __viLights.fxPoint.intensity < 2.2) {
            __viLights.fxPoint.color.setHex(car._nitroActive ? 0xff7a28 : 0xffaa44);
            __viLights.fxPoint.position.set(wx - sy * 0.35, 0.42, wz - cy * 0.35);
            __viLights.fxPoint.intensity = car._nitroActive ? (1.6 + Math.random() * 0.6) : 0.9;
            __viLights.fxPoint.distance = 8;
            car._nitroLightOn = true;
          }
        } else if (car._nitroLightOn && window.__viLights && __viLights.fxPoint) {
          __viLights.fxPoint.intensity = 0;
          car._nitroLightOn = false;
        }
        if (ph.dead && S.carState === 'driving') { S.hp = 0; }
      }
      engineUpdate(car, lastThrot, dt);
      updateParts(dt);
      // camera shake (applied after the game placed the camera, before render)
      if (state.shake > 0.001) {
        const k = state.shake * state.shake * 0.16;
        cam.position.x += (Math.random() - 0.5) * k; cam.position.y += (Math.random() - 0.5) * k; cam.position.z += (Math.random() - 0.5) * k;
        state.shake *= Math.pow(0.02, dt);
      }
    } catch (e) { console.warn('vi-drive', e); }
  };
  function restoreTraffic(c) {
    if (c.ax == null) return;
    c.hijacked = false; c._wreck = false; c.vx = c.vz = 0; c._ph.r = 0;
    c.pos = c.ax ? c.g.position.z : c.g.position.x; c.pos = clampN(c.pos, -320, 320);
    c.g.rotation.y = c.ax ? (c.dir > 0 ? 0 : Math.PI) : (c.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    c.g.position.set(c.ax ? c.off : c.pos, 0, c.ax ? c.pos : c.off);
  }
  // silence the old random screech bursts; the continuous squeal replaces them
  try { if (typeof SFX !== 'undefined') SFX.screech = () => {}; } catch (e) {}

  window.__viDrive = { step, simulate, dress, SPEC, damage, explode, emit, smokeMat, smokeDark, fireMat, tyreMat, boom, state, settings, specOf, wreckTraffic };
})();
