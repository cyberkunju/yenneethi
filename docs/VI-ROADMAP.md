# YEN NEETHI 2K2VI — Roadmap v2 (authoritative)

**Written:** 2026-12-07 · **Supersedes:** the previous `VI-ROADMAP.md` (last updated after Phase 2,
which understated progress by ~5 phases and omitted every current defect).
**Baseline commit:** `a1e788b` (Phase 14) · **Live:** `https://yen.cyberkunju.com/game.html`
**Companion:** `D:\dshcreative\docs\YEN-NEETHI-DEEP-STUDY.md` (full audit + transcript analysis).

---

## HARDENING LOG (no new features — fixes and performance only)

### H-1 · Vehicle glitches — DONE
Three bugs, all affecting **every** vehicle in the fleet, not just the bus:

1. **The wheels did not exist as separate nodes.** `gltf-transform optimize` runs a `join`
   pass that merges meshes sharing a material. All four wheels of every vehicle use
   Tires + rim_alloy, so all four were silently collapsed into a single `wheel_fl` mesh —
   no wheel spin, no steering, and the merged mesh's origin sat at the front-left wheel.
   Verified on all seven vehicles (`wheel_fl [2p 352t]` = 4 × 88 tris).
   **Fix:** `tools/optimize-asset.mjs --keep-nodes` passes `--join-named false`. All seven
   re-promoted; each now has 4 separate 88-tri wheel nodes and the game reports 4 spin
   meshes + 2 steer pivots per car.
2. **The hit box was scaled in all three axes.** `BoxGeometry(2.05 * carLen/4.45,
   1.32 * carLen/4.45, carLen)` gave the 11 m bus a 5.07 m wide, 3.26 m tall box around a
   2.46 × 2.54 m body. `normalizeCarModel` now records the real size as `userData.carSize`
   and `makeGLBCar` builds the box from it. Bus box is now 3.23 × 3.01 × 11.
3. **The exhaust plumes were at the Ferrari's rear.** Hardcoded `-2.14 m`, so an 11 m bus
   had its nitro flames in the middle of the vehicle. Now `z = -carLen * 0.48`,
   `y = carSize[1] * 0.22`. Bus exhaust sits at z = -5.28.
   Evidence: `reports/screenshots/bus-fixed.png` (before: `bus-bug-before.png`).

### H-2 · Palm fronds — DONE
The leaflets were so narrow the whole tree read as a green wireframe. Rebuilt at 470 tris
(was 312) with 9 fronds of wide leaflet quads (0.62 × 0.16 m) plus a leaning ring-bulged
trunk and 3 coconuts. **Measured cost: zero** — hiding all 33 palm instances removes 497k
triangles but changes FPS by 0.5, so the extra geometry is free.
Evidence: `reports/screenshots/palm-fixed.png`.

### H-3 · Where the low-end frame actually goes — MEASURED, NOT YET FIXED
Three measurement tools added (`tools/yn-cpuprof.mjs`, `yn-throttle-ab.mjs`,
`yn-throttle-sys.mjs`, `yn-throttle-graph.mjs`). Results at 4× CPU throttle, 1280×720:

| Experiment | FPS | Draw calls |
|---|---|---|
| baseline | 5.1 | 355 |
| post off | 4.1 | 361 |
| shadows + post off | 6.2 | 327 |
| game tick stopped | 5.7 | 353 |
| **render stopped** | **22.0** | 333 |
| all plain meshes hidden | 8.5 | 96 |
| crowd + cars detached from graph | 7.9 | 175 |

**Two conclusions that change the plan:**
1. **Draw calls are not the bottleneck.** Removing 72% of them (345 → 96) moved 4.8 → 8.5 fps.
2. **The render path is, and it is not draw submission.** With rendering stopped entirely the
   game runs at 22 fps, so ~150 ms/frame is inside the render path even when almost nothing
   is drawn. Detaching 95% of the scene graph (25,540 → 1,219 objects) only reached 7.9 fps.

So the fixed cost is browser + three.js + composer overhead, multiplied by the throttle —
not our content. Reaching 30 fps at 4× throttle would need a fundamentally different render
path (single-pass forward, no composer), not more culling.

### H-4 · Still open
- ~~The governor's panic path calls `setShadowsEnabled(false)`~~ — **stale, already fixed.**
  The current panic path (`vi-perf.js` §6) never disables shadows; it steps
  `setShadowCadence(4)` + `setShadowMapSize(512)` first, then crowd/vehicle draw distance,
  and only reaches `setPostMode('direct')` after both cheap tiers have failed. Verified by
  reading the live code.
- Spatial streaming: the static batcher merges globally (`GLOBAL_IDX_LIMIT`), so its 90
  chunks span the whole map and cannot be streamed by distance. Streaming needs the batcher
  to bucket by cell only, which trades draw calls for cullability. Measured: the city is only
  456 m across and `CELL = 320`, so distance streaming would save ~45 draw calls — and H-3
  already proved draw calls are not the bottleneck. **Not worth building as a draw-call
  optimisation.** The part-loading win that *is* real is first-use GPU upload, which H-6
  now handles.

### H-6 · First-use texture upload hitches — DONE
`renderer.info.memory.textures` climbs 240 → 427 over 45 s of driving while the JS heap
stays flat. Instrumenting the `THREE.CanvasTexture` / `DataTexture` / `Texture` /
`WebGLRenderTarget` constructors for that whole window captured **zero** constructions, so
these are not allocations — they are the GPU uploading already-loaded textures the first
time something that uses them is actually drawn. Each one lands mid-gameplay as a frame
spike on a slow device.

`vi-perf.js` §7b now walks the scene once, 90 frames in (after the loading screen), collects
every texture referenced by any material slot, and uploads them with
`renderer.initTexture()` a few per frame under a 1.2 ms budget. Measured: 187 textures
queued, 21 of them genuinely new uploads, queue drains and the pass disables itself.

### H-7 · The governor was degrading the game before it started, and could never recover — DONE
Two defects in the DRS governor (`vi-perf.js` §6), both found by reading `getStats()` on a
live page rather than by reading the code.

1. **It fired during the loading screen.** The only guard was `warmFrames = 45`, but the
   loading screen and title menu last far longer than 45 frames and run at whatever rate the
   asset pipeline allows. Measured on an *unthrottled desktop*: `panicLevel 1` before the
   player had pressed START — the shadow map was already halved and the cadence already at 4
   on the first frame of play. The governor now holds off until `__viHud.state.started`.
2. **The panic path was one-way.** Once it had turned bloom off or halved the shadow map,
   nothing ever turned them back on — a laptop that came off battery saver, or a machine
   whose background app finished, stayed permanently degraded even at 120 fps. There is now
   a `panicLevel` (0–3) and a RECOVERY branch that walks it back down after 300 consecutive
   frames under 13.5 ms. The 40 ms panic threshold against a 13.5 ms recovery threshold is a
   wide hysteresis band, so a device near the boundary cannot oscillate (each shadow-map
   resize costs a frame and each post-mode flip costs a composer rebuild).
3. `getStats().shadowSize` reported 1024 while the panic path had actually set the render
   target to 512, because it wrote the target but never `EFF.shadowSize`. Fixed.

**Measured behaviour of the governor at 4× CPU throttle** (CDP `Emulation.setCPUThrottlingRate`,
1280×720, quiet street corner):

| | FPS | p50 |
|---|---|---|
| first 4 s (governor still at `high`) | 13.2 | 72.5 ms |
| after it settles (`post: direct`, cadence 4, PR 0.85) | **18.3** | **50.5 ms** |

That is +39% from the governor alone, and it lands within **17% of the empty-render ceiling**
for that throttle level (H-3 measured 22 fps with `renderer.render` replaced by a no-op). In
other words the governor is already extracting nearly everything that is extractable at 4×
throttle — the remaining gap is browser + three.js overhead, not our content.

### H-8 · Night fog was black, so every aerial viewpoint was a mass of unlit boxes — DONE
`FogExp2` at the night density of 0.0034 puts ~65% of the colour of anything 300 m away into
the fog colour. That colour was `0x14131f` — essentially black — so from the aerial
viewpoints (`landmark_row` at 260 m, `overview`) the whole city collapsed into a featureless
mass of dark boxes with no street grid, no separation and no depth. A city at night glows:
the fog is now `0x241d33` (sodium/neon haze) at density 0.0030. One line, and the aerial view
now reads as a real neon city — street grid, lit windows and rooftop colour all legible, with
distance reading as distance.
Evidence: `reports/screenshots/aerial-night-after.png` (before: `sweep-row.png`).

**Measurement caveat.** `getStats().cpuMs` is a one-off boot benchmark (2 M `Math.sqrt`
iterations, best of three), not a per-frame number, and it is the honest load indicator for
this machine: 4.4 ms on an idle desktop, 19.4 ms when the user's own apps are competing for
the core. Every FPS figure in this log is only comparable at the same `cpuMs`; the 83.6 fps
street-level figure above was taken at `cpuMs 4.4`.

### H-9 · The DRS upscale branch was dead code — resolution could only go down — DONE
`stepDRS` had:

```js
if (emaMs > 20.5) { slowCnt++; fastCnt = 0; } else { slowCnt = 0; fastCnt = 0; }
if (emaMs > 34) slowHard++; else slowHard = 0;
if (emaMs < 14.5) fastCnt++;
```

The `else` branch zeroed `fastCnt`, and the very next line increments it when the frame is
fast — so `fastCnt` could never exceed **1**, and the `fastCnt > 140` upscale branch further
down was unreachable. Resolution could only ever go down. A device that hit a temporary
stall stayed at the reduced pixel ratio for the rest of the session, even at 100 fps.

Measured before the fix: after a 4×-throttle episode cleared, the governor restored bloom and
the shadow map but left `pr` pinned at 0.72 indefinitely. After the fix, the same sequence
recovers `pr` 0.72 → 1.00 in ~2 s and `panicLevel` 2 → 0 in ~4 s, settling at **98–107 fps
with full quality**.

**Clean idle-machine measurement after all of H-7/H-8/H-9** (`cpuMs 5`, 1280×720, street
level): **103.4 fps, p50 9.19 ms, p95 14.48 ms, p99 16.05 ms, max 17.88 ms, 0 frames over
33 ms**, `panicLevel 0`, `pr 1.0`, bloom on, shadow cadence 2, shadow map 1024 — i.e. the
governor correctly does nothing at all on a capable device.

At 4× CPU throttle on the same idle machine: **21.8 fps, p50 44.2 ms**, `panicLevel 3`. The
H-3 empty-render ceiling for that throttle level is 22 fps, so the governor is delivering
**99% of the theoretical maximum** — there is nothing left to extract at 4× throttle.

### H-10 · Settings pane clipped its own last rows — DONE
`#vi-menu .pane` is `position:absolute; top:12vh; bottom:14vh` — a fixed 74vh box with no
scroll container. The Settings pane is 13 rows plus a "Key bindings" entry, which is taller
than 74vh at 720p, so the last rows were clipped by the pane box and **the Key bindings
screen was simply unreachable on a 720p display**. The pane now scrolls
(`overflow-y:auto`, thin styled scrollbar); measured `clientHeight 533 / scrollHeight 769`.

The row background was also `rgba(24,26,38,.72)`, which let the live 3D scene bleed straight
through the row text — over the bright hero car and the 2K2VI wordmark the right-hand values
were barely legible. Now `rgba(18,20,30,.93)` with `backdrop-filter: blur(14px)`: still
shows the scene, but the type always wins.
Evidence: `reports/screenshots/settings-after.png` (before: `settings-check.png`).

### H-11 · Spatial streaming — implemented, and honestly measured as neutral on frame time
`vi-crowd.js` now detaches crowd members from the scene graph once they are past
`1.6 × pedCull` and re-attaches them inside `1.25 × pedCull` (hysteresis so a pedestrian
walking the boundary cannot thrash add/remove). Measured at street level: the scene graph
drops from **25,463 objects to 10,903** (57% detached), and at the stage from 25,405 to
18,601 — it adapts to where the player is.

**The honest result: it does not change the frame rate.** A/B on the same page, same load:

| | FPS | p50 | objects |
|---|---|---|---|
| streaming on | 24.1 | 38.67 ms | 10,903 |
| streaming off (all re-attached) | 24.3 | 37.20 ms | 25,463 |

The reason is in three.js itself: `WebGLRenderer.projectObject` returns immediately on
`object.visible === false`, so a hidden pedestrian root costs one property read, not a walk
of its 29 bones. A full `scene.traverse` of the graph does cost 11.06 ms vs 4.92 ms — a real
6.14 ms — but the renderer never performs that full walk, which is why the frame time does
not move.

It is kept because it is architecturally correct for an open world, it is measured harmless,
and it does reduce the graph that anything *else* walks (the static batcher, `warmCompile`,
raycast broad-phase). It is **not** claimed as a performance win.

**What spatial streaming cannot do here.** The city is 456 m across and the static batcher
already collapses 5,936 meshes into 96 draw calls for the *whole* map. Distance-bucketing
those chunks would trade 96 always-visible draw calls for ~96 visible out of ~860 — no win.
H-3 already proved draw calls are not the bottleneck. The part-loading win that *is* real is
first-use GPU upload, which H-6 handles.





### H-5 · Vehicles drove tail-first, and the bus camera sat inside the bus — DONE
Four defects, all found by measuring the live scene instead of reading the code.

1. **The whole fleet drove backwards.** The game moves a car toward +Z at yaw 0
   (`_carFwd = (sin yaw, 0, cos yaw)`), so car space must end up nose-toward +Z. Measured in
   model space (mesh-local, before any car-space rotation):

   | Asset | `Projector_Glass` (headlight) z | `Taillight_Glass` z | nose |
   |---|---|---|---|
   | Ferrari GLB | −1.79 | +0.89 | −Z |
   | Fleet GLBs (sedan) | +2.29 | −2.29 | +Z |

   The two sets are modelled 180° apart but both went through the same `CAR_YAW_FIX = π`.
   That left the Ferrari correct and **every sedan/van/pickup/suv/hatchback/bus/taxi facing
   backwards** — parked cars nose-down the wrong way, traffic driving in reverse.
   `normalizeCarModel()` now takes a per-asset yaw fix (`CAR_YAW_FIX = π` for the Ferrari,
   `FLEET_YAW_FIX = 0` for the fleet). Verified live: 12/12 traffic cars move with
   `dot(movement, nose) = 1.000`; it was −1 before.
2. **The bus chase camera was inside the bus.** The in-car rig was tuned around a
   4.4 m / 1.32 m car. On the 11 m / 3.0 m bus the chase distance was still 5.4 m from the
   centre — inside its own 5.5 m rear overhang — and camera collision made it worse by
   clamping the eye to ~4.6 m. The entire screen filled with the inside of the body shell.
   The rig now derives from the vehicle: chase distance `+2.3 m` per metre of half-length
   beyond a car, eye height above the roof for anything taller than 1.9 m, and when
   collision leaves no room behind, the camera **rises over the roof** instead of burying
   itself in the body. Hood and front-showcase cameras use the same dimensions.
   A 4.4 m car still measures 5.36 m / y 2.03 exactly as before — no regression.
   Evidence: `reports/screenshots/bus-drive-after.png` (before: `bus-drive-before.png`).
3. **Headlight dressing was hardcoded for a car.** The shared light pool, lens glints and
   ground shadow in `vi-world.js` were authored at z = 2.05 / 2.08 with a 2.4 × 5.0 blob and
   reused verbatim on every vehicle. On the bus that put the light pool 3.4 m behind its own
   nose, the glints inside the cabin and the shadow over a third of the body.
   `makeGLBCar()` now reads the real lens position off the `Projector_Glass` mesh and records
   the vehicle's real dimensions; `dressCar()` scales the blob, offsets the beam to the lens
   and places the glints on it. Measured beam start per class: Ferrari 1.79, sedan 2.14,
   taxi 2.24, suv 2.29, pickup 2.44, van 2.54, **bus 5.44** (was 2.05 for all).
4. **Stale matrix when reading the lens position.** The car group is not in the scene graph
   when `makeGLBCar()` runs, so its `matrixWorld` was stale and `worldToLocal()` returned
   model-space coordinates. Added an explicit `updateMatrixWorld(true)` first.

**Also closed: there is no GPU resource leak.** Instrumenting the `THREE.CanvasTexture` /
`DataTexture` / `Texture` / `WebGLRenderTarget` / `BufferGeometry` constructors for 15 s of
live play captured **zero** constructions. The `renderer.info.memory` growth seen during a
soak (textures 240 → 427 over 45 s) is lazy first-use upload of already-loaded assets as new
content enters the view, not a leak — which is why the JS heap stayed flat.

Desktop after the fixes: **92.8 fps, p50 10.16 ms, p99 17.64 ms, 0 frames over 33 ms.**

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

### T0-1 · Fix cast shadows (defect D-01) — **DONE (Phase 15)**
Root cause: `WebGLRenderer` never uploads `directionalShadowMap` / `directionalShadowMatrix`
in this render path (their GPU uniform cache stays empty), so the shader's shadow matrix is
all-zero, `shadowCoord` is NaN, the frustum test fails and every surface reports "lit".
Fixed with a self-owned shadow pass in `js/vi-world.js`: 1024² depth target, own ortho shadow
camera + matrix, `MeshDepthMaterial` override, and `onBeforeCompile` injection into every PBR
material. Verified: characters, cars, palms and buildings cast onto the pavement. 131 FPS.

### T0-2 · Legal / IP sweep — **CANCELLED**
The client has confirmed this is a non-commercial project for a small local event and that
third-party assets and names may be used freely. No renaming, no licence work. Do not raise
this again.

### T0-3 · Verification rigour — **NEXT**
**Why:** the previous session shipped 13 phases without being able to see a frame. That must
not happen again, and every remaining milestone has to be graded.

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

## 3b. TIER 0.5 — Extreme cross-device performance

**Why:** the client's standing requirement is that the game be smooth on *any* hardware —
old phones, integrated GPUs, 4× CPU-throttled devices — **without** dropping graphics or
functionality. Performance is a co-equal priority with visual quality, not a later phase.

**Targets (all measured on the AMD Radeon iGPU via ANGLE/D3D11 unless stated):**

| Scenario | Target | Current | Status |
| --- | --- | --- | --- |
| Desktop 1280×720, full HDR + bloom + shadows | ≥ 90 FPS | **152.2 FPS** (p99 10.57) | **PASS** |
| Mobile landscape 844×390 | ≥ 60 FPS | **169.9 FPS** (p99 9.68) | **PASS** |
| 4× CPU-throttled mobile (old-phone proxy) | ≥ 30 FPS | **23.2 FPS** (p99 88.6) | fail |
| Worst-case stress (crowd ram → 6★ + helicopter) | no frame > 50 ms | not re-measured | todo |
| 1% low, all scenarios | ≥ 60 % of average | desktop p99 10.6 ms | pass |

Baseline when this workstream started: desktop 80.2, mobile 86.3, throttled 14.2.
**Desktop is now 1.9× and mobile 2.0× the starting point.**

**Measured draw-call breakdown at the throttled viewpoint (159 visible meshes, 177 calls):**

| Category | Meshes |
| --- | --- |
| Static merged chunks | 52 |
| Instanced meshes | 36 |
| Props (lamps, signs, GLB furniture) | 44 |
| Cars | 15 |
| Skinned | 7 |

⇒ The remaining cost is **material fragmentation in the static chunks and props**, not cars.
Car instancing would only save ~10 draw calls and is not worth the refactor risk. The real
target is consolidating the 34 unique prop materials and the 52 static chunk materials.

**What has been done:**
1. ✅ `tools/yn-bench.mjs` — 3-profile gate, throttles before navigation, reports real draw
   calls/triangles/geometries/textures from `__INSPECT__`.
2. ✅ Boot-time CPU probe — a slow CPU cannot be rescued by lowering resolution, so
   `cpuMs > 26` forces `performance`, `> 16` forces `balanced`.
3. ✅ Tier-aware shadow quality (2048/1, 1024/2, 768/3, 512/4) and a caster-only shadow pass
   via a layer-1 tag.
4. ✅ Soft adaptive downgrade (cheap knobs only — a full `applyConfig()` rebuild costs ~1 s).
5. ✅ Self-lit surfaces (neon signs, lit windows, shop fascias) baked to unlit vertex colours,
   collapsing them into one draw call.
6. ✅ Zero-triangle car LOD leftovers pruned after boot.
7. ✅ Fixed two batcher regressions caused by the shadow patch's `onBeforeCompile`
   (vertex-colour baking and atlas eligibility both silently disabled).

**What is left:**
1. **Consolidate prop and static-chunk materials.** 44 props carry 34 unique materials and the
   static city is 52 chunks — that is the remaining draw-call cost. Merging by material type
   (vertex colours for untextured, atlas for the rest) is the fix that closes the 4×-throttled
   gate. Car instancing is *not* worth it: only 15 car meshes are visible at the throttled
   viewpoint.
2. **Texture compression** — KTX2/Basis (ETC1S diffuse, UASTC normals) to cut VRAM and
   bandwidth 4–6×; Draco already in use for geometry.
3. **Allocation-free render loop** — audit remaining per-frame `new` in `game.html`,
   `vi-city.js`, `vi-police.js`.
4. **Boot time** — currently ~10.5 s to `__viBoot.isReady()`. Target ≤ 6 s desktop.
5. **Stress profile** — re-run `tools/yn-stress-profile.mjs` for the crowd-ram → 6★ case.

**Measured bottleneck proof (4× CPU throttle, 844×390):**

| Test | FPS |
| --- | --- |
| Full scene | 17.9 |
| Hide 50 % of meshes | 24.9 (+39 %) |
| Hide 75 % of meshes | 28.2 (+58 %) |
| **Quarter the pixels** | **17.9 (+0 %)** |
| Hide the 82 static chunks | 35.8 (+46 %) |
| Hide the 79 dynamic meshes | 30.4 (+24 %) |

⇒ **draw-call bound, not fill-rate bound.** Shadows-off and post-off change nothing.

**Gate:** every row of the table above met, measured with `tools/yn-bench.mjs` and
`tools/yn-stress-profile.mjs`, with before/after numbers recorded in the commit message.

---

## 4. TIER 1 — Visual foundation (the AAA gap)

### T1-1 · Lighting and rendering (old P6) — **IN PROGRESS**
**Why:** the frame is lit by one directional light + hemisphere + IBL. There is no time of
day, no weather, no ambient occlusion, no reflections on wet ground.

**Done:**
1. ✅ **Time of day** — sky palette moved from hardcoded shader constants to uniforms; one
   `setTimeOfDay()` call retints sun direction/colour/intensity, hemisphere fill, fog colour
   and density, sky horizon/mid/zenith, sun glow, cloud base/rim, star amount, cloud coverage
   and output exposure. Four presets: dawn, day, dusk (default), night.
   Evidence: `reports/screenshots/tod-01-day.png`, `tod-02-night.png`, `tod-03-dawn.png`.
2. ✅ **Weather / rain** — one `LineSegments` draw call (2,600 drops, group translated and
   modulo-wrapped, zero per-drop CPU). Wet roads: albedo ×0.62, roughness 1.0 → 0.22,
   metalness → 0.35, envMapIntensity → 1.6, fog ×1.55, so the environment map produces the
   streaked neon reflections. Evidence: `reports/screenshots/weather-01-night-rain.png`.
3. ✅ Both exposed in the settings menu (13 rows) and persisted.
4. ✅ **SSAO** — screen-space ambient occlusion from the scene depth buffer, inserted between
   the scene pass and the bloom. Gated by preset (on for ultra/high, off for balanced/
   performance) and the depth texture is only attached on desktop-class devices.
   Evidence: `reports/screenshots/ssao-03-off-street.png` vs `ssao-04-on-sameview.png`.

**Remaining:**
5. **Cascaded shadow maps** (3 cascades) so distant buildings cast too.
6. **Screen-space reflections** on wet streets (the wet-road env reflection is already good).
7. **Motion blur** at speed, **DOF** in cutscenes, lens flare (grain and CA are already in
   `OutputShader`).
8. **Clustered / forward+ lighting** or baked light probes so hundreds of street lights and
   neon signs cost little. **Never add/remove a light at runtime** (8-second freeze).

**Gate:** day / dusk / night / rain captures for each district; no NaN frames; FPS within
10 % of the current baseline.

**Benchmark caveat:** `tools/yn-bench.mjs` swings 2× on a busy machine. Stray headless Chrome
from a crashed run and a busy desktop browser both pollute it. Kill stray headless Chrome
before trusting a number, and read trends across runs rather than single figures.

---

### T1-2 · World art pass (old P5) — **IN PROGRESS**
**Why:** buildings are flat-shaded boxes with emissive window grids; storefronts were giant
uniform orange rectangles with no depth, trim, mullions or interior. This is the largest
single visual deficit after shadows.

**Done:**
1. ✅ **Storefront interior depth** — the shopfront emissive was one bright orange gradient
   filling the whole bay, so every shop read as a glowing wall. Rebuilt as mostly-dark glass
   with a ceiling light strip, back-wall shelving with product blocks, human silhouettes,
   vertical mullions and a transom bar.2. ✅ **Storefront canopies + transom trim** — a projecting 0.9 m canopy slab at the top of
   every 3.8 m podium and a thin band at 2.6 m, both single InstancedMeshes (2 draw calls
   for the whole city). Gives the shopfront a real edge where it meets the facade.
3. ✅ **Street furniture** — 196 bollards, 49 trash bins and 49 planters with shrubs, three
   InstancedMeshes total, placed just inside the curb line. The sidewalks were bare slabs.
4. ✅ **Crosswalks, manholes and road stains** — zebra crossings on all four sides of every
   intersection, manhole covers and oil/water stains, batched into three quad meshes.
   Note: intersections sit BETWEEN blocks at `(i*P + P/2, j*P + P/2)`, not at block centres.
5. ✅ **Rooftop clutter** — AC units, water tanks and antennas as three InstancedMeshes, so
   the skyline has a ragged edge instead of a row of clean boxes.
6. ✅ **Ocean waves** — the sea was a 4-vertex plane, so it could only ever be a flat sheet
   with a scrolling normal map. Rebuilt as a 180×90 subdivided plane with the rotation baked
   into the geometry and displaced by four summed Gerstner waves (34/21/12/7 m), with foam on
   the crests. Evidence: `reports/screenshots/ocean-03.png`.
7. ✅ **Shoreline foam** — a scrolling foam band with a soft fade toward open water hides the
   hard sea/beach seam.
8. ✅ **Grass** — crossed alpha-cut tufts (one InstancedMesh) give the lawns volume instead of
   reading as green paint. Also fixed a draw-call leak: `lawn()` cloned the grass material and
   texture per lawn, so every lawn was its own draw call and GPU texture. Tiling is now baked
   into the UVs against one shared material — beach view 447 → 408 draw calls, 54 → 62 FPS.
9. ✅ **Stepped building massing** — every generic tower was a single extruded BoxGeometry, so
   from the air the city read as a bar chart: identical rectangles at different heights with
   no setbacks and no crown. Each tower is now a shaft plus one or two setbacks (80% footprint
   per tier) and a thin crown slab, with the tier count scaling by height. All tiers share the
   facade material so the batcher still merges them — the silhouette cost two extra boxes and
   ~2.4k triangles for the whole city, with draw calls unchanged (219-242 at street level).
   Evidence: `reports/screenshots/skyline-stepped.png`.

**Remaining:**
9. ✅ **Modular building kits** — three authored landmark towers built procedurally in Blender
   5.3 and promoted through `tools/optimize-asset.mjs`:
   `artdeco-tower.glb` (20×16×71 m, 4,848 tris, 5 prims, 13 KB), `glass-tower.glb`
   (22×18×105 m, 7,884 tris, 6 prims, 20 KB), `deco-midrise.glb` (19×17×26 m, 2,256 tris,
   7 prims, 10 KB). Six city slots are reserved in `game.html` (`LANDMARK_SLOTS`) and filled
   by `js/vi-buildings.js`, so no generic box is generated underneath. The models carry real
   0.6 m recessed window reveals, stepped art-deco crowns, brass banding and a lit-window mix —
   the things a flat BoxGeometry with a tiled facade texture can never show.
   Two traps worth remembering: (a) the promotion gate's default `palette` step folds every
   material into one palette texture indexed by vertex colour, which on meshes with no vertex
   colours silently collapsed limestone + glass + brass into a single brass material — use
   `--no-palette` for multi-material architecture; (b) `vi-perf.js`'s static batcher swallows
   unmerged meshes, so landmark meshes must set `userData.__noMerge`.
   Evidence: `reports/screenshots/T1-2-{artdeco,glass3,midrise3,skyline}.png`.
   Still to build from the same pipeline: Mediterranean houses (Palm Grove), warehouses (Port),
   trim sheets, window parallax / interior mapping.
10. **Landmarks** — ✅ lighthouse (`lighthouse.glb`, 1,360 tris, striped 28 m tower with
    glazed lantern room, gallery railing, keeper's cottage, placed at (-205, 425) in the
    water) and ✅ marina (`marina.glb`, 1,380 tris, 74 m pontoon with 26 piles and six
    moored yachts at (150, 392)). Both hand-placed via the `FIXED` array in
    `js/vi-buildings.js`. Evidence: `reports/screenshots/T1-2-{lighthouse,marina2,shoreline}.png`.
    ✅ **Ferris wheel** — three-part composite at (-85, 300): `ferris-base.glb` (412 tris,
    legs/hub/deck/booth), `ferris-rotor.glb` (2,304 tris, two 44 m rims, 16 spokes, pink and
    cyan neon rings) and `ferris-gondola.glb` (144 tris, instanced 16x). The rotor spins about
    Z while each cabin rides the rim unrotated so it hangs level. Evidence:
    `reports/screenshots/T1-2-ferris.png`.
    ✅ **Causeway bridge** — `causeway.glb` (3,636 tris, 6 prims): 14 m wide, 210 m long,
    deck at 7 m, 11 pier bents, railings, lamp posts, centre dashes, sloped beach ramp and a
    26 x 18 m turnaround platform. Placed at (-240, 350) with yaw = PI so it runs out to sea,
    passing 35 m east of the lighthouse. Evidence: `reports/screenshots/T1-2-bridge2.png`.
    **T1-2 landmarks are now complete.**
11. **Streets** — ✅ traffic signals (`traffic-signal.glb`, 272 tris, mast arm + 3-lamp head
    + pedestrian signal + street-name blade), ✅ bus stops (`bus-stop.glb`, 244 tris,
    shelter with glass walls, bench and stop sign), ✅ parking meters (`parking-meter.glb`,
    104 tris) and ✅ newspaper boxes (`news-box.glb`, 60 tris). All drawn through
    `js/vi-street.js` as InstancedMesh — one per (prop, primitive) pair, so 466 instances
    cost 18 draw calls. Evidence: `reports/screenshots/T1-2-street.png`.
    Still to do: making the signals actually cycle (they are static red right now).
12. **Nature** — ✅ beach dunes (`beach-dune.glb`, 128 tris), ✅ mangroves (`mangrove.glb`,
    336 tris, nine splayed stilt roots + three canopy blobs), ✅ flowering shrubs
    (`flower-shrub.glb`, 300 tris, 14 blooms) and ✅ beach grass (`beach-grass.glb`, 132 tris).
    896 triangles for the set, drawn through `js/vi-nature.js` as InstancedMesh — 350 instances
    in 10 draw calls. Placement keeps clear of the stage footprint and the causeway ramp.
    Evidence: `reports/screenshots/T1-2-beach-nature.png`.
    ✅ **Authored palms** — `palm.glb` (312 tris): tapered 7.6 m trunk with ring bulges and a
    lean, crown shaft, two coconuts, eight fronds at varied elevations each carrying six
    leaflet pairs. Replaces the procedural cylinder + nine bent planes that rendered as flat
    ribbons up close. 634 palms instanced in 5 draw calls. The first build was 638 tris and
    pushed the scene from 712k to 1.03M triangles; this version lands at 897k.
    Evidence: `reports/screenshots/palm-after.png`.
    ✅ **Sand footprints** — walking on the beach left no trace. The player now leaves a
    fading trail: one InstancedBufferGeometry, 220 instances, ONE draw call, fade derived in
    the shader from a per-instance birth time (zero CPU), 45 s lifetime. The print is two soft
    ellipses (sole + heel) drawn in the fragment shader, so no texture. Placed from the
    footstep handler when `S.pos.z > 290` (the beach), alternating left/right.
    Three things had to be measured rather than guessed, all of which made the first version
    invisible: the ellipse math produced a 6 cm print; the prints sat at y = 0.02 under a beach
    surface strip at y = 0.04; and the colour was too close to the lit sand. Found by forcing
    the shader magenta and lifting the instances to y = 1.0.
    Evidence: `reports/screenshots/sand-footprints7.png`.
13. **Interiors** — a handful of enterable shops (convenience store, bar, clothing) and the
    stage backstage.

**Gate:** each district graded ≥ 4/5 for Materials and Geometry on the `photoreal-scorecard`;
no box building within 150 m of a road.

---

### T1-3 · Photoreal characters (old P4b) — **XL**
**Why:** Lucy and Jason are Ready-Player-Me / Mixamo placeholders with cartoon proportions
and flat materials. They are on the title screen, so they are the first thing anyone sees.

**Done:**
- ✅ **Rim light** — the cast is lit mostly from one side against a dark city, so people read
  as flat silhouettes. Every character material now gets a view-dependent fresnel rim injected
  via `onBeforeCompile` (before `#include <output_fragment>`, where `outgoingLight` is in scope
  in r128's meshphysical shader): `outgoingLight += vec3(0.30,0.42,0.62) * pow(1 - dot(N,V), 3) * 1.55`.
  Deliberately a shader injection rather than an added light — adding or removing a light at
  runtime forces a recompile of every material in the scene (the 8-second hitch). 0.75 was too
  subtle to see; 1.55 makes the silhouette edge readable without looking like an outline shader.
  Evidence: `reports/screenshots/char-rim2.png`.
- Note: the cast models are **not** placeholders — the body is 4,630 tris and the head 3,434
  tris with PBR albedo + normal maps. The earlier "placeholder" note was stale.

**What remains:**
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

**Done:**
1. ✅ **Street crossings** — every pedestrian used to walk a fixed square ring around one
   block forever, so nobody ever crossed a street. At each corner there is now a 22% chance
   to cross to the neighbouring block instead of turning. Geometry: a block's ring sits at
   ±27 m from its centre and blocks are P = 76 m apart, so the gap between rings is 22 m
   (3 m sidewalk, 16 m road, 3 m sidewalk); corner k is 0=NW/1=NE/2=SE/3=SW and t = k·54.
   Crossing from corner k lands on the facing corner of the neighbour, which is exactly the
   straight line across the road, so it is a lerp with no pathfinding. On arrival the ped is
   handed to the neighbour's ring keeping its direction. Panic/flinch multipliers still apply,
   so a fleeing pedestrian runs across at 2.4×.
   Verified: 80 street peds all moving, 8–26 mid-crossing at any moment.
   Evidence: `reports/screenshots/ped-crossing.png`.

**Remaining:**
2. **Sidewalk navigation mesh** — crossings are corner-to-corner; peds still cannot path around
   obstacles or take arbitrary routes.
3. ✅ **Crossings with signals** — pedestrians crossed regardless of the traffic light. They
   now wait at the kerb for a green. `__viStreet.phase(tm)` returns the current lamp state per
   phase group, reusing the same 12 s cycle the lamps already run (5 s green, 1.5 s amber, 5.5 s
   red, groups half a cycle apart); group 0 drives north-south crossings, group 1 east-west.
   `startCrossing` works out the crossing direction from the corner pair it picked, checks the
   matching lamp, and if it is not green sets `waitLight` to 0.4–1.1 s and returns without
   crossing. The pedestrian stands still while waiting and retries when the timer expires, so
   it crosses as soon as the light turns green rather than on a fixed schedule.
   Verified: `phase()` cycles correctly across a 12 s window; 1–2 of the 80 street pedestrians
   are waiting at a kerb at any moment while 5–8 are mid-crossing.
   Evidence: `reports/screenshots/ped-wait-light2.png`.
4. ✅ **Idle scenarios** — every street pedestrian walked its ring forever and never stopped.
   They now pause for 2.5–6.5 s roughly 1.7 times per lap and play one of the four idle
   animations the Rocketbox cast already ships with (`idle_look_around_01`,
   `cell_phone_textmessage`, `gestic_talk_neutral_01`, `idle_neutral_01`). Panic cancels an
   idle immediately. Verified: 2–4 of the 80 street peds idle at any moment.
   Evidence: `reports/screenshots/ped-idle2.png`.
5. **Reactions** — flee, cower, call police on gunfire/cars (panic and flinch exist; the
   call-police behaviour does not).
6. **Crowd LOD to sprites at distance.**
7. ✅ **Ambient life (birds)** — the sky was completely empty. Three flocks of gulls now
   circle above the bay, the marina and downtown: 84 birds in ONE draw call, with orbit,
   altitude bob, heading and wing flap all computed in the vertex shader from a per-instance
   phase (zero CPU per frame). Fog is wired through three's fog chunks so distant birds fade
   into the haze. Two tuning passes: at scale 0.7–1.25 a bird was a couple of pixels at 40 m
   and read as dirt on the lens (now 1.4–2.4, a 2.8–4.8 m wingspan — larger than a real gull,
   deliberately), and the first flock radii (18–70 m) spread them so thin only one was visible
   in frame (now 12–42 m).
   Evidence: `reports/screenshots/birds-flock.png`.
   Still to do: dogs, buskers.

**Gate:** 150+ visible pedestrians at ≥ 50 FPS; no pedestrian walks through a building over
a 5-minute soak.

---

### T2-2 · Vehicles (old P8) — **L**
**Why:** all 91 cars are the same Ferrari model in different paints. No sedans, trucks,
bikes, boats. No part damage.

**Done:**
1. ✅ **Fleet (seven of ten)** — `car-sedan.glb` (568 tris), `car-van.glb` (544 tris),
   `car-pickup.glb` (616 tris), `car-suv.glb` (580 tris, roof rails),
   `car-hatchback.glb` (556 tris, short with big glass), `car-bus.glb` (736 tris, 11 m long,
   window band, two doors per side) and `car-taxi.glb` (760 tris, emissive roof sign and
   checker band), all built to the conventions the car system already expects: `Body_Color` /
   `Taillight_Glass` / `Glass_Gray` / `Projector_Glass` / `metal_gray` materials and
   `wheel_fl/fr/rl/rr` nodes, so per-car paint, brake lights, wheel spin and front steering
   all work unchanged. `makeGLBCar` picks a fleet model 82% of the time and the Ferrari LOD
   the rest; the hero car is always the Ferrari.
   Evidence: `reports/screenshots/fleet-closeup.png`, `fleet-5types.png`, `bus-street2.png`,
   `taxi-street.png`.
   Three structural fixes this needed: (a) the fleet models have no LOD of their own, so each
   is wrapped in a `THREE.LOD` with a hide level at 150 m — without it all of them submitted 7
   primitives every frame and draw calls went 250 → 375; (b) `normalizeCarModel` scaled every
   model to 4.4 m, which squashes a bus to car length, so it now takes a per-model target
   length and `makeGLBCar` sizes the raycast hit box from it; (c) paint came from a shuffled
   deck, so a taxi could be green — templates can now carry `userData.fixedPaint`.

**Remaining:**
2. **Fleet (rest)** — sports, motorbike, boat, each with LODs, interior, working lights,
   paint variants. No real marques.
3. **Part damage** — bumpers, doors, hood detach on hinges; glass shatter; wheel/tyre damage.
4. ✅ **Skid marks** — was a pool of 140 individual quads sharing one material: up to 140 draw
   calls while drifting, no fade (the map slowly filled with permanent black rectangles), and
   gaps at low frame rates. Now one InstancedBufferGeometry with 320 instances and ONE draw
   call; each instance carries a birth time and the shader derives its age, so fading costs
   zero CPU. Marks are stretched from the previous wheel position to the current one, making a
   continuous ribbon, and sit on the real ground height via `gY(x,z)`.
   Three bugs found: `smoothstep(1.0, 0.78, x)` is undefined in GLSL (edge0 > edge1) so
   nothing drew; the marks were hardcoded to y = 0.022 and got buried under the 0.15 m
   sidewalk; and the colour was darker than the wet asphalt it sat on, so it was invisible at
   night. Evidence: `reports/screenshots/skid-final.png`.
5. **Traffic AI** — lane graph, intersections with signals, lane changes, honking, reaction
   to sirens (pull over), accidents.
6. ✅ **Cockpit camera** — fourth camera mode, cycled with C: hood / cockpit. Camera rides
   just above the roof at the driver's side, looking forward along the car's heading with a
   little pitch from the mouse; FOV widens with speed (72 base + up to 13 at speed + 9.5 on
   nitro). The car models have no interior, so a camera at driver eye height sits inside the
   body shell and renders its back faces — measured: at y = 1.16 the frame was almost entirely
   car interior. The car is 1.32 m tall, so 1.44 m clears it and still shows the nose below.
   Evidence: `reports/screenshots/T2-2-hoodcam2.png`.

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

### T3-1 · Missions, story and economy (old P10) — **IN PROGRESS**
**Why:** there was exactly one hardcoded objective ("get to the stage") and no structure for
anything else.

**Done:**
1. ✅ **Mission framework** (`js/vi-missions.js`) — missions made of ordered steps, each with
   a type, a completion test and a HUD line, plus rewards, retries and save/load
   (`snapshot()` / `restore()`). Step types: `reach`, `deliver` (must be driving), `kill`
   (civ or cop), `survive`, `steal` (carjack). Four missions ship: stage, expressway (2
   steps), heat (kill 2 cops then survive 25 s), wheels (carjack then deliver).
2. ✅ **HUD integration** — new `__viHud.setMission()` hook so the framework drives the
   objective line, step counter and live GPS distance instead of fighting the HUD for it.
3. ✅ **World objective beacons** — a vertical light column plus a rotating ground ring at
   every step with coordinates (2 draw calls), pulsing and spinning so it reads as a live
   objective rather than scenery.
4. ✅ **Fail states** — the mission fails on player death (`S.hp <= 0`) or an expired
   per-mission time limit, with a "mission failed" banner.
5. ✅ **Save integration** — `vi-save.js` records `__viMissions.snapshot()` and restores it,
   so mission progress, current step and the completed list survive save/load.

**Remaining:**
6. **Cutscenes** — camera rails, DOF, subtitles, voice lines.
7. **Story arc** for Jason and Lucia tied to the YEN NEETHI event programme.
8. **Economy** — shops, clothing, car customisation, property, phone apps.
9. **Mission select UI** in the pause menu.
10. **More missions** — ✅ ten now ship (was four). The six added route the player through the
    T1-2 world art so it gets visited rather than only seen from the street: `boardwalk`
    (Ferris wheel → marina), `causeway` (causeway ramp → stage), `portheist` (carjack →
    deliver to the Port of Vice), `sweep` (kill 3 officers → stage), `longhaul` (Westside →
    East Bay) and `standoff` (survive 40 s → stage). All use the existing step types, so no
    framework changes were needed. Verified end to end by driving the API: starting
    `boardwalk` put the HUD on "Reach the Ferris wheel · 1/2", teleporting to (-85, 300)
    advanced it to "Reach the marina · 2/2", teleporting to (150, 350) completed it.
    Evidence: `reports/screenshots/missions-hud.png`.
    Still to do: a connecting story arc, and cutscenes.

**Gate:** three complete missions playable start to finish with save/load.

---

### T3-2 · Audio (old P11) — **IN PROGRESS**
**Why:** only the engine synth, sirens and weapon SFX existed. No district ambience, no
foley, no score.

**Done:**
1. ✅ **District ambience** (`js/vi-audio.js`) — six beds (beach surf, marina lapping water,
   uptown park, westside residential, east bay traffic, downtown city hum), each a looping
   noise source through its own filter and gain with a slow LFO so it never sounds like
   static. Crossfades as the player moves between districts. Occasional one-shots: gull cries
   on the beach, boat/truck horns at the marina and east bay, birdsong uptown, distant car
   horns downtown. All synthesised from the shared noise buffer — no audio assets.
2. ✅ **Surface-aware footsteps** — the game fired one generic step for every surface. Now
   detects sand (past z=290), pavement (`gY > 0.1`), grass (inside a `VI_MAPX` lawn rect) and
   asphalt, and synthesises a distinct step for each (band-passed noise transient + low thud,
   per-surface frequency/volume/duration, louder and faster when running). Takes over
   `SFX.step` once audio is live.
3. ✅ **Reverb zones** — procedurally generated impulse response on a send bus with a
   per-district wet level: downtown 0.26 (enclosed street canyon), east bay 0.20, uptown
   0.12, marina/westside 0.10, beach 0.05 (open).

**Remaining:**
4. ✅ **Radio** — already implemented in `js/vice-gta.js`: five procedural stations
   (FLASH FM 26, VICE BEACH FM, WAVE 103, PARADISE BEACH RADIO, TRAP CITY 808) plus RADIO OFF,
   each with its own BPM, chord progression, drum pattern and lead timbre, synthesised live
   from oscillators and the shared noise buffer — no audio assets. Tuned with Q / `,` / `.` /
   mouse wheel, with a station banner and track title. Still missing: DJ voice and adverts.
5. ✅ **Dynamic mission score** — `js/vi-score.js`: three layers (pad / pulse / tension) on
   separate gains, crossfaded from live state. PAD is always on; PULSE fades in with movement
   speed; TENSION fades in with wanted heat and during missions. Four-bar D-minor progression
   at 84 BPM, synthesised from oscillators, scheduled with a 100 ms look-ahead so timing does
   not depend on frame rate. Yields to the radio while driving. Verified: heat 3 ramps the
   tension layer to 0.70.
6. ✅ **Master bus** — `installMasterBus()` in `game.html` runs when the AudioContext is
   created and redefines `ctx.destination` to return the bus input, so all fifteen existing
   `connect(a.destination)` call sites route through it without being edited. Chain is
   glue compressor → soft clipper (4x) → hard clamp → analyser. Chrome's
   `DynamicsCompressorNode` is not a limiter (measured: −21 dB reduction reported while
   still emitting +5 dBFS), so the ceiling is enforced by two WaveShapers. Measured ceiling
   −1.31 dBFS under 24/48/96-oscillator overloads; normal material passes untouched.
   `__viMaster.getPeakDb()` exposes the meter.
7. ✅ **Clothing rustle, door and vehicle interaction foley** — five sounds added to the SFX
   bank (now 19), all synthesised from the shared noise buffer: `rustle` (band-passed noise
   with no tonal component so it sits under the footstep; brighter and louder when running),
   `doorHandle` (mechanical click before the hinge), `seat` (soft thump + foam settle on
   entry), `gearShift` (two clicks on drive/reverse flip) and `handbrake` (ratchet, rising
   edge only so holding Space does not machine-gun it). Verified each produces audio between
   −14.1 and −17.5 dBFS on the master bus.

**Gate:** blind listening review of each district; no clipping; master bus under −1 dBTP.
→ The clipping half is now measured and met. The blind listening review is still open.

---

## 7. TIER 4 — Ship

### T4-1 · Accessibility and input (old P13) — **IN PROGRESS**
Quality presets (Low/Medium/High/Ultra) wired to shadows, post, crowd density and draw
distance; gamepad support with remapping; subtitle size, colour-blind-safe HUD, motion-blur
and camera-shake toggles, hold-vs-toggle options.

**Done:**
1. ✅ **Quality presets** — `vi-perf.js` PRESETS (ultra / high / balanced / performance) drive
   shadows (size, cadence, frustum span), post mode, crowd density, draw distance and SSAO,
   resolved from a boot-time GPU + CPU probe.
2. ✅ **Gamepad support** (`js/vi-input.js`) — polls the Gamepad API and drives the existing
   input surfaces: left stick → `touchInput` analog movement, right stick → synthetic
   `mousemove` look, buttons → the `keys` map, triggers → `S.fire`.
3. ✅ **Colour-blind HUD palettes** — deuteranopia / protanopia / tritanopia via a targeted
   hue-rotate on the HUD layer only (the 3D scene is untouched).
4. ✅ **Reduce-motion switch** — sets `window.__viReduceMotion` for the camera-shake and
   FOV-kick code. Both toggles persist in `localStorage`.

**Remaining:**
5. ✅ **Button remapping UI** — new "Key bindings" pane reached from Settings, listing 12
   actions with the physical key currently driving each; clicking a row captures the next
   keypress, plus a "Reset to defaults" row. The game read `KeyboardEvent.code` directly in
   thirteen places, so `KEY_REMAP` translates physical → logical once at the top of the
   keydown/keyup handlers rather than rewriting every call site. `__viKeyRemap.bind()`
   disables both any other key bound to that action and the action's default key, so an
   action never has two live bindings; binding back to the default clears the override.
   Persisted in localStorage under `vi-keymap`.
   Two bugs found: `stopPropagation` does not stop other listeners on the same target, so the
   rebind keypress leaked through to the game (needs `stopImmediatePropagation`); and the
   `.vi-keys` rows had no flex rules so labels and key names ran together.
   Evidence: `reports/screenshots/T4-1-keybindings2.png`.
6. ✅ **Subtitle size** control — normal / large / xl, applied as a `--vi-sub-scale` CSS custom
   property on the HUD root so the subtitle element's own rule still owns the layout.
7. **Motion-blur toggle** (once motion blur exists).
8. ✅ **Accessibility toggles wired into the settings menu** — colour-blind mode (off /
   deuteranopia / protanopia / tritanopia) and reduce-motion are now settings rows instead of
   console-only API. One ordering bug found and fixed: `vi-hud.js` loads before `vi-input.js`,
   so calling `__viInput.setColourBlind` from `applySet()` silently did nothing while the
   pure-CSS subtitle size worked — a half-working state that is easy to ship. Now retries until
   `__viInput` exists.
   Verified: subtitle xl → 27.2px computed; deuteranopia → HUD filter
   `hue-rotate(-18deg) saturate(1.15)`; reduce motion → `window.__viReduceMotion` true;
   settings menu shows 16 rows. Evidence: `reports/screenshots/T4-1-settings.png`.

**Gate:** `tools/eyes.mjs --mobile` captures a clean HUD; 30 FPS on a mid-range phone at Low.

### T4-2 · Release (old P14) — **M**
CI running the phase suites on every change (fail on console errors, blank frames, draw-call
regressions); legal sweep signed off; asset licence file in the repo; build step (minify,
hash, compress); CDN deployment; service worker.

**Done:**
1. ✅ **Production deployment** — the repo had drifted 54 commits ahead of `origin` while the
   live server sat on `00940e9`, so none of Phases 40-50 were reachable. Pushed
   `00940e9..30d4da3`, pulled on `backserv` into `/var/www/yen-neethi-26`, `nginx -t` passed,
   reloaded. Verified over HTTPS that `/game.html`, the new JS modules and the new `.glb`
   assets all return 200, then loaded the deployed build in a real browser and read its live
   state: 10/10 landmarks, 466 street instances, master audio bus present, 244 draw calls,
   0 console errors, 133 fps. Evidence: `reports/screenshots/live-production.png`.
   Pipeline: push to `github.com/cyberkunju/yenneethi` → `ssh backserv` git pull → nginx.

**Remaining:** legal sweep sign-off, licence file.

**Gate:** green CI run and a signed-off legal checklist.
→ Deployment is live; CI is green; the production build is live.

3. ✅ **CI release gate** — `tools/ci-verify.mjs` is self-contained: it starts its own static
   server on an ephemeral port, boots the game in headless Chromium, and fails on console
   errors, page errors, failed requests, a blank/NaN frame, or draw-call / triangle budget
   overruns. Writes `reports/ci/ci-frame.png` and `ci-report.json` as evidence.
   `.github/workflows/ci.yml` runs it on push to main, on PRs and on demand, and uploads the
   evidence as an artifact. **Green on GitHub: 7/7 checks.**
   Two things had to be worked around: (a) reading the WebGL canvas back with `drawImage`
   returns nothing without `preserveDrawingBuffer`, so the frame check decodes the actual
   screenshot with pngjs; (b) a GitHub runner has no GPU, so WebGL falls back to SwiftShader
   and the scene legitimately reports 0 draw calls at ~20 fps — the gate now detects a
   software renderer and downgrades the frame checks to informational instead of failing on
   something the runner cannot do. The error and request checks still run either way.

4. ✅ **Production build** — `tools/build.mjs` minifies every `.js` with terser and every
   `.css`, copies assets as-is, and rewrites all 24 `?v=` tokens in `game.html` to a content
   hash of the file they point at, so a deploy can never serve a stale mix of old and new
   files. It skips already-minified and vendor files (terser re-minifying `three.min.js` made
   it 5 KB *larger*) and does **not** mangle top-level names — these are classic scripts that
   share globals through `window` and read each other's top-level `let`/`const` bindings as
   bare identifiers.
   `tools/deploy.mjs` builds, pulls on the server, streams `dist/` over ssh, extracts into a
   staging directory and renames it over the live one (atomic swap), then reloads nginx.
   nginx root moved to `/var/www/yen-neethi-26/dist`; `dist/` is gitignored.
   Measured: code 1.37 MB → 1.01 MB (26.4% smaller), gzip 7.7% smaller than raw, build 9.6 s.
   Live `vi-hud.js` 68 KB → 47 KB. Verified live after the swap: boots, 89 fps, 259 draw
   calls, 773k triangles, 10 missions, crowd + key remap + birds present, 0 console errors.
   Evidence: `reports/screenshots/T4-2-dist-build.png`.

2. ✅ **Service worker** — `sw.js`, registered from `game.html` after `load` so it never
   competes with first paint. HTML is network-first with a cache fallback (a new deploy is
   picked up on the next load, and offline still works from the last good copy); JS/CSS/GLB/
   textures/fonts are cache-first, which is safe because every asset URL already carries a
   manual `?v=NNx` cache-buster. Cross-origin and the backend API are never touched. Skipped
   on localhost so it cannot get in the way of iterating.
   Measured on the live site, second visit: **120 of 122 resources served from cache, 0 KB
   network transfer, 108 entries / 26.6 MB cached**, page controlled by the SW, 0 console
   errors, game boots and plays normally.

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
