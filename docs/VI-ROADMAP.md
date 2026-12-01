# YEN NEETHI 2K2VI · `game.html` — Build Status, Known Issues and Full Roadmap

Last updated after verification runs `p2-06`, `tour-06` and `c-07`.
This document is the single source of truth for what the open-world game does today, what is broken
or below target, and what is left to build, in order, to reach a GTA VI–class experience in the browser.

- Run it: `node tools/serve.mjs --root yen-neethi-26 --port 8884` from `d:\dshcreative`, then open
  `http://127.0.0.1:8884/game.html`.
- Rollback: the workspace is not a git repo. `yen-neethi-26/game.html.bak-phase2` is the pre-physics
  copy of `game.html`. Every feature module can also be switched off at runtime with
  `?vi-off=city,char,police,drive` (any comma-separated subset).

---

## 0. How to read this document

| Term | Meaning |
| --- | --- |
| **Done** | Coded, wired into `game.html`, and seen working in a captured screenshot or telemetry file. |
| **Partial** | Works, but is visibly below the AAA target. The gap is described. |
| **Todo** | Not started. |
| **Gate** | The measurable condition a phase must meet before it counts as finished. |

Severity in the issues list: **S1** breaks play or is legally risky, **S2** clearly visible quality
problem, **S3** polish.

An honest framing: a browser build on three.js r128 will not match Rockstar's proprietary engine,
data volume or art team. The roadmap below is written so that each phase moves the game measurably
closer anyway, and every phase has a gate that a test tool can check.

---

## 1. Architecture (as built)

`game.html` holds the original inline game: scene, player, cars, traffic, weapons, missions, minimap.
Feature layers are separate scripts that load after it, share its globals (`scene`, `cam`, `S`, `pl`,
`allCars`, `traffic`, `cols`, `bldRects`, `heroCar`, `ac`, …) and chain the per-frame hook
`window.__viceTick(dt, tm)`.

| Order | File | Lines | Owns |
| --- | --- | --- | --- |
| 0 | `game.html` | 4,865 | Core game loop, player controller, arcade car fallback, traffic, weapons, missions, radar |
| 1 | `js/vice-gta.js` | 300 | Phone notifications, radio stations (synth), money/pay feed, vehicle name card |
| 2 | `js/vi-world.js` | 385 | Composer: MSAA → UnrealBloom → ACES + colour grade, fog, Poly Haven PBR props, title-screen lighting |
| 3 | `js/vi-city.js` | 601 | Districts beyond the core grid, road network, facades, shop signs, district names, `window.VI_MAPX` |
| 4 | `js/vi-hud.js` | 724 | HUD, menus, minimap/GPS, full map, wanted stars, settings (`localStorage['vi-settings']`) |
| 5 | `js/vi-drive.js` | 482 | Vehicle dynamics, collisions, damage, particles, engine audio (`window.__viDrive`) |
| 6 | `js/vi-police.js` | 660 | Wanted system, cop AI, officers, helicopter, roadblocks, sirens, WASTED/BUSTED (`window.__viPolice`) |
| 7 | `js/vi-character.js` | 203 | Skinned Lucia/Jason, retargeted locomotion, IK hands, seated pose (`window.__viChar`) |

Libraries: three.js **r128** (legacy non-module build in `assets/vendor/three/`), its `GLTFLoader`,
`DRACOLoader`, `EffectComposer` and `UnrealBloomPass`. No physics library: vehicle and character
physics are hand-written.

---

## 2. Phase status overview

| Phase | Scope | Status |
| --- | --- | --- |
| P0 | UI/UX, HUD, menus, fonts, hero car paint, graphics pipeline | Done |
| P1 | Map expansion, districts, buildings, roads, map data | Done (art quality partial) |
| P2 | Vehicle physics, collisions, damage | Done (visual damage partial) |
| P3 | Police and wanted system | Done (AI depth partial) |
| P4 | Realistic skinned character | Partial (placeholder models) |
| P5 | World art pass: hero buildings, props, foliage, water | Todo |
| P6 | Lighting and rendering upgrade | Todo |
| P7 | Pedestrians and living city | Todo |
| P8 | Vehicles: fleet, interiors, traffic AI | Todo |
| P9 | Combat, weapons, melee, cover | Todo |
| P10 | Missions, story, cutscenes, economy | Todo |
| P11 | Audio: score, radio, foley, ambience | Todo |
| P12 | Performance and streaming | Todo (critical, see §5) |
| P13 | Mobile, accessibility, input | Todo |
| P14 | Release: QA automation, legal, deployment | Todo |

---

## 3. What is done, phase by phase

### P0 · UI/UX and graphics foundation (done)
- Self-hosted fonts via @fontsource (Inter, Barlow Condensed, Bebas Neue, Oswald, Poppins) in `assets/font/fonts.css`; Pricedown only for big captions.
- `vi-hud.js` / `vi-hud.css`: health/armour/stamina bars, money with pay feed, minimap with GPS route
  and turn-by-turn card, full map (M) with layers, district/street card, 6-star wanted display with
  an evasion flash, pause menu (Resume, Map, Game, Help, Photo Studio, Settings), help screen with every
  control, settings persisted in `localStorage['vi-settings']`.
- Hero car: Rosso Corsa `0xc8070d` clearcoat paint. Public traffic uses 12 non-red paints.
- Reflections: painted sunset equirect → PMREM (`CAR_ENV`) on car paint and glass.
- `vi-world.js`: MSAA render target, UnrealBloom (strength 0.62, radius 0.62, threshold 0.88), fitted ACES
  plus a violet/teal-to-peach grade, exposure 1.22, `FogExp2(0x4e4a62, 0.0027)`, Poly Haven CC0 props
  (street lamp, barrier, hydrant, bench, shrub, fern).
- Removed the old CSS `filter` on `#gl` that washed out the frame.

### P1 · Map and buildings (done, art partial)
- World bounds `VB = { x0: -606, x1: 606, z0: -606, z1: 344 }` (about 1.2 km × 0.95 km).
- Districts: Downtown Coast grid, South Beach + YEN NEETHI stage, Palm Grove (west, low-rise houses),
  Coastal Expressway / US-26 (east, divided boulevard with barriers), Port of Vice (containers, cranes),
  Bayfront Park (lake, Ferris wheel).
- Facade restyle, shop fronts with neon signage, hotel towers, road network, lane markings, dashes.
- `window.VI_MAPX` feeds lawn, water, apron, roads, building footprints and labels to the minimap and map.
- Fixed this cycle: centre-line dashes inheriting curb scale (20–100 m yellow slabs); headlight intensity
  4.2 → 2.6; `/favicon.ico` 404s (inline SVG favicon); tour spawn points.

### P2 · Vehicle physics (done)
`js/vi-drive.js`, called from `game.html` through `window.__viDrive.step(...)`:
- Fixed 120 Hz integrator, dynamic bicycle model, Pacejka-style tyre curve `sin(C·atan(B·α))`,
  friction circle, longitudinal load transfer, aero drag and downforce.
- Rear-wheel drive with a torque curve, 6-speed automatic with shift time, ABS, traction control,
  handbrake (rear grip × 0.48), nitro × 1.42, counter-steer assist (setting), low-speed blend to a
  kinematic model so parking is clean.
- Sprung body: a `viRig` group inserted under each car pitches and rolls on springs; wheels steer and spin.
- Collisions: 3 circles per car against wall rectangles and against other cars, with restitution 0.18,
  tangential friction and yaw impulse. Hitting traffic turns it into a physics wreck.
- Damage: health per car, vertex deformation near the impact point, smoke at < 45 % health, fire at
  < 8 %, explosion with blast damage, burnt material.
- Particles: pooled sprite system (120). This cycle: each sprite now fades out instead of popping, and
  tyre smoke uses soft sprites instead of the old box particles.
- Audio: synthesized V12 (4 oscillators + waveshaper + filtered noise), tyre squeal, crash sounds.
  This cycle: audio waits for a user gesture, so there are no autoplay console errors.

Measured in `reports/yn/p2-06/phase2.json` (hero spec):

| Test | Result |
| --- | --- |
| Launch | 0 → 100 km/h in about 4.5 s, 137 km/h at 7 s, upshifts at ~7,300 rpm (1→2 at 80 km/h, 2→3 at 118 km/h) |
| Braking | 147 → 67 km/h in 2.0 s ≈ 11.1 m/s² (1.13 g) with ABS |
| Cornering at 86 km/h | 25° body slip, 4.3° body roll |
| Handbrake turn | slip climbs 27° → 56° in 0.3 s (trace from `tools/yn-drift-dbg.mjs`) |
| Wall hit at 90 km/h | health 939 → 654, mesh deformed, 16 km/h residual |

### P3 · Police (done, AI partial)
`js/vi-police.js` (force name: NEON COAST PD / NCPD):
- Heat sources: shots near police, ramming or shooting police, killing officers, explosions.
- Line of sight: cruisers 75 m, officers 55 m, helicopter 40 m. Losing sight starts evasion: a search
  circle of radius `70 + heat·28` m on the radar; stars clear after `10 + heat·3` s out of sight.
- Units per star level: 0, 2, 3, 4, 5, 6, 7 cruisers. Cruisers use the same physics as the player,
  route along the road grid or pursue directly, and reverse when stuck.
- Officers (`swat.glb`) deploy within 16 m when the player is slow, shoot from 2 stars, and arrest by
  holding the player for 2.6 s.
- 3+ stars: helicopter with searchlight. 4+ stars: roadblocks ahead.
- Sirens with doppler and stereo pan, dispatch subtitles with live street names.
- WASTED / BUSTED screen, hospital or station respawn, fees (500, or 750 + 250 × heat).
- Bullets damage cars (wraps `shoot`).

Measured (`p2-06`): at 3 stars, 2 → 4 cruisers within 7.5 s, nearest closes from 127 m to 31 m in 12.5 s,
helicopter present, seen/evading toggles correctly, respawn resets hp 100 and heat 0.

### P4 · Character (partial)
`js/vi-character.js`:
- Skinned Lucia (from three.js "Michelle") attached to the player; procedural rig still drives
  gameplay but its meshes are hidden. Scaled to 1.69 m. J switches Lucia / Jason, B plays a dance.
- Idle / walk / run blend with stride-matched speed (walk 1.45 m/s, run 3.9 m/s), retargeted from
  Xbot clips with rest-relative quaternions (in-place, no root motion).
- Spine twist toward the aim direction, two-bone IK puts both hands on the weapon grips (or the
  magazine while reloading), seated pose with hands IK'd to the steering wheel.
- Gap: the models are stylised placeholders, not photoreal. See §4 issue I-01.

---

## 4. Current known issues

| ID | Sev | Area | Issue | Evidence | Fix |
| --- | --- | --- | --- | --- | --- |
| I-01 | S2 | Character | Lucia/Jason use three.js example models (Michelle, Xbot clips). They read as stylised, with cartoon proportions, flat materials and no facial rig. | `reports/yn/p2-03/p01-foot-idle.png` | P4b: photoreal character (Mixamo/Character Creator/MetaHuman-exported, or Hyper3D with approval), 4K skin/cloth PBR, facial blendshapes. |
| I-02 | S1 | Performance | 1,997 draw calls and 1.28 M triangles in the downtown view; render CPU 22 ms per frame. Our own gate is ≤ 150 calls. Cars alone are 587 calls (73 cars). | `tools/yn-prof.mjs` output | P12: merge static geometry per district, instance cars and props, LODs, impostors. |
| I-03 | S2 | Performance | Headless FPS on this laptop varies from 17 to 70 for the same scene, so single readings are unreliable. District tour averages: stage 119, ocean-drive 87, palm-grove 132, expressway 92, port 68, bayfront 125, downtown 72. | `reports/yn/tour-06/` | Measure on a headed browser with the RTX 4060 forced; average 3 runs; add a CI threshold with tolerance. |
| I-04 | S1 | Legal | The hero car is a Ferrari model with visible prancing-horse badge, and in-game text names "Ferrari 599" in the vehicle card, map layer, crew panel, police dispatch and news feed. Ferrari is a trademark. | `p2-06/p04-drive-fast.png` | Decide with the client. For a public site: remove badges from the GLB in Blender, rename to a fictional marque. |
| I-05 | S1 | Legal | The pause-menu "VI" mark uses an outlined pink-to-orange gradient close to the GTA VI logo treatment. | `reports/yn/c-07/06-help.png` | Replace with a YEN NEETHI mark. |
| I-06 | S2 | Legal | Pricedown is a commercial-looking display font tied to GTA branding. Its licence file is not in the repo. | `assets/font/`, `vice-gta.js` | Confirm the Typodermic licence covers web embedding, or swap it for an open display font. |
| I-07 | S2 | World | Crowds at the stage are cylinder stand-ins. | tour `stage.png` | P7 instanced skinned pedestrians. |
| I-08 | S2 | World | Bayfront lawn colour reads too saturated/flat; no grass blades or variation. | tour `bayfront.png` | P5 grass material + scattered foliage instances. |
| I-09 | S2 | World | Palm Grove houses and port containers are plain boxes with tiling textures; no roofs detail, windows depth, or wear. | tour `palm-grove.png`, `port.png` | P5 modular kits from Blender with trim sheets. |
| I-10 | S2 | World | Palm fronds render as black, spiky alpha cards, especially against bright sky and through the scope. | `p2-03/p03-foot-aim.png` | Alpha-to-coverage or alpha-test with correct lighting, translucency, a proper palm mesh. |
| I-11 | S3 | World | "Vice Marina" is the sector name for the grid south of z = 110, but there is no marina there. | `tour-06/downtown.png` | Rename the sector or build the marina (P5). |
| I-12 | S3 | World | The expressway carriageway is only about 24 m wide between barriers; high-speed slides hit the barrier quickly. | `tools/yn-drift-dbg.mjs` trace | Widen to 3+3 lanes with hard shoulders when the road network is rebuilt (P5). |
| I-13 | S2 | Vehicles | Crash damage deforms vertices but there are no detached parts (bumpers, doors, glass shatter) and no wheel damage. | `p2-06/p07-crash-damage.png` | P8 part-based damage. |
| I-14 | S2 | Vehicles | Skid marks are short dark quads and look blocky up close. | `p2-06/p06-handbrake-drift.png` | Continuous ribbon decals with fade. |
| I-15 | S2 | Vehicles | All cars share one GLB (Ferrari) in different paints; no sedans, trucks, bikes, boats. | any traffic shot | P8 fleet. |
| I-16 | S3 | Vehicles | A head-on barrier hit takes the car from ~90 to ~0 km/h in one step with little bounce. Physically plausible for concrete but feels abrupt. | drift trace | Tune restitution per surface, add brief camera recoil. |
| I-17 | S2 | Police | Cops do not use proper lane following, overtaking, PIT manoeuvres or boxing-in; route is grid-snap then direct pursuit. | `p2-06/phase2.json` | P3b pursuit AI. |
| I-18 | S3 | Police | The helicopter flies at 49 m and is rarely in frame from the chase camera. | `p2-06/p10-heli.png` | Lower altitude to 30–35 m in tight streets, add rotor wash on the ground. |
| I-19 | S2 | Character | No root motion, no turn-in-place, no foot IK on slopes/curbs, no stairs animation, no ragdoll on death. | foot shots | P4b. |
| I-20 | S2 | Rendering | No real-time shadows from most buildings onto streets at distance, no SSAO, no screen-space reflections on wet roads. | tour shots | P6. |
| I-21 | S3 | UI | The speedometer/gear readout is easy to miss in third-person. | `p2-06/p04-drive-fast.png` | Larger bottom-right speedo when in a car. |
| I-22 | S3 | Tooling | `yn-phase2.mjs` measures FPS for 90 frames before each screenshot, so the car keeps moving during that time; telemetry is now sampled before the shot. | script | Keep this ordering for any new shot. |

Fixed this cycle (verified in `p2-06`, `tour-06`, `c-07`):
- Camera could dip under the road when looking up, giving a black upper frame. Both chase cameras now
  clamp above ground.
- Street card read "Palm Ave & Palm Ave". Cross streets now come from a separate name list.
- Tyre smoke was opaque white boxes. It is now soft, fading sprites.
- 11 AudioContext autoplay console errors in the tour. Engine and siren audio now wait for a user gesture.
- Visible GTA trademarks renamed: "Burger Shot" → "Burger Bay", "Leonida Bank" → "Neon Coast Bank",
  "Leonida" hotel → "Meridian", "Leonida Expressway" → "Coastal Expressway", "Vice City FM" →
  "Vice Beach FM", "Leonida Nights" → "Neon Coast Nights". Earlier: "Lifeinvader" → "Lumen",
  "Weazel News" → "WAVE 9 News".
- J and B keys added to the Help screen.

---

## 5. Budgets: where we are vs. the gate

Gate values are from `AGENTS.md` §5 (Shippable column). Measurement GPU: RTX 4060 Laptop through ANGLE/D3D11.

| Metric | Gate | Now | Status |
| --- | --- | --- | --- |
| Average FPS 1280×720 | ≥ 50 | 68–132 per district (tour-06) | Pass, noisy |
| 1% low FPS | ≥ 30 | 15–60 depending on shot (p2-06) | Fails in some driving shots |
| Draw calls | ≤ 150 | 1,997 | **Fail** |
| Triangles | ≤ 2.5 M | 1.28 M | Pass |
| Hero prop `.glb` | ≤ 8 MB | 1.6 MB (car), 0.76 MB (Lucia) | Pass |
| Console errors | 0 | 0 (tour-06, c-07, p2-06) | Pass |
| Failed requests | 0 | 0 | Pass |
| Blank captures | 0 | 0 | Pass |

Total model payload: 22.5 MB, of which the Poly Haven props are 14.9 MB of uncompressed JPEG
glTF. Running them through `tools/optimize-asset.mjs` (WebP + Draco) should cut that by more than half.

---

## 6. Roadmap: remaining phases

Each phase lists the work, then the gate. Phases P5–P8 can run in parallel once P12's first pass
(static merge + instancing) lands, because every new asset otherwise worsens I-02.

### P4b · Photoreal characters
1. Source: pick one of
   - Mixamo characters (free, needs the user's Adobe login) for bodies and the full locomotion set;
   - Character Creator / MetaHuman exported to glTF (best quality, heavier licence terms);
   - Hyper3D Rodin via Blender MCP (paid, needs explicit approval) for bespoke Lucia/Jason likenesses.
2. Blender: normalise to 1 unit = 1 m, Y-up, origin at feet; 30–60 k triangles for heroes with LOD1/LOD2;
   2K skin albedo/normal/roughness plus subsurface tint, cloth normal detail, hair cards.
3. Facial: ARKit-style blendshapes for blink, jaw and visemes; idle eye saccades.
4. Animation set: idle variations, walk/jog/sprint, start/stop, turn-in-place 90/180, strafe 8-way for
   aiming, crouch, jump/land, stairs, enter/exit car per side, seated idle, hit reactions, death.
5. Systems: root motion or motion matching (pose search over clip database), foot IK with ground
   raycasts, look-at IK, ragdoll on death (needs physics library, see P9).
6. Outfits and swap system (clothing store hook).

Gate: side-by-side capture of idle, run, aim, enter car, seated drive; no foot sliding above 5 cm per
stride; hands on grips within 2 cm; 60 FPS with both heroes visible.

### P5 · World art pass
1. Modular building kits from Blender: Art-Deco hotels (South Beach), glass towers (Downtown),
   Mediterranean houses (Palm Grove), warehouses (Port). Trim sheets, window parallax/interior mapping,
   rooftop clutter (AC units, water tanks, antennas).
2. Landmarks: YEN NEETHI stage, Ferris wheel, bridge, marina with yachts, lighthouse, hero hotel.
3. Streets: curbs with gutters, crosswalks, manholes, decals (cracks, oil, puddles), traffic signals with
   working phases, signage, bus stops, parking meters, trash, newspaper boxes, palms (proper meshes).
4. Terrain and nature: grass with variation and scattered instanced clumps, beach sand with footprints,
   dunes, mangroves, flowering shrubs.
5. Water: ocean with FFT or Gerstner waves, shoreline foam, depth colour, reflections; lake and canals.
6. Interiors: a handful of enterable shops (convenience store, bar, clothing) and the stage backstage.
7. Fix I-08, I-09, I-10, I-11, I-12.

Gate: each district graded with `photoreal-scorecard` at ≥ 4/5 for Materials and Geometry; no box
buildings within 150 m of a road.

### P6 · Lighting and rendering
1. Time of day: sun/moon path, sky model (Hosek-Wilkie or Preetham), HDRI blend between dawn/day/dusk/night.
2. Weather: rain with wet road shader (darkened albedo, lowered roughness, puddle masks, ripple normals),
   storm lightning, clouds, fog banks.
3. Shadows: cascaded shadow maps (3 cascades) for the sun; contact shadows for cars and characters.
4. Post: SSAO/GTAO, screen-space reflections for wet streets, motion blur (camera + per-object at speed),
   depth of field in cutscenes and Photo Studio, lens flare, film grain, chromatic aberration at the edges.
   Guard each pass against NaN.
5. Lights: clustered/forward+ approach or baked light probes so hundreds of street lights and neon signs
   cost little; emissive signage feeding bloom.
6. Consider a three.js upgrade (r160+) for `PMREMGenerator` improvements, `WebGLRenderer` colour
   management and node materials. This is a large migration (the codebase uses r128 globals).

Gate: day, dusk, night and rain captures for each district; no NaN frames; FPS within 10 % of P5.

### P7 · Pedestrians and living city
1. Instanced skinned pedestrians (GPU skinning with baked animation textures) with 20+ variants.
2. Behaviour: sidewalk navigation mesh, crossings with signals, idle scenarios (phone, bench, beach,
   jogging, dancing at the stage), react to gunfire/cars (flee, cower, call police).
3. Crowd at the stage replacing the cylinders (I-07), with LOD to sprites at distance.
4. Ambient life: birds, dogs, beach volleyball, buskers.

Gate: 150+ visible pedestrians at ≥ 50 FPS; no pedestrian walking through buildings over a 5-minute soak.

### P8 · Vehicles
1. Fleet: 10+ fictional models (sedan, taxi, SUV, pickup, van, bus, sports, motorbike, boat), each with
   LODs, interior, working lights, paint variants. Avoid real marques and badges.
2. Part damage: bumpers, doors, hood detach on hinges; glass shatter; wheel/tyre damage and pops;
   dents baked into normal maps (I-13).
3. Ribbon skid marks (I-14), dust/sand trails, water spray, rain beading on paint.
4. Traffic AI: lane graph, intersections with signals, lane changes, honking, reaction to sirens
   (pull over), accidents.
5. Vehicle audio per model: sampled or granular engine, turbo, backfire, gear whine.
6. First-person/cockpit camera with dashboard.

Gate: traffic soak for 10 minutes without deadlocks; each vehicle class drives with distinct handling
telemetry; badges absent.

### P3b · Police AI depth
1. Lane-aware pursuit, overtaking, PIT, boxing-in, spike strips, rolling roadblocks.
2. Foot units with cover, flanking, radio callouts; K9 at high heat.
3. Helicopter at 30–35 m in streets, rotor downwash, sniper at 5 stars (I-18).
4. Witness system: crimes reported only if seen, with a delay.

Gate: scripted pursuit scenario where the player is boxed in within 60 s at 4 stars.

### P9 · Combat
1. Physics library (Rapier compiled to WASM) for ragdolls, props, and character controller.
2. Weapon wheel, 8+ weapon classes, recoil patterns, bullet decals per surface, impact particles.
3. Cover system, blind fire, melee, take-downs.
4. Health regeneration rules, armour, hospitals.

Gate: firefight scenario with 6 officers at ≥ 50 FPS; ragdolls never explode or tunnel.

### P10 · Missions, story and economy
1. Mission framework: objectives, checkpoints, fail states, retries, mission markers on the map.
2. Story arc for Jason and Lucia tied to the YEN NEETHI event programme; character switching in missions.
3. Cutscene system: camera rails, DOF, subtitles, voice lines.
4. Economy: shops, clothing, car customisation, property, phone apps (Lumen social, WAVE 9 News, maps).
5. Save/load in `localStorage` or IndexedDB.

Gate: three complete missions playable start to finish with save/load.

### P11 · Audio
1. Licensed or original radio music (no Rockstar tracks), DJ voice, adverts written for the fiction.
2. 3D spatial ambience per district (beach waves, port horns, downtown traffic), reverb zones.
3. Foley: footsteps per surface, clothing rustle, door/vehicle interactions.
4. Dynamic mission score.

Gate: blind listening review of each district; no clipping; master bus under −1 dBTP.

### P12 · Performance and streaming (start first, see I-02)
1. Static merge per district chunk (~200 m tiles) into a few materials using atlases/trim sheets.
2. `InstancedMesh` for cars (by model), props, windows, palms, lights.
3. LOD chain and impostors for towers beyond 300 m; frustum + occlusion culling per chunk.
4. Streaming: load district chunks on demand with Draco/WebP/KTX2 assets.
5. Allocation-free render loop (several `new V(...)` per frame remain in `game.html`).
6. Dynamic resolution scaling to hold 60 FPS.

Gate: ≤ 150 draw calls and 1 % low ≥ 45 FPS in every district on the RTX 4060 laptop; ≤ 300 calls on
the AMD iGPU.

### P13 · Mobile, accessibility, input
1. Touch controls (virtual sticks, context buttons), gamepad support with remapping.
2. Quality presets (Low/Medium/High/Ultra) wired to shadows, post, crowd density, draw distance.
3. Subtitles size, colour-blind safe HUD, motion-blur and camera-shake toggles, hold-vs-toggle options.

Gate: `tools/eyes.mjs --mobile` captures clean HUD; 30 FPS on a mid-range phone at Low.

### P14 · Release
1. CI: run `yn-tour`, `yn-game-shot`, `yn-phase2` on every change; fail on console errors, blank frames,
   draw-call regressions.
2. Legal sweep (see §7) and asset licence file in the repo.
3. Build step (minify, hash assets, compress), CDN deployment, service worker for caching.

Gate: green CI run and signed-off legal checklist.

---

## 7. Assets, licences and IP

| Asset | Source | Licence / note |
| --- | --- | --- |
| `assets/models/chars/lucia.glb` | three.js example "Michelle" (Mixamo-rigged), optimised with `tools/optimize-asset.mjs` | Mixamo content is royalty-free for use in projects but should not be redistributed as raw files. Keep only the optimised, embedded copies and credit Adobe Mixamo. |
| `assets/models/chars/swat.glb` | three.js example "Soldier" (Mixamo) | As above. |
| `assets/models/chars/anims.glb` | three.js example "Xbot" with idle/walk/run (Mixamo) | As above. |
| `assets/models/ferrari*.glb`, `vice-car.glb` | User-supplied car model | Provenance and licence not recorded. Contains Ferrari branding (I-04). |
| `assets/models/ph/*` | Poly Haven | CC0. |
| Poly Haven textures used by `vi-world.js` | Poly Haven | CC0. |
| Fonts (Inter, Barlow Condensed, Bebas Neue, Oswald, Poppins) | @fontsource | SIL OFL. |
| Pricedown | Typodermic | Licence not in repo (I-06). |
| three.js r128 + examples | three.js | MIT. |
| Radio music | Synthesized in `vice-gta.js` | Original, no samples. |

IP-avoidance rules (Rockstar / Take-Two and real brands):
- No Rockstar or GTA logos, the "VI" logo treatment (I-05), key art, screenshots, music or voice.
- No GTA in-universe names in player-visible text. Already removed: Lifeinvader, Weazel, Burger Shot,
  Leonida, Vice City FM. Still to review: the word "Vice" in district names (generic English, Miami
  "Vice" usage predates GTA, low risk), and "Wasted"/"Busted" captions (generic words, but the screen
  style mimics GTA; keep our own typography).
- No real car marques or badges on public builds (I-04).
- Code comments that mention GTA are fine; they are not shipped as visible content.

---

## 8. Test tools

All run from `d:\dshcreative` with the server on port 8884. They use headless Chrome through
`playwright-core`.

| Tool | What it does |
| --- | --- |
| `node tools/yn-tour.mjs --out reports/yn/tour-N` | Teleports through all 7 districts, captures each, logs FPS, console errors with location, HTTP ≥ 400. |
| `node tools/yn-game-shot.mjs --out reports/yn/c-N` | Menu, deploy, car, look-around, HUD, map, pause and help captures with FPS and error count. |
| `node tools/yn-phase2.mjs --out reports/yn/p2-N [--only foot,drive,crash,police,fate]` | Character, launch/brake/corner/drift telemetry, crash damage, traffic wreck, police timeline, heli, WASTED + respawn. Writes `phase2.json`. |
| `node tools/yn-prof.mjs` | Draw calls, triangles, geometry counts by type, render CPU ms, GPU string. |
| `node tools/yn-ab.mjs "<js>" ...` | FPS, calls and triangles after each JS snippet (A/B a change). |
| `node tools/yn-off.mjs [sets]` | FPS for each `?vi-off=` module combination. |
| `node tools/yn-probe.mjs '[[x,z],...]'` | Names the mesh under each world point (finds stray geometry). |
| `node tools/yn-drift-dbg.mjs` | Per-100 ms trace of speed, gear, rpm, slip and roll through a handbrake turn. |
| `node tools/yn-console.mjs`, `node tools/yn-rev.mjs` | Console dump; three.js revision. |

Latest evidence:
- `reports/yn/p2-06/` — p01–p11 captures and `phase2.json` (0 errors, 0 failed requests).
- `reports/yn/tour-06/` — 7 district captures (0 errors).
- `reports/yn/c-07/` — UI captures (0 errors).

---

## 9. Recommended order from here

1. P12 first pass (static merge + car instancing) to get draw calls under ~400 before adding content.
2. Legal fixes I-04, I-05, I-06 if the site is going public.
3. P4b characters (decide the source: Mixamo login or approved Hyper3D spend).
4. P5 + P6 together, district by district, starting with South Beach and the stage.
5. P7 and P8, then P3b, P9, P10, P11, P13, P14.
