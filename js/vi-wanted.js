/* VI WANTED — Mass-Kill Escalation & WAVE 9 News Breaking Alert (Phase 5 §2.1)
 *
 * Rules:
 *  - 0 civilian kills = NO mass escalation (gunfire noise alone stays <= 1 star).
 *  - 1–2 civilian kills inside 20 s = normal wanted progression (1–2 stars).
 *  - 3+ civilian kills within 20 s = MASS KILL → jumps straight to 5 stars, lethal police,
 *    roadblock + 3 cruisers + realistic helicopter with door gunner, 60 s unseen heat decay,
 *    and WAVE 9 News "MASS CASUALTY" breaking chyron.
 *  - 6+ civilian kills within 20 s = jumps straight to 6 stars (full city lockdown).
 *
 * Exposes window.__viOnCivKill(npc, cause) and window.__viWanted.
 */
(() => {
  'use strict';
  if (typeof S === 'undefined' || /[?&]vi-off=[^&]*wanted/.test(location.search)) return;

  const WINDOW_SEC = 20;
  const MASS_5 = 3;
  const MASS_6 = 6;
  const DECAY_MASS = 60;

  let simTime = 0;
  const killTimes = [];
  let massTier = 0; // 0 = none, 5 = 5-star mass kill, 6 = 6-star mass kill
  let chyronT = 0;

  /* ---------- Sleek Semi-Transparent WAVE 9 News "MASS CASUALTY" Broadcast Lower-Third ---------- */
  const style = document.createElement('style');
  style.textContent = `
  #vi-wave9{position:fixed;left:50%;bottom:96px;transform:translateX(-50%) translateY(16px);z-index:45;
    width:min(470px,76vw);pointer-events:none;opacity:0;transition:opacity .26s ease,transform .3s cubic-bezier(.2,.9,.2,1);
    font-family:Inter,system-ui,sans-serif;border-radius:6px;overflow:hidden;
    box-shadow:0 8px 26px rgba(0,0,0,.48),0 0 0 1px rgba(255,70,84,.28);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
  #vi-wave9.show{opacity:1;transform:translateX(-50%) translateY(0)}
  #vi-wave9 .w9-top{display:flex;align-items:center;gap:8px;padding:3.5px 10px;
    background:linear-gradient(90deg,rgba(196,20,36,.84) 0%,rgba(140,14,26,.68) 58%,rgba(14,16,24,.56) 100%);color:#fff}
  #vi-wave9 .w9-live{display:inline-flex;align-items:center;gap:5px;padding:1.5px 6px;border-radius:2px;
    background:rgba(255,255,255,.92);color:#b00e1c;font:800 9.5px/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:1.4px}
  #vi-wave9 .w9-dot{width:5.5px;height:5.5px;border-radius:50%;background:#e6192e;animation:w9Pulse .8s infinite}
  #vi-wave9 .w9-brand{font:800 12.5px/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:1.8px;color:#ffd966}
  #vi-wave9 .w9-tag{margin-left:auto;font:700 10px/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:1.4px;color:rgba(255,255,255,.86)}
  #vi-wave9 .w9-body{display:flex;align-items:center;gap:11px;padding:6px 11px;
    background:rgba(10,12,20,.64);border-top:1px solid rgba(255,60,76,.55)}
  #vi-wave9 .w9-head{font:900 clamp(16px,2vw,21px)/1 "Barlow Condensed",Oswald,sans-serif;letter-spacing:1.8px;
    color:#fff;text-shadow:0 1px 8px rgba(255,40,60,.4);white-space:nowrap}
  #vi-wave9 .w9-sub{font:500 11px/1.3 Inter,sans-serif;color:rgba(236,240,248,.84)}
  #vi-wave9 .w9-sub b{color:#ff7884;font-weight:700}
  @keyframes w9Pulse{0%,100%{opacity:1}50%{opacity:.2}}
  @media (max-width: 960px), (max-height: 540px) {
    #vi-wave9{bottom:auto;top:40px;width:min(300px,50vw);border-radius:5px;
      transform:translateX(-50%) translateY(-10px)}
    #vi-wave9.show{transform:translateX(-50%) translateY(0)}
    #vi-wave9 .w9-top{padding:2.5px 7px;gap:5px}
    #vi-wave9 .w9-live{font-size:8px;padding:1px 4px;gap:3px}
    #vi-wave9 .w9-dot{width:4px;height:4px}
    #vi-wave9 .w9-brand{font-size:10px;letter-spacing:1.2px}
    #vi-wave9 .w9-tag{font-size:8.5px;letter-spacing:.9px}
    #vi-wave9 .w9-body{padding:4px 8px;gap:7px;background:rgba(10,12,20,.56)}
    #vi-wave9 .w9-head{font-size:13.5px;letter-spacing:1.2px}
    #vi-wave9 .w9-sub{font-size:9px;line-height:1.25}
  }`;
  document.head.appendChild(style);

  const el = document.createElement('div');
  el.id = 'vi-wave9';
  el.innerHTML = `
    <div class="w9-top">
      <span class="w9-live"><span class="w9-dot"></span>BREAKING</span>
      <span class="w9-brand">WAVE 9 NEWS</span>
      <span class="w9-tag" id="w9-tag">NCPD TACTICAL ALERT</span>
    </div>
    <div class="w9-body">
      <div class="w9-head" id="w9-head">MASS CASUALTY</div>
      <div class="w9-sub" id="w9-sub"><b>LETHAL FORCE AUTHORIZED</b> — Air One &amp; NCPD tactical units converging on suspect.</div>
    </div>`;
  document.body.appendChild(el);
  const w9Tag = el.querySelector('#w9-tag');
  const w9Head = el.querySelector('#w9-head');
  const w9Sub = el.querySelector('#w9-sub');

  function showChyron(tier, count) {
    const px = S.inCar ? S.inCar.g.position.x : S.pos.x;
    const pz = S.inCar ? S.inCar.g.position.z : S.pos.z;
    const dist = typeof getDistrictName === 'function'
      ? (getDistrictName(px, pz).split('//')[1] || getDistrictName(px, pz)).trim()
      : 'NEON COAST';
    w9Tag.textContent = tier >= 6 ? '6★ CITYWIDE LOCKDOWN' : '5★ TACTICAL EMERGENCY';
    w9Head.textContent = 'MASS CASUALTY';
    w9Sub.innerHTML = tier >= 6
      ? `<b>${count} CIVILIANS DOWN IN ${dist}</b> — NCPD shoot-to-kill order active. Air One door gunner engaging.`
      : `<b>${count} CIVILIANS DOWN IN ${dist}</b> — Lethal force authorized. Roadblocks &amp; Air One deployed.`;
    el.classList.add('show');
    chyronT = 9.5;
  }

  function prune() {
    const cutoff = simTime - WINDOW_SEC;
    while (killTimes.length && killTimes[0] < cutoff) killTimes.shift();
  }

  function onCivKill(npc, cause) {
    if (npc && npc.cop) return; // officers handled by vi-police.js
    if (npc && npc._viWantedCounted) return;
    if (npc) npc._viWantedCounted = true;

    prune();
    killTimes.push(simTime);
    const recent = killTimes.length;
    const P = window.__viPolice;

    if (recent >= MASS_6) {
      const upgraded = massTier < 6;
      massTier = 6;
      if (P) {
        P.setAggr && P.setAggr('lethal');
        P.setDecay && P.setDecay(DECAY_MASS);
        P.raise(6, 'ALL UNITS! Six or more civilians down — shoot to kill! Air One weapons free!');
        if (upgraded) {
          if (P.queueSpawn) {
            P.queueSpawn('roadblock', true);
            for (let i = 0; i < 3; i++) P.queueSpawn('car');
          } else {
            P.spawnRoadblock && P.spawnRoadblock(true);
            for (let i = 0; i < 3; i++) P.spawnCar && P.spawnCar();
          }
        }
      } else {
        S.heat = 6;
        if (typeof updateStars === 'function') updateStars();
      }
      showChyron(6, recent);
      if (typeof tone === 'function') { tone(185, 0.25, 0.16, 'sawtooth', 140); setTimeout(() => tone(140, 0.45, 0.18, 'sawtooth', 98), 220); }
    } else if (recent >= MASS_5) {
      const firstMass = massTier < 5;
      massTier = Math.max(massTier, 5);
      if (P) {
        P.setAggr && P.setAggr('lethal');
        P.setDecay && P.setDecay(DECAY_MASS);
        P.raise(5, 'MASS CASUALTY EVENT! All units lethal force authorized — deploy Air One and roadblocks!');
        if (firstMass) {
          if (P.queueSpawn) {
            P.queueSpawn('roadblock', true);
            for (let i = 0; i < 3; i++) P.queueSpawn('car');
          } else {
            P.spawnRoadblock && P.spawnRoadblock(true);
            for (let i = 0; i < 3; i++) P.spawnCar && P.spawnCar();
          }
        }
      } else {
        S.heat = Math.max(S.heat || 0, 5);
        if (typeof updateStars === 'function') updateStars();
      }
      showChyron(5, recent);
      if (typeof tone === 'function') { tone(220, 0.22, 0.15, 'sawtooth', 165); setTimeout(() => tone(165, 0.4, 0.16, 'sawtooth', 110), 200); }
    } else {
      // 1 or 2 civilian kills: standard 1★ / 2★ response (not mass kill yet)
      const target = Math.min(2, recent);
      if (P) P.raise(target, recent === 1 ? 'Civilian down! Units respond to shots fired.' : 'Multiple civilians hit — armed suspect!');
      else {
        S.heat = Math.max(S.heat || 0, target);
        if (typeof updateStars === 'function') updateStars();
      }
    }
  }

  function reset() {
    killTimes.length = 0;
    massTier = 0;
    chyronT = 0;
    el.classList.remove('show');
  }

  const prev = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    simTime += dt;
    prune();
    if (chyronT > 0) {
      chyronT -= dt;
      if (chyronT <= 0) el.classList.remove('show');
    }
    if ((S.heat || 0) === 0 && massTier > 0) {
      massTier = 0;
      killTimes.length = 0;
    }
  };

  window.__viOnCivKill = onCivKill;
  window.__viWanted = {
    onCivKill,
    getWindowKills: () => { prune(); return killTimes.length; },
    getMassTier: () => massTier,
    isMassKill: () => massTier >= 5,
    reset,
    showChyron
  };
})();
