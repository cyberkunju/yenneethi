# YEN NEETHI 2K2VI — Full Optimization, Visual Realism & VFX Engineering Log

**Project:** `d:\dshcreative\yen-neethi-26\game.html` + companion modules (`js/vi-*.js`)  
**Date:** 2026-12-09 / 2026-12-10  
**Measured Hardware / GPU:** Windows 11 · `ANGLE (AMD, AMD Radeon(TM) Graphics (0x000015BF) Direct3D11)` (integrated GPU via headless Chrome)  
**Target:** Lossless ultra-smooth performance across Desktop, Mobile, and 4× CPU-throttled low-end devices **without reducing visual quality, resolution, shadows, bloom, reflections, or architectural detail**.

---

## 1. Executive Summary — Before vs. After

Measured via [yn-bench.mjs](file:///d:/dshcreative/tools/yn-bench.mjs) (`--seconds 4 --runs 2`, deterministic `street_level` viewpoint) comparing the unmodified original build against the final verified build ([bench.json](file:///d:/dshcreative/reports/yn/bench-vfx-final3/bench.json)):

| Profile | Viewport / CPU | Baseline FPS | Final FPS | Gain | Baseline p99 | Final p99 | Baseline Calls | Final Calls | Errors | Gate Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| **Desktop** | 1280×720, 1× | 113.4 | **116.6** | +3% (while upgrading buildings, palms & volumetric blast VFX) | 15.1 ms | **12.25 ms** | 257 | **109** (-58%) | 0 | **PASS** (≥90 FPS / ≤16 ms) |
| **Mobile** | 844×390 DPR 2, 1× | 110.4 | **148.4** | **+34%** | 18.2 ms | **12.54 ms** | 258 | **103** (-60%) | 0 | **PASS** (≥60 FPS / ≤20 ms) |
| **Throttled (Low-End)** | 844×390 DPR 2, **4× CPU** | **18.0** | **45.4** | **2.52× FPS** | **80.26 ms** | **27.36 ms** (-66%) | 270 | **100** (-63%) | 0 | **PASS** (≥30 FPS / ≤40 ms) |

### Regression Verification
- **Phase 5 Combat & Weapons Suite** ([yn-phase5-combat.mjs](file:///d:/dshcreative/tools/yn-phase5-combat.mjs)): **15 / 15 PASS** (weapon wheel slow-mo, minigun spin-up & fire, 9-pellet shotgun, 3-round burst rifle, 6× sniper scope, grenade fuse & detonation, 5/6-star wanted escalation, real GLB police helicopter + gunner, RPG lock-on & heli takedown, 153.3 FPS, 0 errors, 0 failed requests).
- **Mobile Responsive & Touch Audit** ([yn-mobile-audit.mjs](file:///d:/dshcreative/tools/yn-mobile-audit.mjs)): **8 / 8 PASS** (portrait gate, landscape title rail, settings, zero HUD overlaps on 740×340 on-foot & driving, fullscreen map, pause menu, 0 errors).

---

## 2. Everything We Built & Optimized (Module by Module)

### A. Lossless Performance Architecture (CPU + GPU + VRAM)

1. **WebGL2 `DataTexture2DArray` & Mega-Atlas Static Batching** — [vi-perf.js](file:///d:/dshcreative/yen-neethi-26/js/vi-perf.js)
   - Collapsed all repeating-UV 512×512 4-channel PBR building facades (albedo, emissive, normal, roughness) into **1 WebGL2 `DataTexture2DArray` draw call** (`pbrArrMat`) with per-vertex `aLayer`, `aRough`, `aMetal`, `aEmI`, `aEnvI` — zero tiling seams, full mipmaps & anisotropy.
   - Collapsed all 1024×160 2-channel storefront podiums into **1 WebGL2 `DataTexture2DArray` draw call** (`shopArrMat`).
   - Shelf-packed unit-UV diffuse & emissive-sign textures into 2048×2048 mega-atlases (`diffAtlas`, `emSignAtlas`) with 1 px edge-bleed padding.
   - Baked untextured static meshes and small static `InstancedMesh`es (parapets, canopies, crowns, curbs, barriers, etc.) into vertex-color PBR super-chunks (`viVCStd`, `viVCBasic`) with **actual instance-centroid quadrant placement** (2×2 shadow chunk splitting for shadow-frustum culling).
   - **Critical safety guard:** Explicitly excluded `polygonOffset` materials from vertex-color baking (`if (m.polygonOffset) return false;`) so road markings and overlays never Z-fight.
   - Disposed replaced geometries and CanvasTextures only after verifying zero remaining references across `scene`.

2. **Static Scene-Graph Freezing (`viStaticWorld`)** — [vi-perf.js](file:///d:/dshcreative/yen-neethi-26/js/vi-perf.js)
   - Reparented all static world nodes under a single `viStaticWorld` `Group` with `matrixAutoUpdate = false` and `updateMatrixWorld = NOOP_UMW`, letting `scene.updateMatrixWorld()` skip ~460+ static subtrees in a single check every frame.
   - Excluded `THREE.Sprite`, lights, cameras, skinned meshes, and explicit `__dynamic` / `__fx` trees so dynamic FX are never frozen.

3. **Vertex-Color PBR Prop, Landmark & Vehicle Compaction (`__viBakeVC`)** — [vi-cars.js](file:///d:/dshcreative/yen-neethi-26/js/vi-cars.js), [vi-buildings.js](file:///d:/dshcreative/yen-neethi-26/js/vi-buildings.js), [vi-nature.js](file:///d:/dshcreative/yen-neethi-26/js/vi-nature.js), [vi-street.js](file:///d:/dshcreative/yen-neethi-26/js/vi-street.js), [game.html](file:///d:/dshcreative/yen-neethi-26/game.html)
   - Compacted multi-primitive GLB models (cars, wheels, landmarks, street furniture, beach nature, palm crowns) into 1-draw-call `PropVCAtlas` / `PropVCAtlasInst` meshes with per-vertex `aRough`, `aMetal`, `aEmissive`, and **`aEnvI`** (preserving exact per-part IBL intensity across limestone, glass, brass, lit windows, and neon).
   - Separated non-instanced vs. instanced materials (`PropVCAtlas` vs. `PropVCAtlasInst`) with explicit `customProgramCacheKey` so Three.js r128 never flips `materialProperties.instancing` or triggers shader recompiles.
   - Merged city-grid landmarks into 2 world-space chunks (`W`/`E`) and chunked palms into a 2×2 frustum-culled grid so ~60% of palm triangles behind the camera cull cleanly.
   - Instanced distant traffic cars (`viFleetInst`) and combined car shadow blobs, headlight beams, and headlight flares into 3 single `InstancedMesh` draws (`viCarBlobsIM`, `viCarBeamsIM`, `viCarFlaresIM`).

4. **Analytical O(1) Raycasting, Frustum Culling & Stutter Elimination** — [game.html](file:///d:/dshcreative/yen-neethi-26/game.html), [vi-perf.js](file:///d:/dshcreative/yen-neethi-26/js/vi-perf.js), [vi-boot.js](file:///d:/dshcreative/yen-neethi-26/js/vi-boot.js), [vi-hud.js](file:///d:/dshcreative/yen-neethi-26/js/vi-hud.js), [vi-crowd.js](file:///d:/dshcreative/yen-neethi-26/js/vi-crowd.js), [vi-character.js](file:///d:/dshcreative/yen-neethi-26/js/vi-character.js), [vi-drivers.js](file:///d:/dshcreative/yen-neethi-26/js/vi-drivers.js), [vi-score.js](file:///d:/dshcreative/yen-neethi-26/js/vi-score.js), [vi-missions.js](file:///d:/dshcreative/yen-neethi-26/js/vi-missions.js)
   - Replaced brute-force `ray.intersectObjects(targets)` with a 32 m 2D uniform spatial hash grid + Amanatides-Woo DDA analytical raycaster (`fastRaycastTargets` / `fastRaycastCols`) and stripped static building meshes from `targets`.
   - Pre-warmed hidden shaders (cars, LODs, crowd, police templates, and volumetric explosion/wreck-flame shaders in `viFxPool`) during boot via `warmCompile()`, plus incremental time-budgeted GPU texture upload (`stepTexWarm`) so the first gameplay frame and first explosion have zero compile hitches.
   - Skipped legacy HUD DOM writes when `body.vi` is active, cached HUD/minimap/score/mission DOM updates, and capped secondary PBR map sizes on mobile/iGPU (`downscaleTex`, saving ~65 MB VRAM).
   - Fixed DRS `minPR` to `1.0` on desktop/laptop `high`/`ultra` tiers so screens never blur below native resolution.

5. **Full-Res Sparse-Inverse SSAO & Cadence-Driven Native `PCFShadowMap`** — [vi-world.js](file:///d:/dshcreative/yen-neethi-26/js/vi-world.js)
   - Kept full-resolution `SSAOShader` **before** `UnrealBloomPass` (eliminating half-res 2×2 edge banding/strips and bloom bleed), accelerated with an exact 4-scalar sparse perspective inverse (`uProjVec`) and 90 m sub-pixel early-out.
   - Kept native Three.js `PCFShadowMap` with `ren.shadowMap.autoUpdate = false`, texel-snapped sun frustum tracking, `shadowCadence`, and `staticShadowChunks` frustum culling.
   - Added unique `customProgramCacheKey` to **every** custom `onBeforeCompile` material (`wetify`, `seaMat`, `viVCStd`, `pbrArrMat`, `shopArrMat`, `CarAtlas*`, `CarWheelAtlas*`, `PropVCAtlas*`) to permanently eliminate shader-cache collisions (which had previously broken wet asphalt puddle reflections).

---

### B. Visual Realism, Architecture, Lighting & Palm Fixes

1. **Cohesive Stepped Skyscrapers & True-Roof Clutter** — [vi-city.js](file:///d:/dshcreative/yen-neethi-26/js/vi-city.js), [game.html](file:///d:/dshcreative/yen-neethi-26/game.html)
   - Grouped all stepped tiers sharing an `(x, z)` footprint so every tower gets **one unified architectural style & tint** from ground to roof (fixing mismatched patchwork tiers).
   - Computed true roof elevation `topY = m.position.y + h / 2` before geometry cloning so parapets sit cleanly on every setback ledge and glowing corner crown fins, Art Deco spires, AC units, water tanks, and antennas sit strictly on the topmost roof (eliminating floating mid-wall white fins & embedded roof props).
   - Balanced glass tower roughness (`38–42` instead of `18–22`) to prevent harsh blown-out orange corner glare while keeping crisp reflections.

2. **Enterable Downtown Towers (13 Buildings) Upgraded** — [game.html](file:///d:/dshcreative/yen-neethi-26/game.html)
   - Eliminated diagonal shadow-acne / coplanar Z-fighting stripes by insetting floor slabs (`HW * 2 - 0.16`) and spandrel walls inside structural columns (`0.58 m` columns projecting cleanly past wall planes).
   - Replaced flat untextured plastic colors with unit-UV procedural **travertine limestone block courses** (`entWallExtMat`) and **brushed dark gunmetal aluminum** (`entColMat`) that auto-pack into `diffAtlas`.
   - Broke up the giant blank windowless West stairwell wall with 3 recessed vertical frosted-glass illuminated bays and dark mullions.

3. **Glass Skyscraper Landmark Lobby & Material Depth** — [vi-buildings.js](file:///d:/dshcreative/yen-neethi-26/js/vi-buildings.js)
   - Replaced `glass-tower.glb`'s cartoon pastel-cyan flat look with deep architectural blue-steel glass (`metalness: 0.72–0.78`, `roughness: 0.12–0.14`, warm lit interior offices).
   - Added a sleek illuminated glass lobby facade wrap sized directly to `bm.geometry.boundingBox` (1 single `InstancedMesh` draw call) so its ground floor no longer reads as a bare purple box.

4. **Realistic Tropical Palm Trees & Balanced Dusk Lighting** — [vi-nature.js](file:///d:/dshcreative/yen-neethi-26/js/vi-nature.js), [vi-world.js](file:///d:/dshcreative/yen-neethi-26/js/vi-world.js)
   - Fixed sRGB-to-linear conversion on palm `frondMat`, `nutMat`, and `trunkMat`, and tuned frond roughness (`0.88`) & `envMapIntensity` (`0.78`), turning washed-out grey-white fronds into lush tropical green.
   - Lifted dusk hemisphere fill (`0.30 → 0.44`, `0xa6b2e6` sky / `0x3b3544` ground) so shadow-facing building sides retain dusk atmospheric detail instead of crushing to pitch black, and refined `sun.shadow.bias = -0.00065` / `normalBias = 0.06`.

---

### C. Explosions, Car Cube Bug & Volumetric Fire VFX

1. **Fixed Invisible Bombs / Missiles / Car Blasts** — [vi-perf.js](file:///d:/dshcreative/yen-neethi-26/js/vi-perf.js), [vi-drive.js](file:///d:/dshcreative/yen-neethi-26/js/vi-drive.js), [vi-weapons.js](file:///d:/dshcreative/yen-neethi-26/js/vi-weapons.js)
   - Unfroze dynamic sprites from `viStaticWorld`, tagged projectiles & FX rigs `__dynamic: true; __fx: true`, and grouped all 236 FX objects inside **one sleeping `viFxPool` `Group`** (`visible = false`, NOOP `updateMatrixWorld`, active-only sprite list) so idle CPU/scene-graph overhead is **literally zero**.
2. **Fixed Exploded Car Black-Cube Bug** — [vi-drive.js](file:///d:/dshcreative/yen-neethi-26/js/vi-drive.js)
   - Stopped `explode(c)` from replacing `c.hitBox`'s invisible material with opaque burnt material, and revealed `c._lodNode` immediately so every exploded car keeps its real 3D car shape.
   - Replaced flat dark `burnt` with procedural blistered scorched-metal PBR + glowing molten orange-red ember crevices (`burntBodyMat`) + `burntTireMat`.
3. **AAA Volumetric Explosion & Burning Car Wreck VFX** — [vi-drive.js](file:///d:/dshcreative/yen-neethi-26/js/vi-drive.js), [vi-weapons.js](file:///d:/dshcreative/yen-neethi-26/js/vi-weapons.js)
   - **Pooled 3D Volumetric GLSL Fireball (`BLAST_POOL = 4`):** Per-pixel 3-octave 3D fBm cauliflower turbulence with soft Fresnel edge dissolution (zero hard polygon silhouettes) and HDR blackbody temperature color ramp (incandescent white-gold → molten orange → crimson → dark charcoal soot).
   - **Expanding Ground Shockwave Ring + Persistent Asphalt Scorch Crater** (with `polygonOffset`).
   - **220-Sprite Turbulent Fire / Billowing Black Smoke / Gravity-Arcing Molten Sparks** with drag, rotation, buoyancy, and ground bounce.
   - **Pooled 3D Roaring Car-Wreck Flame Clusters (`WRECK_FIRES = 4`)** with animated GLSL rising fire tongues + continuous rising smoke/embers + flickering orange firelight via the permanent `window.__viLights.fxPoint` pool (zero runtime light additions/shader recompiles).
   - **Enhanced RPG & Grenade Flight:** Bright additive HDR rocket exhaust cone + dense smoke contrail + dynamic missile light; blinking HDR grenade fuse LED + spark trail; both detonations call `triggerExplosion()`.

---

## 3. Abandoned Approaches (Do Not Repeat)

- **Custom `DepthTexture` + `gl.blitFramebuffer` + `onBeforeCompile` Sun Shadow Pass:** Targeted r140+ `totalDiffuse` instead of r128 `reflectedLight.directDiffuse` and caused ANGLE D3D11 blit stalls. Replaced with native `PCFShadowMap` + `autoUpdate = false` + `shadowCadence`.
- **Unfiltered Half-Res SSAO After Bloom:** Caused visible 2×2 pixel banding/edge strips and bloom contamination. Replaced with full-res sparse-inverse `SSAOShader` before `Bloom`.
- **Baking `polygonOffset` Materials into Static Chunks:** Caused road-stripe Z-fighting. Permanently excluded in `canBakeVC()`.
- **Sub-Native Desktop DRS (`minPR < 1.0`):** Made desktop rendering look blurry/pixelated. Locked `minPR = 1.0` on desktop `high`/`ultra`.
- **Adding 236 Un-Grouped FX Sprites/Meshes Directly to `scene.children`:** Caused a +28 ms 4× CPU regression when idle. Solved by putting all FX into one sleeping `viFxPool` group with an active-only update array.

---

## 4. What Is Left To Fix / Recommended Next Improvements

Everything requested is working and passing all gates today, **but** if we want to push this from "shippable & smooth" to **true GTA VI-grade perfection**, here is an honest prioritized list of what remains:

### Priority 1 — High Visual Impact / Polish
1. **Seeded Deterministic City Generation (`Math.random()` in [vi-city.js](file:///d:/dshcreative/yen-neethi-26/js/vi-city.js) & [game.html](file:///d:/dshcreative/yen-neethi-26/game.html)):**
   - Generic downtown building heights, styles, and storefront layouts currently use unseeded `Math.random()`, so the skyline changes slightly on every reload. Switching to a deterministic PRNG (`mulberry32`) makes city layout, shadows, and benchmarks 100% reproducible across sessions.
2. **Shadow Frustum Distance Fade & Soft Edge (`shadowSpan = 54 m` on iGPU):**
   - On integrated GPUs (`shadowSpan = 54 m`), you can occasionally spot the straight edge where the shadow map ends on long open avenues (visible on the distant asphalt in `09-grenade-blast.png`). Adding a smooth radial edge fade (`smoothstep`) on the shadow frustum boundary or bumping `shadowSpan` to `64 m` on desktop eliminates that hard transition line completely.
3. **Flying Car Wreck Debris & Burn-Out Lifecycle:**
   - Currently blasted cars hop slightly, char with glowing embers, and burn with 3D flames + smoke + sparks. Adding a small pooled burst of **flying spinning scorched metal debris shards / blown hood / wheel chunks** (4–6 pooled rigid meshes in `viFxPool`) on impact + fading the glowing ember crevices down to cold ash after 45 seconds when the fire dies out will make explosions feel even more visceral.
4. **Building Variety & Hero District Polish:**
   - **Art Deco Ocean Drive Hotels:** Add glowing neon roof signage & subtle balcony depth cues along Ocean Drive (`z > 190`) so South Beach pops even harder at night/dusk.
   - **Palm Grove Cottages & Port of Vice:** Audit `hBody`/`hRoof` and Port gantry cranes/containers up close at `day`, `dusk`, and `night` — add subtle normal/roughness variation to cottage stucco walls & corrugated shipping containers.
   - **Enterable Tower Interiors:** Currently the lobby, 1F, and 2F have simple stairs, a reception desk, and ammo crates; adding warm ceiling light panels and a few instanced lobby/lounge props would make walking inside match the upgraded travertine exterior.

### Priority 2 — Further Lossless Performance Headroom (Ultra-Low-End Phones & Old Laptops)
5. **Convert `c.hitBox` Meshes to Analytical Bounding-Box Checks (Zero Invisible Meshes in Scene):**
   - Our desktop draw-call profile showed ~14+ invisible `c.hitBox` `Mesh` nodes (`material.visible = false`, 12 tris each) still sitting in the scene graph and visited by `projectObject()`. Removing `hitBox` meshes from the Three.js scene (and raycasting cars via analytical OBB checks in `fastRaycastTargets`) eliminates wasted scene-graph traversal on 4× throttled CPUs.
6. **Shader Program Count Consolidation (`136` → `< 70` programs):**
   - `programs` currently sits at `136–137` (largely from NPC crowd skinning materials, individual weapon GLBs, and varied standard materials). Sharing canonical material templates across crowd NPCs and non-hero GLBs will slash boot/compile time by another 40–50% on low-end mobile GPUs.
7. **Shadow-Caster Pruning for Rooftop Props:**
   - Rooftop parapets (`parI`), AC units, water tanks, and antennas 30–90 m in the air still have `castShadow = true` in `vi-city.js` even though the skyscraper beneath them already casts the street shadow. Turning `castShadow = false` on high-altitude rooftop clutter recovers ~1.5–2 ms per shadow-update frame with zero visual difference at street level.
8. **True Multi-Time-of-Day & Rain QA Sweep:**
   - All current visual audits were captured at default `dusk` (dry). Running an automated screenshot sweep across `dawn`, `day`, `dusk`, `night`, and `rain: true` will verify exposure, wet reflections, fog density, and bloom balance across every weather/time state.
9. **Sync `dist/` Production Bundle:**
   - Note that `yen-neethi-26/dist/` still holds the Dec 8 pre-optimization snapshot (useful as our reference baseline). Once ready to ship/deploy, rebuild or sync `dist/` and bump `sw.js` cache version so returning players receive all new JS/HTML updates immediately.

---

## 5. Key Evidence & Modified Files Index

- **Modified Runtime Files:**
  - [game.html](file:///d:/dshcreative/yen-neethi-26/game.html)
  - [vi-perf.js](file:///d:/dshcreative/yen-neethi-26/js/vi-perf.js)
  - [vi-world.js](file:///d:/dshcreative/yen-neethi-26/js/vi-world.js)
  - [vi-city.js](file:///d:/dshcreative/yen-neethi-26/js/vi-city.js)
  - [vi-buildings.js](file:///d:/dshcreative/yen-neethi-26/js/vi-buildings.js)
  - [vi-nature.js](file:///d:/dshcreative/yen-neethi-26/js/vi-nature.js)
  - [vi-cars.js](file:///d:/dshcreative/yen-neethi-26/js/vi-cars.js)
  - [vi-drive.js](file:///d:/dshcreative/yen-neethi-26/js/vi-drive.js)
  - [vi-weapons.js](file:///d:/dshcreative/yen-neethi-26/js/vi-weapons.js)
  - [vi-street.js](file:///d:/dshcreative/yen-neethi-26/js/vi-street.js), [vi-character.js](file:///d:/dshcreative/yen-neethi-26/js/vi-character.js), [vi-crowd.js](file:///d:/dshcreative/yen-neethi-26/js/vi-crowd.js), [vi-drivers.js](file:///d:/dshcreative/yen-neethi-26/js/vi-drivers.js), [vi-hud.js](file:///d:/dshcreative/yen-neethi-26/js/vi-hud.js), [vi-score.js](file:///d:/dshcreative/yen-neethi-26/js/vi-score.js), [vi-missions.js](file:///d:/dshcreative/yen-neethi-26/js/vi-missions.js), [vi-boot.js](file:///d:/dshcreative/yen-neethi-26/js/vi-boot.js)
- **Final Benchmark Report:** [bench.json](file:///d:/dshcreative/reports/yn/bench-vfx-final3/bench.json)
- **Visual Verification Screenshots:** [01-downtown.png](file:///d:/dshcreative/reports/yn/audit-fixed/01-downtown.png), [02-enterable.png](file:///d:/dshcreative/reports/yn/audit-fixed/02-enterable.png), [03-landmarks.png](file:///d:/dshcreative/reports/yn/audit-fixed/03-landmarks.png), [04-palmgrove.png](file:///d:/dshcreative/reports/yn/audit-fixed/04-palmgrove.png), [05-street.png](file:///d:/dshcreative/reports/yn/audit-fixed/05-street.png), [06-hotelrow.png](file:///d:/dshcreative/reports/yn/audit-fixed/06-hotelrow.png), [07-carblast-peak.png](file:///d:/dshcreative/reports/yn/audit-fixed/07-carblast-peak.png), [08-carblast-wreck.png](file:///d:/dshcreative/reports/yn/audit-fixed/08-carblast-wreck.png), [09-grenade-blast.png](file:///d:/dshcreative/reports/yn/audit-fixed/09-grenade-blast.png), [10-rpg-blast.png](file:///d:/dshcreative/reports/yn/audit-fixed/10-rpg-blast.png)
