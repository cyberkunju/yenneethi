# YEN NEETHI 2K2VI — Roadmap v2 (authoritative)

**Written:** 2026-12-07 · **Supersedes:** the previous `VI-ROADMAP.md` (last updated after Phase 2,
which understated progress by ~5 phases and omitted every current defect).
**Baseline commit:** `a1e788b` (Phase 14) · **Live:** `https://yen.cyberkunju.com/game.html`
**Companion:** `D:\dshcreative\docs\YEN-NEETHI-DEEP-STUDY.md` (full audit + transcript analysis).

---

## 0. Status at a glance

| Area | State | Notes |
| --- | --- | --- |
| Performance | ✅ Done | 132 FPS iGPU, 153 GL calls, 128 MB VRAM, 0 errors |
| Vehicle physics | ✅ Done | 120 Hz, Pacejka, damage, nitro, V12 synth |
| Weapons / combat | ✅ Done | 8 weapons, radial wheel, grenades, homing RPG |
| Police / wanted | ✅ Done | 0–6★, SWAT, AW101 + door gunner, WASTED/BUSTED |
| Pedestrians | ✅ Done | 188 Rocketbox NPCs, ragdoll, budgeted animation |
| Mobile | ✅ Done | Touch HUD, portrait gate, PWA fullscreen |
| Saves | ✅ Done | localStorage, 1 auto + 3 manual slots |
| **Lighting / shadows** | ❌ **Broken** | Cast shadows never render; sun was mis-angled (partly fixed) |
| **World art** | ❌ Not started | Box buildings, flat emissive storefronts |
| **Characters** | ⚠️ Placeholder | Ready-Player-Me / Mixamo, cartoon proportions |
| **Missions** | ❌ Not started | Only event gates + objective HUD |
| **Audio** | ⚠️ Thin | Engine + sirens only; no foley, ambience or score |
| **Traffic AI** | ⚠️ Basic | No lane graph, signals or intersections |
| **Legal / IP** | ❌ Exposed | Ferrari, Liberty, Vice City, Leonida, Pricedown, VI mark |

**The one-sentence version:** the engine and the gameplay are done; what remains is
**the look, the world's density, the content, and the legal cleanup.**

---

## 1. How to read this

- **Tier 0** = blockers. Nothing else should start until these are closed.
- **Tier 1** = the visual foundation. This is the entire "AAA / photoreal" gap.
- **Tier 2** = the living world. Makes the city feel inhabited.
- **Tier 3** = content. Gives the player something to *do*.
- **Tier 4** = ship.
- Effort is in **agent sessions** (S ≈ 1, M ≈ 2–3, L ≈ 4–6, XL ≈ 7+).
- Every item has a **gate** — a measurable condition that a tool can check.

---

## 2. Baseline — what is already done

Do not rebuild these. They work and they are measured.

- **P0 UI/UX**: HUD, menus, minimap + GPS, full map, settings, self-hosted fonts.
- **P1 Map**: 1.2 km × 0.95 km, 7 districts, road network, `window.VI_MAPX`.
- **P2 Vehicle physics**: 120 Hz fixed integrator, Pacejka tyre curve, friction circle,
  6-speed auto, ABS, traction control, handbrake, nitro, deformation damage, particles.
- **P3 Police**: heat sources, LOS, evasion, 0–7 cruisers by star, SWAT with real MK-18
  GLBs + two-bone IK, AW101 helicopter with door gunner, roadblocks, WASTED/BUSTED.
- **P7 Pedestrians**: 188 Rocketbox NPCs, 12 avatars, mocap locomotion, ragdoll collapse,
  animation budget by distance.
- **P9 Combat**: 8 weapons (pistol, SMG, shotgun, rifle, sniper, minigun, grenade, homing
  RPG), radial wheel at 0.25× time, per-weapon IK grips.
- **P12 Performance**: visibility-pruned matrix pass (48.7×), permanent light pool,
  vertex-colour super-batcher (5,500 → 86 chunks), 3-tier Draco car LODs, Dual-Kawase bloom.
- **P13 Mobile**: contextual touch HUD, portrait rotation gate, PWA fullscreen.
- **Saves**: `localStorage['yn2k2vi_saves_v1']`.

---

## 3. TIER 0 — Blockers

### T0-1 · Fix cast shadows (defect D-01) — **S**
**Why:** no surface in the game is ever darkened by the sun. Objects float, the city has no
depth, and every "AAA" claim is impossible while this is true. This is the single highest-value
defect in the project.

**Already ruled out** (do not re-test): shadow-map rendering (the map contains real geometry —
read it back and it shows building silhouettes), `sun.shadow.matrix` (projects the player to
UV 0.500/0.501, depth 0.398), shader uniforms (66/104 programs declare `directionalShadowMap`
+ `directionalShadowMatrix`), `shadowMap.autoUpdate` on/off, `scene.autoUpdate` on/off,
shadow cadence 1 vs 2, composer vs direct render, sun elevation.

**Where:** `js/vi-world.js` (composer + `ren.render` patch), `js/vi-perf.js` (`beforeRender`).

**Suspects to test next, in order:**
1. Render the scene with a **stock `EffectComposer`** (no custom bloom/OutputShader) and see
   if shadows appear — isolates the custom pass chain.
2. Render with the composer **disabled entirely** (`postMode='direct'` already tested — but
   test with `ren.shadowMap.autoUpdate = true` *and* `scene.autoUpdate = true` *and* the
   pruning pass removed, all at once).
3. Add a **fresh `MeshStandardMaterial` ground + box** at runtime and check whether *that*
   pair shadows — isolates material state from renderer state.
4. If all fail: replace the shadow path with a **custom depth-map pass** written by hand
   (render depth from the sun into a `WebGLRenderTarget`, sample it in `onBeforeCompile`).

**Gate:** a screenshot where a car and a character cast a visible, correctly-oriented shadow
onto the pavement, and toggling `sun.castShadow` produces a measurably different frame
(mean luminance delta > 2 %).

---

### T0-2 · Legal / IP sweep — **M**
**Why:** the site is public. Four live trademark exposures.

| Item | Where | Action |
| --- | --- | --- |
| `FERRARI 599` hero name | `game.html:1959`, `game.html:2205`, `vice-gta.js:233`, police dispatch, news feed, driver dialogue | Rename to a fictional marque (e.g. `VELOCE 599`); strip the prancing-horse badge from the GLB in Blender |
| `LIBERTY PAWN` | `vi-city.js:183` | → `NEON PAWN` |
| `VICE PHARMACY`, `VICE BEACH`, `VICE CITY CLASH` | `vi-city.js:183`, `vi-city.js:225`, `events-data.js:26` | → `COAST PHARMACY`, `COAST BEACH`, `NEON CLASH` |
| **`Leonida`** (GTA VI's own state name) | `vi-city.js:11`, `vi-city.js:315`, `vi-world.js:6`, `vi-world.js:63`, `vice-strip.js:180`, `vice-strip.js:2319` | → `Neon Coast` |
| `Pricedown Bl.otf` (commercial, no licence) | `assets/font/`, `css/vi-hud.css:153` | Swap for an open display face (e.g. Anton, Bebas Neue — already bundled) or buy the licence |
| GTA-VI-style "VI" mark | title screen top-left | Replace with a YEN NEETHI mark |

**Gate:** `grep -ri 'ferrari\|liberty\|vice city\|leonida\|pricedown'` over `game.html`,
`js/`, `css/` returns zero player-visible hits; a licence file exists for every bundled font.

---

### T0-3 · Verification rigour — **M**
**Why:** the previous session shipped 13 phases without being able to see a frame. That must
not happen again.

**What:**
1. Implement `window.__INSPECT__` per `AGENTS.md` §3 — `ready`, `viewpoints[]`,
   `teleport(name)`, `setState({timeOfDay, rain, exposure})`, `getStats()`,
   `screenshotReady()`. Named viewpoints: `hero`, `street_level`, `closeup_car`,
   `overview`, `neon_wall`, `beach`, `stage`, `port`.
2. Fix draw-call telemetry — instrument inside the `RenderPass` instead of reading
   `ren.info.render.calls` after the composer (it always reads `1`).
3. Fix the canvas mega-atlas or delete it — `batchStats.atlased` has been `0` in every run.
4. Re-run every phase suite (`yn-phase2/5/6/7/10/11`) and re-grade with actual eyes.

**Gate:** `__INSPECT__.getStats()` returns real draw calls and triangles; every suite passes;
a scorecard exists per viewpoint with screenshots attached.

---

## 4. TIER 1 — Visual foundation (the AAA gap)

### T1-1 · Lighting and rendering (old P6) — **L**
**Why:** the frame is lit by one directional light + hemisphere + IBL. There is no time of
day, no weather, no ambient occlusion, no reflections on wet ground.

**What:**
1. **Time of day** — sun/moon path, sky model (Hosek-Wilkie or Preetham), HDRI blend across
   dawn / day / dusk / night. Drive `SUN`, fog colour, exposure and the grade from one clock.
2. **Weather** — rain with a wet-road shader (darkened albedo, lowered roughness, puddle
   masks, ripple normals), storm lightning, cloud cover, fog banks.
3. **Shadows** — cascaded shadow maps (3 cascades) once T0-1 is fixed; contact shadows for
   cars and characters.
4. **Post** — SSAO/GTAO, screen-space reflections on wet streets, motion blur at speed,
   DOF in cutscenes, lens flare, film grain, chromatic aberration. Guard every pass against NaN.
5. **Lights** — clustered/forward+ or baked light probes so hundreds of street lights and
   neon signs cost little. **Never add/remove a light at runtime** (8-second freeze).

**Where:** `js/vi-world.js` (composer, sky, grade), `js/vi-perf.js` (shadow cadence).

**Gate:** day / dusk / night / rain captures for each district; no NaN frames; FPS within
10 % of the current baseline.

---

### T1-2 · World art pass (old P5) — **XL**
**Why:** buildings are flat-shaded boxes with emissive window grids; storefronts are giant
uniform orange rectangles with no depth, trim, mullions or interior. This is the largest
single visual deficit after shadows.

**What:**
1. **Modular building kits** from Blender: Art-Deco hotels (South Beach), glass towers
   (Downtown), Mediterranean houses (Palm Grove), warehouses (Port). Trim sheets, window
   parallax / interior mapping, rooftop clutter (AC units, water tanks, antennas).
2. **Storefront depth** — recessed shopfronts with mullions, awnings, interior glow and
   silhouettes behind glass. Kill the flat emissive rectangles.
3. **Landmarks** — YEN NEETHI stage, Ferris wheel, bridge, marina with yachts, lighthouse.
4. **Streets** — curbs with gutters, crosswalks, manholes, decals (cracks, oil, puddles),
   working traffic signals, bus stops, parking meters, trash, newspaper boxes.
5. **Nature** — grass with variation and instanced clumps, beach sand with footprints,
   dunes, mangroves, flowering shrubs, proper palm meshes (fronds were fixed in Phase 14;
   the mesh itself still needs work).
6. **Water** — ocean with FFT or Gerstner waves, shoreline foam, depth colour, reflections.
7. **Interiors** — a handful of enterable shops (convenience store, bar, clothing) and the
   stage backstage.

**Where:** new Blender kit + `js/vi-city.js`, `js/vi-world.js`.

**Gate:** each district graded ≥ 4/5 for Materials and Geometry on the `photoreal-scorecard`;
no box building within 150 m of a road.

---

### T1-3 · Photoreal characters (old P4b) — **XL**
**Why:** Lucy and Jason are Ready-Player-Me / Mixamo placeholders with cartoon proportions
and flat materials. They are on the title screen, so they are the first thing anyone sees.

**What:**
1. **Source** — pick one: Mixamo (free, needs Adobe login), Character Creator / MetaHuman
   exported to glTF (best quality, heavier licence), or Hyper3D Rodin via Blender MCP
   (paid, needs explicit approval).
2. **Blender** — 1 unit = 1 m, Y-up, origin at feet; 30–60 k tris for heroes with LOD1/LOD2;
   2K skin albedo/normal/roughness + subsurface tint, cloth normal detail, hair cards.
3. **Facial** — ARKit-style blendshapes for blink, jaw and visemes; idle eye saccades.
4. **Animation** — idle variations, walk/jog/sprint, start/stop, turn-in-place 90/180,
   8-way strafe for aiming, crouch, jump/land, stairs, enter/exit car per side, seated idle,
   hit reactions, death.
5. **Systems** — root motion or motion matching, foot IK with ground raycasts, look-at IK,
   ragdoll on death (needs a physics library — see T2-3).

**Gate:** side-by-side capture of idle, run, aim, enter car, seated drive; no foot sliding
above 5 cm per stride; hands on grips within 2 cm; 60 FPS with both heroes visible.

---

## 5. TIER 2 — Living world

### T2-1 · Pedestrian behaviour (extends P7) — **L**
**Why:** 188 NPCs exist but they walk fixed loops with no reaction to the world.

**What:** sidewalk navigation mesh, crossings with signals, idle scenarios (phone, bench,
beach, jogging, dancing at the stage), reactions to gunfire/cars (flee, cower, call police),
crowd LOD to sprites at distance, ambient life (birds, dogs, buskers).

**Gate:** 150+ visible pedestrians at ≥ 50 FPS; no pedestrian walks through a building over
a 5-minute soak.

---

### T2-2 · Vehicles (old P8) — **L**
**Why:** all 91 cars are the same Ferrari model in different paints. No sedans, trucks,
bikes, boats. No part damage.

**What:**
1. **Fleet** — 10+ fictional models (sedan, taxi, SUV, pickup, van, bus, sports, motorbike,
   boat), each with LODs, interior, working lights, paint variants. No real marques.
2. **Part damage** — bumpers, doors, hood detach on hinges; glass shatter; wheel/tyre damage.
3. **Skid marks** — continuous ribbon decals with fade (current ones are short dark quads).
4. **Traffic AI** — lane graph, intersections with signals, lane changes, honking, reaction
   to sirens (pull over), accidents.
5. **Cockpit camera** with dashboard.

**Gate:** 10-minute traffic soak without deadlocks; each vehicle class has distinct handling
telemetry; badges absent.

---

### T2-3 · Police AI depth (old P3b) — **M**
**Why:** pursuit is grid-snap then direct chase. No PIT, no boxing, no cover.

**What:** lane-aware pursuit, overtaking, PIT manoeuvres, boxing-in, spike strips, rolling
roadblocks; foot units with cover and flanking; helicopter at 30–35 m in streets with rotor
downwash; sniper at 5 stars; witness system (crimes reported only if seen, with a delay).

**Gate:** a scripted pursuit where the player is boxed in within 60 s at 4 stars.

---

### T2-4 · Physics library (enables ragdoll + props) — **M**
**Why:** vehicle and character physics are hand-written. Ragdolls, prop physics and a proper
character controller need a real solver.

**What:** integrate **Rapier3D compiled to WASM** (already Rust, so this is the one place the
"rewrite in Rust" idea pays off). Keep rendering and UI in three.js. Use it for ragdolls,
props, and the character controller — not for the vehicle model, which already works.

**Gate:** ragdolls never explode or tunnel; 6-officer firefight at ≥ 50 FPS.

---

## 6. TIER 3 — Content

### T3-1 · Missions, story and economy (old P10) — **XL**
**Why:** there is no mission framework. The player can only drive around and shoot.

**What:**
1. **Mission framework** — objectives, checkpoints, fail states, retries, map markers.
2. **Story arc** for Jason and Lucia tied to the YEN NEETHI event programme; character
   switching inside missions.
3. **Cutscenes** — camera rails, DOF, subtitles, voice lines.
4. **Economy** — shops, clothing, car customisation, property, phone apps.
5. **Save/load** extended to mission progress (currently only cash/kills/position/weapon).

**Gate:** three complete missions playable start to finish with save/load.

---

### T3-2 · Audio (old P11) — **L**
**Why:** only the engine synth and sirens exist. No footsteps, no ambience, no score.

**What:** licensed or original radio music (no Rockstar tracks), DJ voice, adverts; 3D
spatial ambience per district (beach waves, port horns, downtown traffic) with reverb zones;
foley (footsteps per surface, clothing rustle, door/vehicle interactions); dynamic mission
score.

**Gate:** blind listening review of each district; no clipping; master bus under −1 dBTP.

---

## 7. TIER 4 — Ship

### T4-1 · Accessibility and input (old P13) — **M**
Quality presets (Low/Medium/High/Ultra) wired to shadows, post, crowd density and draw
distance; gamepad support with remapping; subtitle size, colour-blind-safe HUD, motion-blur
and camera-shake toggles, hold-vs-toggle options.

**Gate:** `tools/eyes.mjs --mobile` captures a clean HUD; 30 FPS on a mid-range phone at Low.

### T4-2 · Release (old P14) — **M**
CI running the phase suites on every change (fail on console errors, blank frames, draw-call
regressions); legal sweep signed off; asset licence file in the repo; build step (minify,
hash, compress); CDN deployment; service worker.

**Gate:** green CI run and a signed-off legal checklist.

---

## 8. Recommended sequence

The order matters because later work depends on earlier work.

```
T0-1 shadows ──┐
T0-2 legal   ──┤  (can run in parallel; both are small)
T0-3 inspect ──┘
      │
      ▼
T1-1 lighting ──► T1-2 world art ──► T1-3 characters
      │                 │
      ▼                 ▼
T2-1 pedestrians    T2-2 vehicles
      │                 │
      └────┬────────────┘
           ▼
      T2-3 police AI ──► T2-4 physics
           │
           ▼
      T3-1 missions ──► T3-2 audio
           │
           ▼
      T4-1 accessibility ──► T4-2 release
```

**Rationale:**
- **T0-1 first** because every visual judgement after it is made against a broken frame.
- **T0-2 early** because the site is already public.
- **T0-3 early** because it is the tool that proves everything else.
- **T1-1 before T1-2** because new art must be lit correctly or it will be re-graded twice.
- **T1-2 before T1-3** because the world is seen far more than the characters.
- **T2-4 (physics) before T3-1** because missions want ragdolls and props.
- **T3-2 (audio) last** because it is the cheapest to add and the easiest to defer.

---

## 9. Effort and risk

| Item | Effort | Risk | Blocks |
| --- | --- | --- | --- |
| T0-1 Cast shadows | S | **High** — root cause not yet isolated | All visual work |
| T0-2 Legal sweep | M | Low | Public launch |
| T0-3 Verification rig | M | Low | Trust in all future work |
| T1-1 Lighting | L | Medium | T1-2, T1-3 |
| T1-2 World art | XL | Medium | — |
| T1-3 Characters | XL | **High** — asset sourcing decision needed | — |
| T2-1 Pedestrians | L | Low | — |
| T2-2 Vehicles | L | Medium | — |
| T2-3 Police AI | M | Low | — |
| T2-4 Physics | M | Medium | T3-1 |
| T3-1 Missions | XL | Medium | — |
| T3-2 Audio | L | Low | — |
| T4-1 Accessibility | M | Low | — |
| T4-2 Release | M | Low | — |

**Total: roughly 12–16 agent sessions.** T0 alone is 1–2 sessions and unblocks everything.

---

## 10. Decisions the client must make

These cannot be resolved by engineering alone:

1. **Character source** — Mixamo (free, needs an Adobe login), MetaHuman/Character Creator
   (best quality, heavier licence), or Hyper3D Rodin (paid, needs approval). T1-3 is blocked
   on this.
2. **Pricedown licence** — buy it, or accept an open display face. T0-2 depends on it.
3. **Ferrari** — is the car model staying (with the badge stripped and a fictional name), or
   being replaced? T0-2 depends on it.
4. **Art direction** — the current look is a purple neon dusk. GTA VI's own reference is a
   warmer, higher-contrast Florida sunset. Which do we target? T1-1 depends on it.
5. **Scope of "AAA"** — a browser build will not match Rockstar's data volume or art team.
   The realistic target is "looks deliberate and cohesive at 60 FPS on a laptop", not
   "indistinguishable from GTA VI".

---

## 11. What is explicitly NOT worth doing

Recorded so it does not get re-litigated:

- **A Rust rewrite.** Rejected in turn 3 with measurements: game logic is 1.61 ms/frame while
  WebGL submission was 82.5 ms. Rust speeds the wrong slice. Rust is worth using *only* as
  Rapier WASM for physics (T2-4).
- **WebGPU.** Phone / iGPU / in-app-browser coverage still forces a WebGL2 fallback, so the
  draw-call discipline would be needed anyway, plus 5–15 MB of `.wasm` and months of rewrite.
- **Raising resolution or MSAA to "fix" quality.** The bottleneck was never fill rate; it was
  draw calls and post-FX. Resolution was *raised* from 896×503 to 1280×720 during Phase 8.
- **Adding lights at runtime.** Causes an 8-second global shader recompile. Use the permanent
  light pool (`window.__viLights`).
- **Re-enabling `scene.autoUpdate`.** The pruning pass is a 48.7× win (8.28 → 0.17 ms).

---

## 12. Immediate next three actions

1. **Isolate T0-1** with the stock-composer test (suspect #1 above). One session, highest value.
2. **Do T0-2** — it is mechanical, low-risk, and the site is live right now.
3. **Build T0-3** — `window.__INSPECT__` plus real draw-call telemetry — so the next twelve
   sessions can be graded instead of guessed.
