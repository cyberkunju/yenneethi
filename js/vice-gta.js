/* ============================================================================
   VICE GTA LAYER for game.html
   Loaded after the inline game script, so it shares its top-level globals
   (THREE, scene, ren, cam, S, allCars, traffic, heroCar, ac, NB, showMsg, ...).
   Adds: trailer colour grade + vignette, Pricedown cash HUD, near-miss / drift /
   top-speed payouts, procedural in-car radio with station banner, GTA-style
   vehicle name card, phone notifications, speed streaks.
   ========================================================================== */
(() => {
  'use strict';
  if (typeof scene === 'undefined' || typeof S === 'undefined') return;
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------- Styles ---------- */
  const css = `
  @font-face { font-family: 'Pricedown'; src: url('assets/font/Pricedown%20Bl.otf') format('opentype'); font-display: swap; }
  #vx-grade { position: fixed; inset: 0; pointer-events: none; z-index: 2;
    background:
      radial-gradient(120% 90% at 50% 45%, rgba(0,0,0,0) 55%, rgba(18,6,30,.42) 100%),
      linear-gradient(180deg, rgba(76,95,202,.10) 0%, rgba(0,0,0,0) 35%, rgba(0,0,0,0) 70%, rgba(247,102,133,.08) 100%);
    mix-blend-mode: normal; }
  #vx-speed { position: fixed; inset: 0; pointer-events: none; z-index: 2; opacity: 0; transition: opacity .25s;
    background:
      repeating-conic-gradient(from 0deg at 50% 52%, rgba(255,255,255,.05) 0deg 1.2deg, rgba(255,255,255,0) 1.2deg 7deg);
    -webkit-mask: radial-gradient(closest-side, transparent 62%, #000 100%);
            mask: radial-gradient(closest-side, transparent 62%, #000 100%); }
  #vx-cash { font-family: 'Pricedown', 'Bebas Neue', Impact, sans-serif; font-size: 34px; line-height: 1;
    color: #a6ef7a; letter-spacing: 1px; -webkit-text-stroke: 1.6px #0b1606; paint-order: stroke fill;
    text-shadow: 0 3px 0 rgba(0,0,0,.55), 0 0 18px rgba(120,255,120,.18); transition: transform .18s; }
  #vx-cash.bump { transform: scale(1.12); color: #e9ffd9; }
  #vx-cash-delta { font-family: 'Pricedown', 'Bebas Neue', Impact, sans-serif; font-size: 22px; color: #a6ef7a;
    -webkit-text-stroke: 1.2px #0b1606; paint-order: stroke fill; opacity: 0; transition: opacity .3s, transform .3s; transform: translateY(6px); }
  #vx-cash-delta.show { opacity: 1; transform: translateY(0); }
  #vx-bonus { position: fixed; left: 50%; top: 30%; transform: translate(-50%, 0) scale(.9); z-index: 5; pointer-events: none;
    text-align: center; opacity: 0; transition: opacity .2s, transform .25s cubic-bezier(.2,1.6,.4,1); }
  #vx-bonus.show { opacity: 1; transform: translate(-50%, 0) scale(1); }
  #vx-bonus .t { font-family: 'Pricedown', 'Bebas Neue', Impact, sans-serif; font-size: 46px; line-height: .95;
    color: #ffa948; -webkit-text-stroke: 2px #1a0710; paint-order: stroke fill; text-shadow: 0 4px 0 rgba(0,0,0,.5); }
  #vx-bonus .s { font-family: 'Oswald', 'Bebas Neue', sans-serif; font-weight: 600; font-size: 15px; letter-spacing: 3px;
    color: #fff1dc; text-shadow: 0 2px 6px #000; margin-top: 4px; }
  #vx-radio { position: fixed; left: 50%; top: 74px; transform: translateX(-50%); z-index: 5; pointer-events: none;
    text-align: center; opacity: 0; transition: opacity .35s; }
  #vx-radio.show { opacity: 1; }
  #vx-radio .st { font-family: 'Pricedown', 'Bebas Neue', Impact, sans-serif; font-size: 30px; color: #fff1dc;
    -webkit-text-stroke: 1.4px #120616; paint-order: stroke fill; text-shadow: 0 3px 0 rgba(0,0,0,.5); letter-spacing: 1px; }
  #vx-radio .tr { font-family: 'Oswald', sans-serif; font-weight: 500; font-size: 13px; letter-spacing: 2px; color: #ffa948;
    text-shadow: 0 2px 6px #000; }
  #vx-radio .dots { margin-top: 5px; display: flex; gap: 6px; justify-content: center; }
  #vx-radio .dots i { width: 7px; height: 7px; border-radius: 50%; background: rgba(255,241,220,.3); display: block; }
  #vx-radio .dots i.on { background: #ff885f; box-shadow: 0 0 8px #ff885f; }
  #vx-veh { position: fixed; right: 26px; bottom: 236px; z-index: 5; pointer-events: none; text-align: right;
    opacity: 0; transform: translateX(14px); transition: opacity .4s, transform .4s; }
  #vx-veh.show { opacity: 1; transform: translateX(0); }
  #vx-veh .n { font-family: 'Pricedown', 'Bebas Neue', Impact, sans-serif; font-size: 40px; line-height: .95; color: #fff;
    -webkit-text-stroke: 1.6px #120616; paint-order: stroke fill; text-shadow: 0 3px 0 rgba(0,0,0,.5); }
  #vx-veh .c { font-family: 'Oswald', sans-serif; font-weight: 600; font-size: 14px; letter-spacing: 3px; text-shadow: 0 2px 6px #000; }
  #vx-phone { position: fixed; right: 18px; top: 150px; z-index: 5; pointer-events: none; width: min(300px, 70vw);
    display: flex; flex-direction: column; gap: 8px; }
  .vx-note { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 16px;
    background: rgba(22,14,36,.72); border: 1px solid rgba(255,241,220,.14);
    -webkit-backdrop-filter: blur(10px) saturate(1.3); backdrop-filter: blur(10px) saturate(1.3);
    box-shadow: 0 10px 28px rgba(0,0,0,.45); color: #fff1dc; font-family: 'Poppins', sans-serif;
    transform: translateX(120%); opacity: 0; transition: transform .45s cubic-bezier(.2,.9,.25,1), opacity .45s; }
  .vx-note.in { transform: translateX(0); opacity: 1; }
  .vx-note .ic { flex: 0 0 34px; height: 34px; border-radius: 9px; display: grid; place-items: center;
    font-family: 'Bebas Neue', sans-serif; font-size: 18px; color: #fff; }
  .vx-note .bd { min-width: 0; }
  .vx-note .ap { font-size: 10px; font-weight: 600; letter-spacing: 1.4px; color: rgba(255,241,220,.62); text-transform: uppercase; }
  .vx-note .ap b { float: right; font-weight: 500; margin-left: 10px; }
  .vx-note .tx { font-size: 12.5px; line-height: 1.35; margin-top: 2px; }
  .vx-note .tx strong { color: #ffa948; font-weight: 600; }
  @media (max-width: 760px) {
    #vx-cash { font-size: 26px; } #vx-bonus .t { font-size: 34px; } #vx-radio { top: 64px; } #vx-radio .st { font-size: 22px; }
    #vx-veh { bottom: 200px; right: 14px; } #vx-veh .n { font-size: 28px; } #vx-phone { top: 118px; width: 230px; }
  }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const el = (tag, id, html, parent = document.body) => { const e = document.createElement(tag); if (id) e.id = id; if (html) e.innerHTML = html; parent.appendChild(e); return e; };
  el('div', 'vx-grade');
  const speedFx = el('div', 'vx-speed');
  const topRight = document.getElementById('top-right') || document.body;
  const cashEl = el('div', 'vx-cash', '$0', topRight);
  const cashDelta = el('div', 'vx-cash-delta', '', topRight);
  topRight.insertBefore(cashDelta, topRight.firstChild); topRight.insertBefore(cashEl, topRight.firstChild);
  const bonusEl = el('div', 'vx-bonus', '<div class="t"></div><div class="s"></div>');
  const radioEl = el('div', 'vx-radio', '<div class="st"></div><div class="tr"></div><div class="dots"></div>');
  const vehEl = el('div', 'vx-veh', '<div class="n"></div><div class="c"></div>');
  const phoneEl = el('div', 'vx-phone');

  /* ---------- Cash & payouts ---------- */
  let cash = 0, shown = 0, deltaT = 0, deltaAmt = 0, bonusT = 0;
  const fmt = n => '$' + Math.round(n).toLocaleString('en-US');
  function pay(amt, title, sub) {
    cash += amt; deltaAmt += amt; deltaT = 2.2;
    cashDelta.textContent = (deltaAmt < 0 ? '-' : '+') + fmt(Math.abs(deltaAmt)); cashDelta.classList.add('show');
    cashEl.classList.add('bump'); setTimeout(() => cashEl.classList.remove('bump'), 180);
    if (title) { bonusEl.querySelector('.t').textContent = title; bonusEl.querySelector('.s').textContent = sub || ''; bonusEl.classList.add('show'); bonusT = 1.6; }
    try { if (typeof tone === 'function') { tone(880, 0.08, 0.08, 'square'); setTimeout(() => tone(1320, 0.1, 0.07, 'square'), 70); } } catch (e) {}
  }
  // score from takedowns also pays out, GTA style
  let lastScore = S.score || 0;

  /* ---------- Phone notifications ---------- */
  const APPS = {
    yn: { name: 'YEN NEETHI 2K2VI', bg: 'linear-gradient(135deg,#cc46a0,#ff885f)', ic: 'YN' },
    life: { name: 'Lumen', bg: 'linear-gradient(135deg,#4c5fca,#813dbb)', ic: 'Li' },
    news: { name: 'WAVE 9 News', bg: 'linear-gradient(135deg,#c8070d,#ffa948)', ic: 'WN' },
    txt: { name: 'Messages', bg: 'linear-gradient(135deg,#1fbf6a,#149c98)', ic: '✉' }
  };
  function notify(app, html) {
    const a = APPS[app] || APPS.txt;
    const d = new Date(); const tm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const n = el('div', null, `<div class="ic" style="background:${a.bg}">${a.ic}</div><div class="bd"><div class="ap">${a.name}<b>${tm}</b></div><div class="tx">${html}</div></div>`, phoneEl);
    n.className = 'vx-note';
    try { if (typeof tone === 'function') { tone(1046, 0.07, 0.05, 'sine'); setTimeout(() => tone(1568, 0.09, 0.05, 'sine'), 90); } } catch (e) {}
    requestAnimationFrame(() => requestAnimationFrame(() => n.classList.add('in')));
    setTimeout(() => { n.classList.remove('in'); setTimeout(() => n.remove(), 500); }, 6500);
    while (phoneEl.children.length > 3) phoneEl.firstChild.remove();
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FLAVOR = [
    ['life', '<strong>@vice_lawstudents</strong> posted: "moot court at sunset hits different 🌴"'],
    ['news', 'Red Ferrari spotted tearing down <strong>Ocean Drive</strong>. Police "not amused".'],
    ['txt', '<strong>Lucy:</strong> where are you?? the event starts soon'],
    ['life', '<strong>@neethi.official</strong> is live from the main stage. Tap to watch.'],
    ['news', 'Traffic advisory: heavy Ferrari congestion near <strong>Neon Plaza</strong>.'],
    ['txt', '<strong>Jason:</strong> bring the car round the front. no scratches this time.'],
    ['life', '<strong>@vicecity_eats</strong>: free mango lassi at the YEN NEETHI food court 🥭']
  ];
  let feedI = 0;
  function nextFeed() {
    const evs = (window.YN && YN.events) || [];
    if (evs.length && feedI % 2 === 0) {
      const ev = evs[(Math.random() * evs.length) | 0];
      notify('yn', `<strong>${esc(ev.n)}</strong>${ev.t ? ' · ' + esc(ev.t) : ''}. Tonight at YEN NEETHI 2K2VI.`);
    } else { const f = FLAVOR[feedI % FLAVOR.length]; notify(f[0], f[1]); }
    feedI++;
  }

  /* ---------- Procedural radio ---------- */
  const STATIONS = [
    { name: 'FLASH FM 26', bpm: 112, root: 45, prog: [[0, 0], [8, 1], [3, 1], [10, 1]], drums: 'pop', lead: 'square', tracks: ['NEON COURTROOM', 'ROSSO CORSA DREAMS', 'OBJECTION! (VICE MIX)'] },
    { name: 'VICE BEACH FM', bpm: 118, root: 40, prog: [[0, 0], [5, 0], [3, 1], [7, 1]], drums: 'eighties', lead: 'sawtooth', tracks: ['OCEAN DRIVE 1986', 'PINK SUNSET', 'NEON COAST NIGHTS'] },
    { name: 'WAVE 103', bpm: 100, root: 38, prog: [[0, 0], [10, 1], [8, 1], [7, 0]], drums: 'dark', lead: 'triangle', tracks: ['CHROME HEART', 'MIDNIGHT VERDICT', 'STATIC PALMS'] },
    { name: 'PARADISE BEACH RADIO', bpm: 122, root: 41, prog: [[0, 1], [5, 1], [9, 0], [7, 1]], drums: 'house', lead: 'triangle', tracks: ['SALT & SUN', 'KEY BISCAYNE', 'DEEP TIDE'] },
    { name: 'TRAP CITY 808', bpm: 140, root: 36, prog: [[0, 0], [0, 0], [8, 1], [7, 0]], drums: 'trap', lead: 'square', tracks: ['BUSTED (NOT GUILTY)', 'WANTED ★★★★★', 'PORT GELLHORN'] },
    { name: 'RADIO OFF', off: true }
  ];
  let stIdx = (Math.random() * (STATIONS.length - 1)) | 0, radioBus = null, radioLP = null, delay = null, nextT = 0, step = 0, sched = null, radioWanted = false, radioBannerT = 0;
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  function bus() {
    if (radioBus) return radioBus;
    const a = ac();
    radioBus = a.createGain(); radioBus.gain.value = 0;
    radioLP = a.createBiquadFilter(); radioLP.type = 'lowpass'; radioLP.frequency.value = 14000;
    const comp = a.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    delay = a.createDelay(1); const fb = a.createGain(); fb.gain.value = 0.32; const dw = a.createGain(); dw.gain.value = 0.25;
    delay.connect(fb); fb.connect(delay); delay.connect(dw); dw.connect(radioLP);
    radioBus.connect(radioLP); radioLP.connect(comp); comp.connect(a.destination);
    return radioBus;
  }
  function env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function osc(type, f, t, dur, peak, a = 0.005, to = bus(), fq = 0) {
    const A = AC, o = A.createOscillator(), g = A.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
    let n = o; if (fq) { const lp = A.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(fq, t); lp.frequency.exponentialRampToValueAtTime(Math.max(120, fq * 0.25), t + dur); o.connect(lp); n = lp; }
    n.connect(g); g.connect(to); env(g, t, a, peak, dur); o.start(t); o.stop(t + a + dur + 0.05); return o;
  }
  function nz(t, dur, peak, hp) {
    const A = AC, s = A.createBufferSource(), f = A.createBiquadFilter(), g = A.createGain();
    s.buffer = NB; f.type = 'highpass'; f.frequency.value = hp; s.connect(f); f.connect(g); g.connect(bus());
    env(g, t, 0.002, peak, dur); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  function kick(t, deep) { const o = osc('sine', deep ? 120 : 150, t, deep ? 0.6 : 0.32, 0.9, 0.002); o.frequency.exponentialRampToValueAtTime(deep ? 32 : 44, t + (deep ? 0.5 : 0.14)); }
  function playStep(stn, t, s) {
    const bar = Math.floor(s / 16) % stn.prog.length, b = s % 16, ch = stn.prog[bar];
    const r = stn.root + ch[0], third = ch[1] ? 3 : 4, chord = [r, r + third, r + 7];
    const sp = 60 / stn.bpm / 4, D = stn.drums;
    // drums
    if (D === 'house' || D === 'eighties') { if (b % 4 === 0) kick(t); if (b % 4 === 2) nz(t, D === 'house' ? 0.16 : 0.05, D === 'house' ? 0.09 : 0.06, 7000); }
    else if (D === 'trap') { if (b === 0 || b === 10 || (b === 7 && bar % 2)) kick(t, true); if (b % 2 === 0 || (b > 12)) nz(t, 0.03, 0.07, 8000); }
    else { if (b === 0 || b === 8 || (D === 'pop' && b === 10)) kick(t); if (b % 2 === 0) nz(t, 0.04, 0.06, 7500); }
    if (D === 'trap' ? b === 8 : (b === 4 || b === 12)) { nz(t, 0.18, 0.22, 1400); osc('triangle', 190, t, 0.08, 0.12); }
    // bass
    if (D === 'trap') { if (b === 0 || b === 10) { const o = osc('sine', mtof(r - 12), t, sp * 7, 0.42, 0.005); if (b === 10) o.frequency.exponentialRampToValueAtTime(mtof(r - 14), t + sp * 3); } }
    else if (D === 'house') { if (b % 4 === 2) osc('sawtooth', mtof(r - 12), t, sp * 1.6, 0.22, 0.005, bus(), 900); }
    else if (b % 2 === 0) osc('sawtooth', mtof(r - 12 + (b % 4 === 2 && D === 'eighties' ? 12 : 0)), t, sp * 1.7, 0.2, 0.004, bus(), 700);
    // pad on bar start
    if (b === 0) chord.forEach(m => [-6, 6].forEach(dt => { const o = osc('sawtooth', mtof(m + 12), t, sp * 15, 0.028, 0.25, bus(), 1600); o.detune.value = dt; }));
    if (D === 'house' && (b === 3 || b === 11)) chord.forEach(m => osc('square', mtof(m + 12), t, 0.12, 0.03, 0.003, bus(), 2400));
    // lead arp into the delay
    const arpOn = D === 'trap' ? (b % 3 === 0) : D === 'dark' ? (b % 2 === 0) : true;
    if (arpOn && delay) { const m = chord[(b + (b >> 2)) % 3] + 24 + (b >= 12 ? 12 : 0); const A = AC, o = A.createOscillator(), g = A.createGain(); o.type = stn.lead; o.frequency.value = mtof(m); o.connect(g); g.connect(bus()); g.connect(delay); env(g, t, 0.004, stn.lead === 'triangle' ? 0.06 : 0.025, sp * 0.9); o.start(t); o.stop(t + sp + 0.05); }
  }
  function schedule() {
    const stn = STATIONS[stIdx];
    if (!AC || stn.off) return;
    while (nextT < AC.currentTime + 0.14) { playStep(stn, nextT, step); step++; nextT += 60 / stn.bpm / 4; }
  }
  function setRadio(onAir) {
    radioWanted = onAir;
    try {
      const a = ac(); bus();
      const stn = STATIONS[stIdx];
      radioBus.gain.cancelScheduledValues(a.currentTime);
      radioBus.gain.setTargetAtTime(onAir && !stn.off ? 0.28 * (window.__viceRadioVol != null ? window.__viceRadioVol : 0.7) : 0, a.currentTime, 0.25);
      if (delay && !stn.off) delay.delayTime.value = (60 / stn.bpm) * 0.75;
      if (onAir && !sched) { nextT = a.currentTime + 0.05; sched = setInterval(schedule, 30); }
      if (!onAir && sched) { setTimeout(() => { if (!radioWanted && sched) { clearInterval(sched); sched = null; } }, 900); }
    } catch (e) {}
  }
  function showStation() {
    const stn = STATIONS[stIdx];
    radioEl.querySelector('.st').textContent = stn.name;
    radioEl.querySelector('.tr').textContent = stn.off ? '' : 'NOW PLAYING · ' + stn.tracks[(Math.random() * stn.tracks.length) | 0];
    radioEl.querySelector('.dots').innerHTML = STATIONS.map((_, i) => `<i class="${i === stIdx ? 'on' : ''}"></i>`).join('');
    radioEl.classList.add('show'); radioBannerT = 3.2;
  }
  function tuneRadio(d) {
    stIdx = (stIdx + d + STATIONS.length) % STATIONS.length; step = 0;
    try { nz(AC.currentTime, 0.18, 0.05, 2500); } catch (e) {}
    setRadio(true); showStation();
  }
  window.addEventListener('keydown', e => {
    if (!S.inCar || e.repeat) return;
    if (e.code === 'KeyQ' || e.code === 'Period') tuneRadio(1);
    else if (e.code === 'Comma') tuneRadio(-1);
  });
  window.addEventListener('wheel', e => { if (S.inCar && S.carState === 'driving') tuneRadio(e.deltaY > 0 ? 1 : -1); }, { passive: true });

  /* ---------- Vehicle name card ---------- */
  let vehT = 0;
  function showVehicle(car) {
    const sp = car.spec || {};
    vehEl.querySelector('.n').textContent = (sp.name || 'FERRARI 599').replace('FERRARI', 'Ferrari');
    const c = vehEl.querySelector('.c');
    c.textContent = (sp.paint || '') + (car === heroCar ? '  ·  YOUR CAR' : car.isTraffic ? '  ·  STOLEN' : '');
    c.style.color = car === heroCar ? '#ff4b4b' : '#ffa948';
    vehEl.classList.add('show'); vehT = 3.4;
  }

  /* ---------- Debug / QA hooks ---------- */
  window.__viceGame = {
    enterHero() {
      if (!heroCar) return 'no hero';
      const p = heroCar.g.position; S.pos.set(p.x + 1.8, 0, p.z); if (typeof pl !== 'undefined') pl.position.copy(S.pos);
      S.nearCar = heroCar; S.carState = 'foot'; tryToggleVehicle(); return 'ok';
    },
    pay, notify: nextFeed, tuneRadio,
    getCash: () => cash,
    setCash: v => { cash = shown = Math.max(0, Math.round(v || 0)); cashEl.textContent = fmt(cash); deltaAmt = 0; deltaT = 0; cashDelta.classList.remove('show'); },
    paints: () => allCars.map(c => (c === heroCar ? 'HERO ' : '') + (c.spec && c.spec.paint))
  };

  /* ---------- Per-frame tick (called from the game's frame loop) ---------- */
  let wasIn = null, feedT = 14, nearCd = new Map(), driftT = 0, driftAmt = 0, topKmh = 0, nextTop = 120, prevSc = lastScore;
  window.__viceTick = (dt) => {
    // cash counter roll
    if (shown !== cash) { shown += (cash - shown) * Math.min(1, dt * 7); if (Math.abs(cash - shown) < 1) shown = cash; cashEl.textContent = fmt(shown); }
    if (deltaT > 0) { deltaT -= dt; if (deltaT <= 0) { cashDelta.classList.remove('show'); deltaAmt = 0; } }
    if (bonusT > 0) { bonusT -= dt; if (bonusT <= 0) bonusEl.classList.remove('show'); }
    if (radioBannerT > 0) { radioBannerT -= dt; if (radioBannerT <= 0) radioEl.classList.remove('show'); }
    if (vehT > 0) { vehT -= dt; if (vehT <= 0) vehEl.classList.remove('show'); }
    const sc = S.score || 0; if (sc > prevSc) { pay((sc - prevSc) * 10); } prevSc = sc;

    // phone feed once deployed
    if (typeof on !== 'undefined' && on) { feedT -= dt; if (feedT <= 0) { nextFeed(); feedT = 38 + Math.random() * 22; } }

    // car enter / exit
    const car = S.inCar && S.carState !== 'foot' ? S.inCar : null;
    if (car !== wasIn) {
      if (car) { showVehicle(car); setRadio(true); setTimeout(() => { if (S.inCar) showStation(); }, 900); }
      else { setRadio(false); radioEl.classList.remove('show'); }
      wasIn = car;
    }
    if (!car) { speedFx.style.opacity = '0'; return; }

    const g = car.g, spd = Math.hypot(car.vx || 0, car.vz || 0), kmh = spd * 3.6;
    speedFx.style.opacity = String(clampN((kmh - 85) / 90, 0, 0.85).toFixed(2));
    if (radioLP) radioLP.frequency.value = 14000;

    // near miss vs moving traffic
    if (kmh > 60) {
      for (const t of traffic) {
        if (t === car || t.hijacked) continue;
        const dx = t.g.position.x - g.position.x, dz = t.g.position.z - g.position.z, d2 = dx * dx + dz * dz;
        if (d2 < 3.4 * 3.4 && d2 > 2.1 * 2.1) {
          const last = nearCd.get(t) || 0;
          if (performance.now() - last > 3500) { nearCd.set(t, performance.now()); pay(Math.round(kmh * 2.5), 'NEAR MISS', Math.round(kmh) + ' KM/H'); }
        }
      }
    }
    // drift: slip angle between velocity and heading
    if (spd > 8) {
      const fx = Math.sin(g.rotation.y), fz = Math.cos(g.rotation.y);
      const slip = Math.acos(clampN(Math.abs(car.vx * fx + car.vz * fz) / spd, -1, 1));
      if (slip > 0.32) { driftT += dt; driftAmt += dt * kmh * 1.6; }
      else if (driftT > 0) { if (driftT > 1.0) pay(Math.round(driftAmt), 'DRIFT', driftT.toFixed(1) + ' SEC'); driftT = 0; driftAmt = 0; }
    } else if (driftT > 0) { if (driftT > 1.0) pay(Math.round(driftAmt), 'DRIFT', driftT.toFixed(1) + ' SEC'); driftT = 0; driftAmt = 0; }
    // top speed milestones
    if (kmh > topKmh) topKmh = kmh;
    if (kmh >= nextTop) { pay(500, 'TOP SPEED', Math.round(kmh) + ' KM/H'); nextTop += 15; }
  };
})();
