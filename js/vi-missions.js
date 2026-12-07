/* ============================================================================
 * vi-missions.js — mission framework (T3-1).
 *
 * The game had exactly one hardcoded objective ("get to the stage") and no structure for
 * anything else. This module adds a real framework: missions made of ordered steps, each
 * step with a type, a completion test, a fail condition and a HUD line, plus rewards,
 * retries and save/load of mission progress.
 *
 * Step types:
 *   reach    { x, z, r }              get within r metres of a point
 *   kill     { n, who }               kill n civilians ('civ') or officers ('cop')
 *   survive  { secs }                 stay alive for secs
 *   steal    { n }                    carjack n vehicles
 *   deliver  { x, z, r }              reach a point while driving
 *
 * Exposes window.__viMissions. Disable with ?vi-off=missions.
 * ========================================================================== */
(function () {
  'use strict';
  if (/[?&]vi-off=[^&]*\bmissions\b/.test(location.search)) return;

  const HUD = () => window.__viHud;

  /* ---------- mission definitions ---------- */
  const MISSIONS = [
    {
      id: 'stage',
      title: 'Get to the stage',
      brief: 'YEN NEETHI Main Stage',
      reward: 5000,
      steps: [
        { type: 'reach', x: 0, z: 320, r: 16, desc: 'Reach the YEN NEETHI stage' },
      ],
    },
    {
      id: 'expressway',
      title: 'Expressway run',
      brief: 'Open the Coastal Expressway',
      reward: 3000,
      steps: [
        { type: 'reach', x: 300, z: 0, r: 24, desc: 'Reach East Bay Tech' },
        { type: 'reach', x: 0, z: 320, r: 20, desc: 'Return to the stage' },
      ],
    },
    {
      id: 'heat',
      title: 'Heat check',
      brief: 'Survive the response',
      reward: 4000,
      steps: [
        { type: 'kill', n: 2, who: 'cop', desc: 'Take down 2 officers' },
        { type: 'survive', secs: 25, desc: 'Survive 25 seconds' },
      ],
    },
    {
      id: 'wheels',
      title: 'New wheels',
      brief: 'Acquire transport',
      reward: 2000,
      steps: [
        { type: 'steal', n: 1, desc: 'Carjack a vehicle' },
        { type: 'deliver', x: 0, z: 320, r: 22, desc: 'Deliver it to the stage' },
      ],
    },
  ];

  let cur = null;          // { def, step, t0, progress }
  let completed = new Set();
  let failed = false;

  function defById(id) { for (const m of MISSIONS) if (m.id === id) return m; return null; }

  function hudLine() {
    if (!cur) return;
    const H = HUD(); if (!H) return;
    const st = cur.def.steps[cur.step];
    const total = cur.def.steps.length;
    // The HUD owns the objective line and recomputes the GPS distance itself, so drive it
    // through setMission rather than calling objective() (which it would overwrite).
    const target = (st.x != null && st.z != null) ? { x: st.x, z: st.z, name: st.desc } : null;
    if (H.setMission) H.setMission({ title: cur.def.title, desc: `${st.desc}  ·  ${cur.step + 1}/${total}`, reward: cur.def.reward, target });
    else H.objective(cur.def.title, `${st.desc}  ·  ${cur.step + 1}/${total}`, (cur.step + (cur.progress || 0)) / total, true);
  }

  function start(id) {
    const def = defById(id) || MISSIONS[0];
    cur = { def, step: 0, t0: performance.now(), progress: 0 };
    failed = false;
    const H = HUD();
    if (H) {
      H.banner(def.title.toLowerCase(), def.brief);
      const st = def.steps[0];
      if (st.type === 'reach' || st.type === 'deliver') H.setWaypoint(st.x, st.z);
    }
    hudLine();
    return cur.def.id;
  }

  function finish(success) {
    const H = HUD();
    if (!cur) return;
    if (success) {
      completed.add(cur.def.id);
      if (H) {
        H.banner('mission passed', `${cur.def.title}  ·  +$${cur.def.reward.toLocaleString()}`);
        try { window.__viceGame && __viceGame.pay(cur.def.reward); } catch (e) {}
      }
    } else {
      failed = true;
      if (H) H.banner('mission failed', cur.def.title);
    }
    if (H && H.setMission) H.setMission(null);
    cur = null;
  }

  function advance() {
    if (!cur) return;
    cur.step++;
    cur.progress = 0;
    if (cur.step >= cur.def.steps.length) { finish(true); return; }
    const st = cur.def.steps[cur.step];
    const H = HUD();
    if (H && (st.type === 'reach' || st.type === 'deliver')) H.setWaypoint(st.x, st.z);
    if (H) H.say('Lucy', st.desc);
    hudLine();
  }

  /* ---------- step tests ---------- */
  function dist2(x, z) {
    try {
      // NOTE: do not name this local `S` — `const S = eval('S')` puts the local binding in
      // its own temporal dead zone, so the eval resolves to the uninitialised local and
      // throws. That silently made every reach step return Infinity.
      const st = eval('S');
      const dx = st.pos.x - x, dz = st.pos.z - z;
      return dx * dx + dz * dz;
    } catch (e) { return Infinity; }
  }
  function inCar() { try { return !!eval('S').inCar; } catch (e) { return false; } }

  let killCiv = 0, killCop = 0, steals = 0;
  // hook the game's civilian-kill signal
  (function hookKills() {
    const prev = window.__viOnCivKill;
    window.__viOnCivKill = function (npc, cause) {
      killCiv++;
      try { if (npc && npc.cop) killCop++; } catch (e) {}
      if (prev) { try { prev(npc, cause); } catch (e) {} }
    };
  })();
  // hook carjacking
  (function hookSteal() {
    const tryHook = () => {
      const D = window.__viDrivers;
      if (!D || !D.carjack || D.__missionHooked) { setTimeout(tryHook, 700); return; }
      const orig = D.carjack;
      D.carjack = function (car) { steals++; return orig.call(D, car); };
      D.__missionHooked = true;
    };
    setTimeout(tryHook, 900);
  })();

  function tick() {
    if (!cur) return;
    const st = cur.def.steps[cur.step];
    if (!st) return;
    let done = false;
    if (st.type === 'reach') {
      done = dist2(st.x, st.z) < st.r * st.r;
    } else if (st.type === 'deliver') {
      done = inCar() && dist2(st.x, st.z) < st.r * st.r;
    } else if (st.type === 'kill') {
      const have = st.who === 'cop' ? killCop : killCiv;
      cur.progress = Math.min(1, have / st.n);
      done = have >= st.n;
    } else if (st.type === 'steal') {
      cur.progress = Math.min(1, steals / st.n);
      done = steals >= st.n;
    } else if (st.type === 'survive') {
      const elapsed = (performance.now() - cur.t0) / 1000;
      cur.progress = Math.min(1, elapsed / st.secs);
      done = elapsed >= st.secs;
      // dying resets the survival clock
      try { if (eval('S').hp <= 0) cur.t0 = performance.now(); } catch (e) {}
    }
    if (done) advance();
    else hudLine();
  }

  /* ---------- per-frame ---------- */
  const prev = window.__viceTick;
  let acc = 0;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try {
      acc += dt;
      if (acc < 0.1) return;   // 10 Hz is plenty for objective checks
      acc = 0;
      tick();
    } catch (e) { console.warn('vi missions', e); }
  };

  window.__viMissions = {
    list: () => MISSIONS.map(m => ({ id: m.id, title: m.title, brief: m.brief, reward: m.reward, steps: m.defSteps || m.steps.length, done: completed.has(m.id) })),
    start,
    restart: () => { if (cur) start(cur.def.id); },
    abort: () => { cur = null; },
    get current() { return cur ? { id: cur.def.id, step: cur.step, progress: cur.progress, title: cur.def.title } : null; },
    get completed() { return [...completed]; },
    get failed() { return failed; },
    // save/load
    snapshot: () => ({ cur: cur ? { id: cur.def.id, step: cur.step, t0: cur.t0 } : null, completed: [...completed] }),
    restore: (s) => {
      if (!s) return;
      completed = new Set(s.completed || []);
      if (s.cur) {
        const def = defById(s.cur.id);
        if (def) { cur = { def, step: s.cur.step || 0, t0: s.cur.t0 || performance.now(), progress: 0 }; hudLine(); }
      }
    },
  };
})();
