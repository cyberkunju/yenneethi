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

  /* ---------- 3. Collision geometry (O(1) spatial hash + zero-alloc circleRect) ---------- */
  const near = [];
  const _crOut = new Float64Array(5);
  function gatherCols(x, z, R) {
    near.length = 0;
    const grid = window.__viColsGrid;
    if (grid) {
      grid.queryGround(x - R, x + R, z - R, z + R, near);
      return near;
    }
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.length >= 6 && (c[4] > 1.6 || c[5] < 0.35)) continue;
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
    const dx = cx - qx, dz = cz - qz, d2 = dx * dx + dz * dz;
    if (d2 > r * r) return false;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      _crOut[0] = dx / d; _crOut[1] = dz / d; _crOut[2] = r - d; _crOut[3] = qx; _crOut[4] = qz;
      return true;
    }
    const l = cx - b[0], rr = b[1] - cx, t = cz - b[2], bb = b[3] - cz, m = Math.min(l, rr, t, bb);
    if (m === l) { _crOut[0] = -1; _crOut[1] = 0; _crOut[2] = l + r; _crOut[3] = b[0]; _crOut[4] = cz; }
    else if (m === rr) { _crOut[0] = 1; _crOut[1] = 0; _crOut[2] = rr + r; _crOut[3] = b[1]; _crOut[4] = cz; }
    else if (m === t) { _crOut[0] = 0; _crOut[1] = -1; _crOut[2] = t + r; _crOut[3] = cx; _crOut[4] = b[2]; }
    else { _crOut[0] = 0; _crOut[1] = 1; _crOut[2] = bb + r; _crOut[3] = cx; _crOut[4] = b[3]; }
    return true;
  }
  function collide(c, ph, sp) {
    const g = c.g, s = Math.sin(g.rotation.y), co = Math.cos(g.rotation.y);
    let worst = 0, hx = 0, hz = 0, hnx = 0, hnz = 0;
    for (let oi = 0; oi < 3; oi++) {
      const off = OFFS[oi];
      const cx = g.position.x + s * off, cz = g.position.z + co * off;
      for (let bi = 0; bi < near.length; bi++) {
        if (!circleRect(cx, cz, sp.hull, near[bi])) continue;
        const dv = impulse(c, ph, sp, _crOut[3], _crOut[4], _crOut[0], _crOut[1], _crOut[2], null);
        if (dv > worst) { worst = dv; hx = _crOut[3]; hz = _crOut[4]; hnx = _crOut[0]; hnz = _crOut[1]; }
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
  // particles & volumetric blast VFX: 100% pooled, zero-GC, never frozen in viStaticWorld!
  function mkTex(sz, fn) {
    const cvs = document.createElement('canvas'); cvs.width = cvs.height = sz;
    fn(cvs.getContext('2d'), sz);
    const t = new THREE.CanvasTexture(cvs);
    t.needsUpdate = true;
    return t;
  }
  const soft = mkTex(128, (g, S) => {
    const c = S * 0.5;
    const gr = g.createRadialGradient(c, c, 0, c, c, c);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gr.addColorStop(0.7, 'rgba(255,255,255,0.16)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  });
  // Organic turbulent multi-lobe volumetric flame puff (white-hot core -> blazing orange -> fiery crimson tendrils)
  const fireTex = mkTex(128, (g, S) => {
    const c = S * 0.5;
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + (i % 2) * 0.35;
      const rad = i === 0 ? 0 : (10 + (i % 3) * 8);
      const px = c + Math.cos(ang) * rad, py = c + Math.sin(ang) * rad;
      const r = i === 0 ? 54 : (26 + (i % 3) * 10);
      const gr = g.createRadialGradient(px, py, 0, px, py, r);
      if (i === 0) {
        gr.addColorStop(0, 'rgba(255,255,235,1.0)');
        gr.addColorStop(0.28, 'rgba(255,215,95,0.92)');
        gr.addColorStop(0.62, 'rgba(255,95,18,0.52)');
        gr.addColorStop(1, 'rgba(180,20,0,0)');
      } else {
        gr.addColorStop(0, 'rgba(255,185,65,0.52)');
        gr.addColorStop(0.55, 'rgba(235,68,12,0.28)');
        gr.addColorStop(1, 'rgba(140,12,0,0)');
      }
      g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
    }
  });
  // Billowing dark volumetric smoke cloud with layered puffs
  const smokeTex = mkTex(128, (g, S) => {
    const c = S * 0.5;
    for (let i = 0; i < 11; i++) {
      const ang = i * 2.399;
      const rad = i === 0 ? 0 : (11 + (i % 4) * 7);
      const px = c + Math.cos(ang) * rad, py = c + Math.sin(ang) * rad;
      const r = i === 0 ? 48 : (22 + (i % 3) * 10);
      const gr = g.createRadialGradient(px, py, 0, px, py, r);
      const shade = 200 + (i % 3) * 20;
      gr.addColorStop(0, `rgba(${shade},${shade},${shade},0.55)`);
      gr.addColorStop(0.55, `rgba(${shade - 40},${shade - 40},${shade - 40},0.28)`);
      gr.addColorStop(1, 'rgba(80,80,80,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
    }
  });
  // Incandescent spark / ember streak
  const sparkTex = mkTex(64, (g, S) => {
    const c = S * 0.5;
    const gr = g.createRadialGradient(c, c, 0, c, c, c);
    gr.addColorStop(0, 'rgba(255,255,245,1)');
    gr.addColorStop(0.22, 'rgba(255,210,110,0.95)');
    gr.addColorStop(0.55, 'rgba(255,95,18,0.45)');
    gr.addColorStop(1, 'rgba(255,40,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  });
  // Expanding radial blast shockwave ring
  const ringTex = mkTex(128, (g, S) => {
    const c = S * 0.5;
    const gr = g.createRadialGradient(c, c, c * 0.58, c, c, c);
    gr.addColorStop(0, 'rgba(255,140,40,0)');
    gr.addColorStop(0.55, 'rgba(255,185,95,0.42)');
    gr.addColorStop(0.80, 'rgba(255,245,205,0.95)');
    gr.addColorStop(0.92, 'rgba(255,120,30,0.45)');
    gr.addColorStop(1, 'rgba(255,60,10,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  });
  // Dark scorched asphalt crater decal
  const scorchTex = mkTex(128, (g, S) => {
    const c = S * 0.5;
    const gr = g.createRadialGradient(c, c, 0, c, c, c);
    gr.addColorStop(0, 'rgba(8,6,6,0.92)');
    gr.addColorStop(0.45, 'rgba(18,14,12,0.72)');
    gr.addColorStop(0.78, 'rgba(25,20,18,0.28)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  });

  const POOL = 220, parts = [];
  const fxGroup = new THREE.Group();
  fxGroup.name = 'viFxPool';
  fxGroup.visible = false;
  fxGroup.matrixAutoUpdate = false;
  const FX_NOOP = function () {};
  fxGroup.updateMatrixWorld = FX_NOOP;
  fxGroup.userData = { __dynamic: true, __fx: true, __noMerge: true };
  scene.add(fxGroup);
  const activeParts = [];
  let activeBlasts = 0, activeWrecks = 0;

  const smokeMat = new THREE.SpriteMaterial({ map: smokeTex, color: 0x5d5a5c, transparent: true, depthWrite: false, opacity: 0.55 });
  const smokeDark = new THREE.SpriteMaterial({ map: smokeTex, color: 0x161416, transparent: true, depthWrite: false, opacity: 0.82 });
  const tyreMat = new THREE.SpriteMaterial({ map: soft, color: 0xd9dbe2, transparent: true, depthWrite: false, opacity: 0.34 });
  const fireMat = new THREE.SpriteMaterial({ map: fireTex, color: new THREE.Color(1.0, 0.58, 0.20).multiplyScalar(2.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.95 });
  const sparkMat = new THREE.SpriteMaterial({ map: sparkTex, color: new THREE.Color(1.0, 0.78, 0.35).multiplyScalar(3.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 1.0 });
  for (let i = 0; i < POOL; i++) {
    const s = new THREE.Sprite(smokeMat);
    s.visible = false;
    s.frustumCulled = false;
    s.matrixAutoUpdate = false;
    s.userData = { life: 0, active: false, __dynamic: true, __fx: true };
    fxGroup.add(s);
    parts.push(s);
  }
  let pI = 0;
  function wakeFxGroup() {
    if (!fxGroup.visible) fxGroup.visible = true;
  }
  function emit(mat, x, y, z, vx, vy, vz, size, life, grow, opts) {
    wakeFxGroup();
    const s = parts[pI++ % POOL], mm = s.userData.mats || (s.userData.mats = {});
    const m = mm[mat.uuid] || (mm[mat.uuid] = mat.clone());
    m.userData.base = mat.opacity;
    m.rotation = Math.random() * Math.PI * 2;
    s.material = m;
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    s.updateMatrix();
    s.matrixWorld.copy(s.matrix);
    s.visible = true;
    const o = opts || {};
    if (!s.userData.active) { s.userData.active = true; activeParts.push(s); }
    Object.assign(s.userData, {
      life, max: life, vx, vy, vz, grow, size,
      grav: o.grav || 0,
      drag: o.drag || 0,
      spin: o.spin != null ? o.spin : (Math.random() - 0.5) * 1.8,
      isFire: mat === fireMat
    });
    return s;
  }

  // Pooled 3D Volumetric GLSL Fireball + Expanding Shockwave Ring + Scorch Crater (4 reusable rigs, 0 GC!)
  const blastGeo = new THREE.IcosahedronGeometry(1.0, 4);
  const ringGeo = new THREE.PlaneGeometry(2.0, 2.0).rotateX(-Math.PI / 2);
  const scorchGeo = new THREE.PlaneGeometry(6.8, 6.8).rotateX(-Math.PI / 2);
  const scorchMat = new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, depthWrite: false, opacity: 0.88, polygonOffset: true, polygonOffsetFactor: -2 });
  const BLAST_VERT = `
    uniform float uTime;
    uniform float uAge;
    varying vec3 vNorm;
    varying vec3 vObjPos;
    varying vec3 vViewDir;
    float hash3(vec3 p) {
      return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
    }
    float vnoise(vec3 p) {
      vec3 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
        f.z
      );
    }
    void main() {
      vec3 p = position * 2.4 + vec3(0.0, -uTime * 2.6, 0.0);
      float n = vnoise(p) * 0.65 + vnoise(p * 2.1 + vec3(3.1, -uTime * 3.8, 1.7)) * 0.35;
      float disp = (n - 0.48) * (0.38 + uAge * 0.42);
      vObjPos = position;
      vec3 displaced = position + normal * disp;
      vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
      vNorm = normalize(normalMatrix * normal);
      vViewDir = normalize(-mvPos.xyz);
      gl_Position = projectionMatrix * mvPos;
    }
  `;
  const BLAST_FRAG = `
    uniform float uTime;
    uniform float uAge;
    varying vec3 vNorm;
    varying vec3 vObjPos;
    varying vec3 vViewDir;
    float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float vn3(vec3 p) {
      vec3 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y),
        f.z
      );
    }
    void main() {
      float ndv = clamp(abs(dot(normalize(vNorm), normalize(vViewDir))), 0.0, 1.0);
      // Multi-octave per-pixel 3D billowing cauliflower turbulence (zero low-poly silhouette!)
      vec3 q = vObjPos * 3.4 + vec3(0.0, -uTime * 3.0, 0.0);
      float fbm = vn3(q) * 0.54 + vn3(q * 2.15 + vec3(4.2, -uTime * 2.1, 1.3)) * 0.30 + vn3(q * 4.5) * 0.16;
      // Soft volumetric Fresnel edge dissolution so outer edge is always wispy flame & smoke, never a hard polygon!
      float edgeSoft = smoothstep(0.14, 0.64, ndv + (fbm - 0.48) * 0.55);
      // Deep crevices glow white-hot -> molten orange -> fiery crimson, outer billows cool into dark charcoal soot
      float crackHeat = (1.0 - fbm) * 1.15 + ndv * 0.45 - uAge * 0.95;
      float heat = clamp(crackHeat, 0.0, 1.0);
      vec3 soot = vec3(0.05, 0.04, 0.045);
      vec3 crimson = vec3(1.05, 0.12, 0.01);
      vec3 orange = vec3(2.35, 0.68, 0.06);
      vec3 core = vec3(3.1, 2.35, 1.05);
      vec3 col = mix(soot, crimson, smoothstep(0.16, 0.42, heat));
      col = mix(col, orange, smoothstep(0.40, 0.72, heat));
      col = mix(col, core, smoothstep(0.72, 0.96, heat));
      float erode = smoothstep(uAge * 1.05 - 0.12, uAge * 1.05 + 0.24, fbm * 0.75 + ndv * 0.42);
      float alpha = clamp(edgeSoft * erode * (1.0 - smoothstep(0.58, 1.0, uAge)), 0.0, 1.0);
      if (alpha < 0.02) discard;
      gl_FragColor = vec4(col, alpha * 0.94);
    }
  `;
  const BLAST_POOL = [];
  for (let i = 0; i < 4; i++) {
    const bMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAge: { value: 0 } },
      vertexShader: BLAST_VERT, fragmentShader: BLAST_FRAG,
      transparent: true, depthWrite: false, side: THREE.FrontSide
    });
    const ball = new THREE.Mesh(blastGeo, bMat);
    ball.visible = false; ball.frustumCulled = false; ball.matrixAutoUpdate = false; ball.renderOrder = 8;
    ball.userData = { __dynamic: true, __fx: true, __noMerge: true };
    const rMat = new THREE.MeshBasicMaterial({ map: ringTex, color: new THREE.Color(1.0, 0.65, 0.25).multiplyScalar(2.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, rMat);
    ring.visible = false; ring.frustumCulled = false; ring.matrixAutoUpdate = false; ring.renderOrder = 7;
    ring.userData = { __dynamic: true, __fx: true, __noMerge: true };
    const sc = new THREE.Mesh(scorchGeo, scorchMat);
    sc.visible = false; sc.frustumCulled = false; sc.matrixAutoUpdate = false; sc.renderOrder = 2;
    sc.userData = { __dynamic: true, __fx: true, __noMerge: true };
    fxGroup.add(ball, ring, sc);
    BLAST_POOL.push({ ball, bMat, ring, rMat, sc, age: 99, maxAge: 1.05, scAge: 99, maxScale: 5.8, ringScale: 12.0, x: 0, y: 0, z: 0 });
  }
  let blastIdx = 0;

  // Pooled 3D Volumetric Roaring Car-Wreck Flame Rig (4 reusable animated GLSL flame tongues, 0 GC!)
  const WRECK_FLAME_VERT = `
    uniform float uTime;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec3 p = position;
      float h = clamp(uv.y, 0.0, 1.0);
      float sway = sin(uTime * 9.5 + p.x * 3.2 + h * 5.0) * 0.16 * h;
      float swayZ = cos(uTime * 8.2 + p.z * 3.7 + h * 4.5) * 0.14 * h;
      p.x += sway;
      p.z += swayZ;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }
  `;
  const WRECK_FLAME_FRAG = `
    uniform float uTime;
    uniform float uSeed;
    varying vec2 vUv;
    float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n2(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y);
    }
    void main() {
      float x = abs(vUv.x - 0.5) * 2.0;
      float y = vUv.y;
      vec2 np = vec2(vUv.x * 4.2 + uSeed, y * 3.6 - uTime * 3.8);
      float fbm = n2(np) * 0.62 + n2(np * 2.3 + vec2(1.7, -uTime * 2.4)) * 0.38;
      float shape = (1.0 - x * (0.75 + y * 0.85)) * (1.0 - y * 0.82) + (fbm - 0.46) * (0.45 + y * 0.65);
      float mask = smoothstep(0.18, 0.52, shape) * smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.75, 1.0, y));
      if (mask < 0.02) discard;
      vec3 red = vec3(1.4, 0.16, 0.01);
      vec3 orange = vec3(2.6, 0.88, 0.10);
      vec3 yellow = vec3(3.4, 2.85, 1.35);
      float t = clamp(shape * 1.15 - y * 0.32, 0.0, 1.0);
      vec3 col = mix(red, orange, smoothstep(0.18, 0.55, t));
      col = mix(col, yellow, smoothstep(0.55, 0.92, t));
      gl_FragColor = vec4(col, mask * 0.92);
    }
  `;
  function buildFlameClusterGeo() {
    // 3 crossed curved flame quads (engine + cabin fire cluster, ~12 tris total!)
    const pos = [], uv = [], idx = [];
    const quads = [
      { ox: 0, oz: 0, w: 1.55, h: 2.35, rot: 0 },
      { ox: 0, oz: 0, w: 1.45, h: 2.20, rot: Math.PI / 3 },
      { ox: 0, oz: 0, w: 1.45, h: 2.15, rot: -Math.PI / 3 },
      { ox: 0.35, oz: -0.95, w: 1.15, h: 1.75, rot: 0.45 },
      { ox: -0.35, oz: -0.95, w: 1.15, h: 1.70, rot: -0.45 }
    ];
    let base = 0;
    for (let q = 0; q < quads.length; q++) {
      const Q = quads[q], c = Math.cos(Q.rot), s = Math.sin(Q.rot), hw = Q.w * 0.5;
      const segs = 3;
      for (let r = 0; r <= segs; r++) {
        const ty = r / segs, y = ty * Q.h;
        pos.push(Q.ox - c * hw, y, Q.oz - s * hw, Q.ox + c * hw, y, Q.oz + s * hw);
        uv.push(0, ty, 1, ty);
      }
      for (let r = 0; r < segs; r++) {
        const a = base + r * 2, b = a + 1, cc = a + 2, d = a + 3;
        idx.push(a, b, d, a, d, cc);
      }
      base += (segs + 1) * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }
  const wreckFlameGeo = buildFlameClusterGeo();
  const WRECK_FIRES = [];
  for (let i = 0; i < 4; i++) {
    const fm = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSeed: { value: i * 13.7 } },
      vertexShader: WRECK_FLAME_VERT, fragmentShader: WRECK_FLAME_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(wreckFlameGeo, fm);
    mesh.visible = false; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 9;
    mesh.userData = { __dynamic: true, __fx: true, __noMerge: true };
    fxGroup.add(mesh);
    WRECK_FIRES.push({ mesh, mat: fm, car: null, life: 0, maxLife: 45 });
  }
  let wreckFireIdx = 0;
  function attachWreckFire(car) {
    wakeFxGroup();
    // Reuse existing rig if car already has one
    let slot = WRECK_FIRES.find(w => w.car === car);
    if (!slot) slot = WRECK_FIRES[wreckFireIdx++ % WRECK_FIRES.length];
    if (!slot.mesh.visible) activeWrecks++;
    slot.car = car;
    slot.life = slot.maxLife;
    slot.mesh.visible = true;
  }

  let blastLightT = 0, blastLightX = 0, blastLightY = 1.5, blastLightZ = 0, blastLightPeak = 0;
  let fxClock = 0;

  function triggerExplosion(x, y, z, radius, opts) {
    const R = radius || 9.0;
    const isBig = !opts || opts.big !== false;
    const flr = (typeof gY === 'function' ? gY(x, z) : 0);
    const by = Math.max(flr + 0.35, y || (flr + 0.8));

    // 1) Pooled 3D Volumetric GLSL Fireball + Ground Shockwave Ring + Scorch Crater
    wakeFxGroup();
    const b = BLAST_POOL[blastIdx++ % BLAST_POOL.length];
    if (!b.ball.visible && !b.sc.visible) activeBlasts++;
    b.age = 0;
    b.maxAge = isBig ? 1.05 : 0.82;
    b.maxScale = isBig ? Math.max(3.2, R * 0.38) : Math.max(2.6, R * 0.30);
    b.ringScale = Math.max(9.5, R * 1.35);
    b.scAge = 0;
    b.x = x; b.y = by; b.z = z;
    b.ball.position.set(x, by + 0.5, z);
    b.ball.scale.setScalar(0.6);
    b.ball.updateMatrix(); b.ball.matrixWorld.copy(b.ball.matrix);
    b.ball.visible = true;
    b.ring.position.set(x, flr + 0.14, z);
    b.ring.scale.setScalar(0.8);
    b.ring.updateMatrix(); b.ring.matrixWorld.copy(b.ring.matrix);
    b.ring.visible = true;
    b.sc.position.set(x, flr + 0.06, z);
    b.sc.rotation.y = Math.random() * Math.PI * 2;
    b.sc.updateMatrix(); b.sc.matrixWorld.copy(b.sc.matrix);
    b.sc.visible = true;

    // 2) Dense Layered Turbulent Fire Plumes (inner incandescent core + wide fiery billows)
    const nFire = isBig ? 34 : 26;
    for (let i = 0; i < nFire; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * (isBig ? 10.5 : 8.5);
      const up = 2.5 + Math.random() * (isBig ? 10.5 : 8.0);
      emit(fireMat,
        x + (Math.random() - 0.5) * 1.4, by + Math.random() * 1.1, z + (Math.random() - 0.5) * 1.4,
        Math.cos(ang) * spd, up, Math.sin(ang) * spd,
        (isBig ? 1.7 : 1.3) + Math.random() * 2.2,
        0.55 + Math.random() * 0.55,
        1.45,
        { drag: 2.2, grav: -1.4 }
      );
    }
    // 3) Billowing Thick Black Smoke Mushroom Column
    const nSmoke = isBig ? 24 : 18;
    for (let i = 0; i < nSmoke; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 5.2;
      emit(smokeDark,
        x + (Math.random() - 0.5) * 2.2, by + 0.8 + Math.random() * 1.6, z + (Math.random() - 0.5) * 2.2,
        Math.cos(ang) * spd, 3.2 + Math.random() * 5.5, Math.sin(ang) * spd,
        2.1 + Math.random() * 1.8,
        2.8 + Math.random() * 1.8,
        0.72,
        { drag: 1.1, grav: -0.6 }
      );
    }
    // 4) High-Velocity Molten Sparks & Embers Arcing Under Gravity
    const nSparks = isBig ? 26 : 20;
    for (let i = 0; i < nSparks; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 6.0 + Math.random() * 16.0;
      emit(sparkMat,
        x + (Math.random() - 0.5) * 0.8, by + 0.6 + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.8,
        Math.cos(ang) * spd, 5.0 + Math.random() * 11.5, Math.sin(ang) * spd,
        0.22 + Math.random() * 0.28,
        0.65 + Math.random() * 0.75,
        -0.45,
        { drag: 0.45, grav: 17.5 }
      );
    }

    // 5) Dynamic HDR Explosion Fire Light on surrounding street & buildings (permanent fxPoint pool!)
    blastLightT = 1.15;
    blastLightPeak = isBig ? 28 : 22;
    blastLightX = x; blastLightY = by + 2.2; blastLightZ = z;
    if (window.__viLights && __viLights.fxPoint) {
      __viLights.fxPoint.color.setHex(0xff7722);
      __viLights.fxPoint.position.set(blastLightX, blastLightY, blastLightZ);
      __viLights.fxPoint.distance = 36;
      __viLights.fxPoint.intensity = blastLightPeak;
    }

    // 6) Camera Shake + Sub-Bass Explosion Boom
    const dCam = Math.hypot(x - cam.position.x, z - cam.position.z);
    state.shake = Math.min(2.6, state.shake + (isBig ? 1.9 : 1.5) * Math.max(0, 1 - dCam / 75));
    boom(Math.max(0.12, 1 - dCam / 145));
  }

  function updateParts(dt) {
    if (!fxGroup.visible && blastLightT <= 0) return;
    fxClock += dt;
    // Update ONLY active sprite particles (0 iterations when idle!)
    for (let i = activeParts.length - 1; i >= 0; i--) {
      const s = activeParts[i];
      const u = s.userData;
      u.life -= dt;
      if (u.life <= 0) {
        s.visible = false;
        u.active = false;
        activeParts[i] = activeParts[activeParts.length - 1];
        activeParts.pop();
        continue;
      }
      if (u.drag) {
        const df = Math.max(0, 1 - u.drag * dt);
        u.vx *= df; u.vz *= df;
      }
      if (u.grav) u.vy -= u.grav * dt;
      s.position.x += u.vx * dt; s.position.y += u.vy * dt; s.position.z += u.vz * dt;
      if (u.grav > 0 && s.position.y < 0.08) { s.position.y = 0.08; u.vy *= -0.35; u.vx *= 0.6; u.vz *= 0.6; }
      u.size = Math.max(0.04, u.size * (1 + u.grow * dt));
      s.scale.setScalar(u.size);
      s.updateMatrix();
      s.matrixWorld.copy(s.matrix);
      const frac = u.life / u.max;
      s.material.rotation += (u.spin || 0) * dt;
      s.material.opacity = (s.material.userData.base ?? 1) * Math.min(1, frac * 1.85);
    }

    // Update 3D Volumetric GLSL Fireballs + Expanding Shockwaves + Scorch Craters
    let liveBlasts = 0;
    if (activeBlasts > 0) {
      for (let i = 0; i < BLAST_POOL.length; i++) {
        const b = BLAST_POOL[i];
        if (b.age < b.maxAge) {
          b.age += dt;
          const t = Math.min(1, b.age / b.maxAge);
          const easeOut = 1 - Math.pow(1 - t, 3);
          const sc = 0.65 + easeOut * b.maxScale;
          b.ball.scale.set(sc, sc * (0.92 + t * 0.35), sc);
          b.ball.position.y = b.y + 0.4 + easeOut * 2.1;
          b.ball.updateMatrix(); b.ball.matrixWorld.copy(b.ball.matrix);
          b.bMat.uniforms.uTime.value = fxClock;
          b.bMat.uniforms.uAge.value = t;
          if (b.age >= b.maxAge) b.ball.visible = false;

          const rt = Math.min(1, b.age / 0.46);
          if (rt < 1) {
            const rSc = 0.8 + (1 - Math.pow(1 - rt, 2.4)) * b.ringScale;
            b.ring.scale.setScalar(rSc);
            b.ring.updateMatrix(); b.ring.matrixWorld.copy(b.ring.matrix);
            b.rMat.opacity = (1 - rt) * 0.92;
          } else {
            b.ring.visible = false;
          }
        }
        if (b.sc.visible) {
          b.scAge += dt;
          if (b.scAge > 45) b.sc.visible = false;
        }
        if (b.ball.visible || b.ring.visible || b.sc.visible) liveBlasts++;
      }
      activeBlasts = liveBlasts;
    }

    // Update Pooled 3D Roaring Car-Wreck Flame Clusters & Flickering Firelight
    let nearestFire = null, nearestFireD2 = 42 * 42;
    let liveWrecks = 0;
    if (activeWrecks > 0) {
      for (let i = 0; i < WRECK_FIRES.length; i++) {
        const wf = WRECK_FIRES[i];
        if (!wf.car || !wf.mesh.visible) continue;
        wf.life -= dt;
        if (wf.life <= 0 || !wf.car._ph || !wf.car._ph.dead) {
          wf.mesh.visible = false; wf.car = null; continue;
        }
        liveWrecks++;
        const cg = wf.car.g;
        const sy = Math.sin(cg.rotation.y), cy = Math.cos(cg.rotation.y);
        const intensity = Math.min(1, wf.life / 8.0);
        wf.mesh.position.set(cg.position.x + sy * 1.05, cg.position.y + 0.62, cg.position.z + cy * 1.05);
        wf.mesh.rotation.y = cg.rotation.y;
        wf.mesh.scale.set(0.95 + intensity * 0.25, 0.45 + intensity * 0.85, 0.95 + intensity * 0.25);
        wf.mesh.updateMatrix(); wf.mesh.matrixWorld.copy(wf.mesh.matrix);
        wf.mat.uniforms.uTime.value = fxClock;
        const dx = cg.position.x - cam.position.x, dz = cg.position.z - cam.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < nearestFireD2) { nearestFireD2 = d2; nearestFire = wf; }
      }
      activeWrecks = liveWrecks;
    }

    // Sleep entire FX group when idle (0 scene-graph & 0 frustum traversal cost!)
    if (activeParts.length === 0 && activeBlasts === 0 && activeWrecks === 0) {
      fxGroup.visible = false;
    }

    // Drive permanent fxPoint light for active blasts OR flickering burning car wrecks
    if (window.__viLights && __viLights.fxPoint) {
      if (blastLightT > 0) {
        blastLightT = Math.max(0, blastLightT - dt);
        const k = blastLightT / 1.15;
        __viLights.fxPoint.color.setHex(0xff7722);
        __viLights.fxPoint.position.set(blastLightX, blastLightY, blastLightZ);
        __viLights.fxPoint.distance = 36;
        __viLights.fxPoint.intensity = blastLightPeak * k * k * (0.85 + 0.3 * Math.sin(fxClock * 42));
      } else if (nearestFire && __viLights.fxPoint.intensity < 12) {
        const flick = 5.5 + 3.2 * Math.sin(fxClock * 19.3) * Math.cos(fxClock * 11.7);
        const fade = Math.min(1, nearestFire.life / 8.0);
        __viLights.fxPoint.color.setHex(0xff5a12);
        __viLights.fxPoint.position.set(nearestFire.mesh.position.x, nearestFire.mesh.position.y + 1.1, nearestFire.mesh.position.z);
        __viLights.fxPoint.distance = 22;
        __viLights.fxPoint.intensity = flick * fade;
      }
    }
  }

  // Realistic Scorched Charred-Metal Car Wreck PBR Materials (blistered soot + glowing hot ember crevices!)
  const burntBodyTex = mkTex(256, (g, S) => {
    g.fillStyle = '#181515'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1600; i++) {
      const v = 14 + ((Math.random() * 34) | 0);
      g.fillStyle = `rgb(${v + 4},${v},${v})`;
      g.fillRect(Math.random() * S, Math.random() * S, 2 + Math.random() * 10, 2 + Math.random() * 8);
    }
    // Scorched blistered ash patches
    for (let i = 0; i < 45; i++) {
      const px = Math.random() * S, py = Math.random() * S, r = 6 + Math.random() * 20;
      const gr = g.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, 'rgba(62,54,48,0.45)');
      gr.addColorStop(1, 'rgba(12,10,10,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
    }
  });
  burntBodyTex.wrapS = burntBodyTex.wrapT = THREE.RepeatWrapping;
  burntBodyTex.encoding = THREE.sRGBEncoding;
  const burntEmTex = mkTex(256, (g, S) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    // Glowing residual molten orange-red ember seams & heat spots
    for (let i = 0; i < 55; i++) {
      const px = Math.random() * S, py = Math.random() * S, r = 3 + Math.random() * 12;
      const gr = g.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, 'rgba(255,140,30,0.85)');
      gr.addColorStop(0.5, 'rgba(210,38,4,0.45)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
    }
  });
  burntEmTex.wrapS = burntEmTex.wrapT = THREE.RepeatWrapping;
  burntEmTex.encoding = THREE.sRGBEncoding;
  const burntBodyMat = new THREE.MeshStandardMaterial({
    map: burntBodyTex, emissiveMap: burntEmTex,
    color: 0x36302e, emissive: new THREE.Color(0xff4208), emissiveIntensity: 1.05,
    roughness: 0.78, metalness: 0.45, envMapIntensity: 0.85
  });
  const burntTireMat = new THREE.MeshStandardMaterial({ color: 0x0d0c0c, roughness: 0.96, metalness: 0.05 });

  function updateDamageFx(c, ph, sp, dt) {
    const k = ph.health / sp.health, g = c.g;
    if (k > 0.45 && !ph.dead) return;
    const cp = cam.position; if ((g.position.x - cp.x) ** 2 + (g.position.z - cp.z) ** 2 > 140 * 140) return;
    ph.smokeT -= dt; if (ph.smokeT > 0) return;
    ph.smokeT = ph.dead ? 0.045 : k < 0.08 ? 0.04 : 0.09;
    const s = Math.sin(g.rotation.y), co = Math.cos(g.rotation.y);
    const hx = g.position.x + s * 1.25, hz = g.position.z + co * 1.25;
    const dark = k < 0.25 || ph.dead;
    emit(dark ? smokeDark : smokeMat,
      hx + (Math.random() - 0.5) * 0.9, 1.15 + Math.random() * 0.3, hz + (Math.random() - 0.5) * 0.9,
      (Math.random() - 0.5) * 0.9, 2.2 + Math.random() * 1.6, (Math.random() - 0.5) * 0.9,
      ph.dead ? (0.95 + Math.random() * 0.5) : 0.65,
      ph.dead ? 3.2 : 2.2,
      0.85,
      { drag: 0.5 }
    );
    if (k < 0.08 || ph.dead) {
      // Roaring turbulent hood + cabin flames + rising glowing orange ember sparks!
      emit(fireMat,
        hx + (Math.random() - 0.5) * 1.1, 0.92 + Math.random() * 0.45, hz + (Math.random() - 0.5) * 1.1,
        (Math.random() - 0.5) * 0.7, 2.2 + Math.random() * 1.4, (Math.random() - 0.5) * 0.7,
        (ph.dead ? 0.95 : 0.6) + Math.random() * 0.65,
        0.38 + Math.random() * 0.22,
        0.55
      );
      if (ph.dead && Math.random() < 0.55) {
        emit(sparkMat,
          hx + (Math.random() - 0.5) * 1.2, 1.05 + Math.random() * 0.4, hz + (Math.random() - 0.5) * 1.2,
          (Math.random() - 0.5) * 2.4, 3.2 + Math.random() * 2.8, (Math.random() - 0.5) * 2.4,
          0.14 + Math.random() * 0.14,
          0.65 + Math.random() * 0.55,
          -0.35,
          { drag: 0.6, grav: 2.5 }
        );
      }
      if (!ph.dead) { ph.burn += dt * 9; if (ph.burn > 6) explode(c); }
    }
  }
  function explode(c) {
    const ph = dress(c); if (ph.dead) return; ph.dead = true; ph.health = 0;
    const g = c.g, x = g.position.x, z = g.position.z;
    // Immediately reveal real 3D car mesh (if traffic car was instanced in viFleetInst)
    if (c._lodNode) c._lodNode.visible = true;
    // Char ONLY visible real car body/trim/wheel meshes — NEVER touch c.hitBox or invisible/transparent/FX meshes!
    ph.body.traverse(o => {
      if (!o.isMesh || o.isSkinnedMesh || isPlayerNode(o)) return;
      if (o === c.hitBox || !o.material || o.material.visible === false || o.material.transparent) return;
      if (o.userData && (o.userData.__fx || o.userData.isHitBox)) return;
      o.material = (o.name && /wheel|tire/i.test(o.name)) ? burntTireMat : burntBodyMat;
    });
    if (c.hitBox) c.hitBox.visible = false;
    c.nitroFlames && c.nitroFlames.forEach(f => (f.visible = false));
    // Trigger full 3D Volumetric Fireball + Shockwave + Sparks + Black Smoke + Firelight + Boom!
    triggerExplosion(x, g.position.y + 0.9, z, 9.5, { big: true });
    // Mount continuous 3D Volumetric Roaring Flame Cluster over the wrecked hood & cabin!
    attachWreckFire(c);
    c.vx += (Math.random() - 0.5) * 3.5; c.vz += (Math.random() - 0.5) * 3.5; ph.hv += 4.2;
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
        { // Round-2 lossless: dirty-check DOM writes (values identical, writes only on change)
          const gv = rev ? 'R' : Math.hypot(car.vx, car.vz) < 0.8 && lastThrot <= 0 ? 'N' : String(ph.gear);
          if (UI.carGear && UI.carGear._v !== gv) { UI.carGear._v = gv; UI.carGear.textContent = gv; }
          const rv = clampN(ph.rpm / sp.red * 100, 8, 100).toFixed(0) + '%';
          if (UI.rpmFill && UI.rpmFill._v !== rv) { UI.rpmFill._v = rv; UI.rpmFill.style.width = rv; }
        }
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

  window.__viDrive = { step, simulate, dress, SPEC, damage, explode, triggerExplosion, emit, smokeMat, smokeDark, fireMat, sparkMat, tyreMat, boom, state, settings, specOf, wreckTraffic };
})();
