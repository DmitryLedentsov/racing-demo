> **Pinevale update** — [Launch instructions, lighting benchmark and map tools](PINEVALE.md)

> **Latest update:** [Кузов, графика, частицы и APK (RU)](WEATHER-AND-GRAPHICS-RU.md) · [Android release build](android/README.md).

# NIGHTSHIFT — driving study 01

A static Three.js / Rapier browser prototype. Enable GitHub Pages from **master / (root)**. No backend, npm install or build step. This package includes pinned runtime modules in vendor/.

## Quick start
Run `python3 -m http.server 8000 --bind 127.0.0.1` from the directory containing `index.html`. Open http://127.0.0.1:8000/ in a WebGL 2 browser. Press W or click START RUN to start the elimination race. For solo driving, open Workshop (T) and select Game mode → Free drive.

## Anti-aliasing
Press T and choose **Anti-aliasing · Cars** and **Anti-aliasing · Environment** separately. PC defaults to MSAA 4× (FXAA fallback); mobile defaults to FXAA for both. Cars include the player, imported bodies, wheels and AI rivals. Environment covers terrain, vegetation, buildings and sky. HUD text remains at browser resolution.

| Cars | Environment | Use |
| --- | --- | --- |
| MSAA 4× | Off | Smooth car geometry only |
| MSAA 4× | TAA · 8 frames | Keep car contours crisp and stabilize distant scenery |
| TAA · 4 frames | TAA · 8 frames | Accumulate each layer independently |
| FXAA | FXAA | Use the lightweight display filter |
| Off | Off | Original pixelated scaling in Pixel cinema and Fine grain |

Each list offers Off, FXAA, MSAA (2×, 4×, 8×) and TAA (2, 4, 8, 16 frames). MSAA requires hardware support for the exact sample count in both color and depth buffers. Unsupported levels are disabled. The renderer returns to FXAA if it cannot create the requested multisample framebuffer.

TAA jitters one sample per frame. The level controls the sequence length and the maximum history weight. Depth rejection, local color bounds and motion reprojection reduce trails. The history resets on camera switches, race restarts, model changes, quality changes and target resizing. A longer history can soften fast motion.

Matching Off, FXAA or MSAA settings share one scene draw. Mixed modes and TAA use separate buffers, with depth testing against the environment before compositing. Transient effects such as smoke, projected light and sparks are drawn against the combined depth outside temporal history. Different settings can require more GPU memory and time even if one layer is Off. Lower image quality or use FXAA on both layers to reduce GPU load.

## Performance and vehicle lighting

Auto renders at 1.0× on desktop and 0.85× on mobile. Mobile Auto uses FXAA, 2× anisotropy, RGBA8 scene colour, medium particles and a 75 m grass range. HDR, bloom, lens refraction and screen-space vehicle AO start off on this preset. Phones also default to a 512² dynamic shadow map, zero sharpening and no volumetric pass. The independent shadow, sharpening and volume controls honour saved settings.

The browser draws HUD text and controls at display resolution. The race map and frame graph use small Canvas 2D surfaces capped at 2× device scale. Both update independently of the 3D scene.

Pinevale uses ETC2 with precomputed mipmaps on supported mobile GPUs and WebP elsewhere. Terrain arrays use 512² layers on mobile Auto. Choose **1K** and reload to increase colour detail. The displayed texture estimate covers the forest asset set, excluding render targets, cars, lighting and geometry.

Stage workers unpack the survey, scenery and reflection archives, prepare terrain layers and filter Standard/High lightmaps. Ultra streams light sectors in bands. The display worker prepares the next tile while the renderer installs the previous one. Initial loading waits for the nearby colliders and preuploads three baked reflection probes. High reflections retain local captures and GPU filtering.

Run `npx playwright test tests/mobile-motion.spec.js --workers=1` to compare both routes. It measures 32 animation frames after accelerating beyond 28 km/h and logs frame intervals, CPU stages and distance. A second Pinevale segment sets the driving velocity along the centreline to cross at least two 72 m tile boundaries. It logs completed tiles and the longest main-thread streaming update. SwiftShader is useful for regression testing. Check sustained performance and thermal behaviour on device with F3.

**Balanced** caps the ratio at 1.25, so a phone with DPR 2 renders 56% more pixels than at 1×. Try 85% of Balanced for about 1.06×. **Fixed 1.5×** retains the old Native setting. Leave the renderer pixel ratio at one because the game sizes the canvas and render targets together.

Press F3 or use **Workshop → Graphics → CPU / GPU profiler** to show the frame graph. FPS and mean frame time use actual animation intervals over about half a second. P99 is the 99th percentile of the last 240 frame times. The graph shows the most recent 120 intervals, capped visually at 50 ms, with guides at 60 and 30 FPS. Larger displays also show draw calls and triangles for the latest sampled frame, including post-processing and shadow passes. The panel starts hidden. Toggle it off and on to start a fresh measurement after shaders have warmed up.

Use **Start recording**, drive, then choose **Stop recording** and **Save JSON**. F3 can stay hidden. The last recording remains available until the next run or page reload. Expand **Timings & video memory** for the slowest stages, startup asset loads and largest textures.

- `summary.stagesMs` ranks main-thread stages. `summary.physicsStepMs` breaks down preparation, Rapier world simulation and post-step work. In worker mode the main thread dispatches controls and the worker reports its own times in `workerTrace`.
- `passes` reports CPU submission and asynchronous GPU times with sample counts. Timers alternate between whole frames and separate passes on different frames. Missing GPU samples appear as `null`. Texture submissions and culling overlap the render stages. Avoid adding nested timings together.
- `memory.renderer` contains Three.js counters, including tracked allocation sizes on WebGPU. `memory.estimatedBytes` describes scene assets and observed render targets, including mipmaps, shared buffers and MSAA. These numbers overlap. Neither measures physical VRAM residency. `startup` lists overlapping load times, while `resources` and `textureUploads` cover the recording.
- `frames[].queue` shows outstanding WebGPU frames, skipped animation callbacks and recent queue completion latency. The game limits the queue to two frames to keep slow GPUs from accumulating stale work. Use `profile.fps` to compare actual game frames. Check `profile.invalid` and `overflow` before comparing recordings.

Run `npx playwright test tests/driving-profiler.spec.js --workers=1` for the stationary and moving Pinevale Standard comparison with tree and grass distances at zero, collision checks and a worker recording download.

Press T and choose **Vehicle lighting**. Changes apply immediately and reset temporal history.

- **Original** keeps the default materials and soft underbody shadow.
- **PBR + Lighting + Reflections + Shadows** enables enhanced materials, a static HDR capture of the starting scenery with a dusk fallback, tire contact shadows and a shared dynamic vehicle shadow map. Both AA layers use the same map.

## Player car

Open **Workshop → Player car** with T. Choose the Impala, Retro Car, or a model in `assets/cars/`. The selection changes the player's car and loads its physical profile. A car swap resets the current run/ride height; rivals retain their original Impala model. The game starts with the Impala on reload.

- For local use, put an FBX directly in `assets/cars/` or one subfolder below it, for example `assets/cars/delthf/delthf.fbx`. The standard Python HTTP server lists these folders automatically. Reopen Workshop or press **Refresh** after copying files.
- Keep external textures beside the model, with the original filenames from the FBX. Use a separate subfolder per car to avoid filename conflicts. PNG, JPEG and WebP are supported. The importer resolves exact filenames (case-insensitive) or an unambiguous extension variant. It restores known sidecar material families and keeps embedded images, UVs and authored solid colors. Missing maps are reported rather than silently replaced by an unrelated atlas.
- On a static host without directory listings, run `python3 tools/index_cars.py` from the game root after adding, removing or renaming files. Publish the resulting `assets/cars/catalog.json` together with the models and textures. The game downloads the selected model on demand.
- **Import local files** opens the original file picker for one FBX and its images. This option lasts for the current page session.

The importer pairs colour maps with matching normal, height, roughness and metalness files, for example `UCB_BOTTOM_DIF.png`, `UCB_BOTTOM_nrm.png`, `UCB_BOTTOM_rough.png` and `UCB_BOTTOM_met.png`. A normal map takes precedence over height. The supplied Delta references a missing height image for the underbody and an environment image. The game uses the matching normal map and its own scene probe.

Each model needs four separate wheels or two wheel meshes with disjoint left and right sides, one pair per axle. Names such as `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR` or `WheelStock_FL` let the importer align the front with +Z before setting up the steering axle. Named front and rear bumpers or lights provide a fallback. With no directional names, the loader keeps its previous long-axis convention.

## Vehicle damage

Open **Workshop → Vehicle damage** with T. The setting affects the player and all five rivals in the race. It also works in free drive.

- **Off** is the default and keeps the original collision response.
- **Visual** adds local dents, paint scrapes and damaged lights. Handling stays the same. The supplied Impala has individual lens masks. Imported cars use approximate light positions.
- **Full** adds progressive suspension wear, wheel misalignment and loss of grip. Repeated hard hits near the same wheel can tear it off. Its suspension, steering, drive and braking forces stop immediately. Yellow wheel bars indicate significant wear and red bars indicate missing wheels.

**Damage strength** ranges from 0.5× to 4× in steps of 0.25×. The default is 1.75× when damage is enabled. Choose 1× for the original response. Higher values produce deeper and wider dents, affect lights more and increase suspension wear in Full mode. A single hard hit can tear a wheel off. The slider affects future hits for all cars and preserves existing damage.

Press **R** to repair and reset the car in free drive or restart the race. Changing damage mode or game mode clears damage and loose wheels. Changing lighting or anti-aliasing preserves damage.

Local deformation is capped at 39 cm at 1× and 72 cm at the highest setting. The body retains the four most recent scrape marks. The chassis collision box stays fixed. The amount of visible detail depends on the mesh density. Each loose wheel uses a separate Rapier cylinder and remains in the world for up to 15 seconds. The car stays damaged after the loose wheel disappears.

## Controls
WASD / arrows — steer, accelerate and brake/reverse. Space — handbrake. C — camera, R — reset, H — headlights, T — workshop. Gamepad left stick, triggers and A button; touch controls on touch devices.

## Design
- Fixed 120 Hz physics and interpolated presentation. One dynamic chassis, four independently raycast suspension contacts, spring/damping, nonlinear lateral tire forces, friction-circle combined grip, rear-wheel drive, surface-dependent traction.
- Workshop for spring rate, damping, grip, power, steering and yaw assist.
- Streamed procedural night highway with coherent turns, changing elevation, textured asphalt, forest, gravel, sparse lamps and layered mountain sky.
- Retro look inspired by The Last Summer's ordered-dither research: stable detailed geometry, material-level diffuse modulation and a fine output palette, bloom and grain. No vertex jitter.
- Three camera modes, headlights, brake lights, skid marks and pooled tire particles.

## Car asset
Default vehicle: supplied 1979 Chevrolet Impala FBX with original 1024x1024 Civil atlas (lossless WebP), full-size model, independently animated wheels and matched chassis collider. Every supplied garage model has a mechanical profile in `vehicle-specs.js`, including dimensions, mass, axle-weight distribution, estimated CG height, drivetrain and gear ratios, torque, target top speed, and (where appropriate) chassis/tire/brake tuning. Both the main simulation and physics worker use the same profile. An unknown vehicle is still scaled to 4.2 m and requires a wheel radius of 0.15–0.60 m. See `CAR-AUDIT-RU.md` for identification assumptions and checks.

## Development
Serve the repository via any HTTP static server (e.g. `python -m http.server 8000`). No file:// support. Physics constants are in vehicle.js, streamed track and materials in road.js, post effects in graphics.js, presentation in car.js.

The initial tuning is a starting point, not measured vehicle data. See https://rapier.rs/docs/user_guides/javascript/vehicle_controller/ for the raycast vehicle approach; the tire and suspension forces here are implemented independently.

## High-speed handling notes
The chassis now uses explicit mass properties (1280 kg, roll inertia 560 kg m²), independent spring/damper loads, axle anti-roll bars and tire force application offsets. Spring stiffness 32 kN/m and damping 4.4 kN s/m per corner correspond to roughly 1.6 Hz and 0.69 damping ratio for an equally supported mass. A speed-dependent steering envelope uses the bicycle-model lateral acceleration relationship, with a small slip/understeer allowance. Tire loads use a combined friction circle, load sensitivity and transient slip relaxation. No axis locking or upright teleport is used during driving.
References: [Bullet raycast vehicle](https://github.com/bulletphysics/bullet3/blob/master/src/BulletDynamics/Vehicle/btRaycastVehicle.cpp), [PhysX vehicles](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Vehicles.html), [Rapier mass properties](https://rapier.rs/docs/user_guides/javascript/collider_mass_properties/). These are game tuning parameters, not measurements of the supplied car.

### Suspension feel
Soft-sedan tuning: compliant springs, asymmetric compression/rebound damping and speed-dependent effective pitch moment based on the actual tire forces. Squat / weight transfer in Workshop controls the deliberately exaggerated low-speed pitch response; no change to steering, tire grip or engine power. Camera has a small acceleration-based chase offset.

### Short-geared arcade launch
Fast throttle take-up at low speeds, 7600 N nominal drive force and a launch torque multiplier fading out by 35 km/h. Adjustable Launch punch in Workshop. Tire friction still limits transmitted force; no direct velocity injection, no top-speed increase.

### Technical steering
Faster steering take-up and return, more lock at 20–80 km/h, more front tire cornering authority and slightly reduced yaw inertia. Exaggerated launch squat is progressively reduced when turning to avoid unloading the front axle. The chase camera follows heading more promptly. Straight-line launch, spring and damping tuning are unchanged.

### Arcade turn-in and launch smoke
At road speed, excess front wheel lock is progressively limited to reduce tire scrub. Adjustable Arcade turn-in applies bounded yaw torque and lateral alignment impulses only when grounded, steering and moving forward; fades above 84 km/h and on loose surfaces, disabled with handbrake. Rear-wheel launch smoke responds to throttle and torque demand below 35 km/h, starting from rest; wheelspin is a presentation cue and does not add engine force.

### Backroads world
Deterministic split/rejoin country roads and a 2D streamed rolling landscape. No corridor reset; players can cross fields, take alternate gravel tracks or rejoin further ahead. Terrain texture blending uses the supplied StarkCrafts forest ground textures; four tree models, rock and fallen trunk are converted from the supplied FBX with original UVs. Grass and flowers use selected cutout art from PSX Grass and Grass packs, optimized for web delivery. Only the integrated selection is included, not the source asset packs. Road, gravel and meadow have distinct grip; trunks, rocks and fences have colliders. The elimination race is single-player against AI.

### Driving and countryside pass 04
Independent chase-camera orbit follows a blend of velocity and body heading, closer framing, damped impact response. Course correction uses bounded perpendicular impulses, enabled only for grounded steering. Terrain has sampled micro-relief, wheel compression creates extra dust, terrain-conforming contact shadow. Added denser clustered vegetation, farmstead landmarks, hay and utility poles; split/rejoin route layout retained. Arcade steering assistance intentionally exceeds a strict tire-only model.

### Handling / optics pass 05
Removed the previous feed-forward course acceleration, increased yaw/roll inertia, filtered steering and tire slip, and reduced the yaw-assist torque. Independent acceleration-limited chase orbit follows body and travel direction. Four depth-aware looks adapted from space-demo/src/optics.js: PSX, Diorama, Macro and Twilight; V cycles looks, Workshop also selects them. The optical pass preserves distant terrain and car detail, operates on a depth texture before bloom, and falls back to baseline PSX if the framebuffer is unsupported.

Optical review refined after inspecting CI screenshots: stronger near/mid-depth lens differences and distinct twilight exposure/haze, keeping the far landscape and vehicle sharp. Browser review captures deterministic turn/countersteer frames and all four looks at an identical pose; the live review harness is opt-in via ?review=1.

### Elimination / moving zone
Six cars including the player, with five independent AI drivers using the same rigid-body and suspension model. W or START RUN begins a 3s countdown. A wide rear elimination line tracks the greatest forward Z reached by an active race leader, 95 m behind, never retreating. There is no forward or lateral limit. A car that falls behind the line is eliminated immediately; last survivor wins. At 145 s the furthest-forward survivor wins. R restarts; Workshop can switch to Free drive. Rival meshes share the imported Impala geometry/textures, with different tints and individual wheels/lights. AI uses lookahead steering, speed control, route preferences, obstacle sensing and stuck recovery, not scripted transforms. No network multiplayer yet.

### Streaming
A module worker generates terrain, obstacle placements and vegetation matrices. The main thread installs and retires tiles incrementally with a target budget of 1.5 ms per frame. An incremental local generator covers unavailable workers and synchronous replays. Initial loading and explicit resets can preload synchronously.

Each terrain tile uses a Rapier heightfield matching its rendered triangles. Nearby obstacles activate within 64 m of any active racer and remain until all racers are more than 80 m away. Positions are sampled after 4 m of travel. Rendering and grass distance are independent of collider activation. Inspect `nightshift.district.streaming` for `workerTiles`, `activeProps`, `pending`, `maxSliceMs` and `maxPumpMs`.

The browser regression also runs a 20-second real-physics AI-controlled race, verifies survival and actual elimination, and captures the chase view. The AI review driver is only invoked by the opt-in test harness.

### Leader race / pass 07
No pace matching: AI target speeds 86–95 km/h, with a predictive corner braking envelope, alternative route cost, persistent passing lanes, varied aggression and static obstacle raycasts. Cars can make real side and bumper contact, and aggressive AI accepts close parallel lines. No fake collision impulses or speed boosts. Streaming follows the center of the active pack in race mode. The rear wall is fixed 95 m behind the race high-water mark; progress is world Z, not route distance.

Aggressive rivals can also initiate brief side pressure on nearby parallel cars, constrained by available road, curvature and distance from the elimination wall. Contact counts use actual Rapier chassis contact manifolds. Review state reports passing and pressure decisions separately from confirmed contacts.

### Impact and relief / pass 08
Rear wall distance 160 m. Chassis contacts use Rapier contact manifold impulses and points; no duplicate linear impulse. Strong rear quarter hits briefly reduce rear lateral tire authority and suspend the yaw assist, with bounded angular accent. Short sparks and small contact puffs use shared pools. Rival emissive lenses, ground spill and two pooled real spotlights. Broad terrain hills and gullies, alternating localized earth ramps. Terrain is physical, not a scripted jump.

### Sound and radio / pass 09
Web Audio: independent RPM/load engine voices for six cars, stereo distance panning, gear-shift dip, ground/skid noise and force-triggered collision transients. Uses one CC0 engine recording from domasx2 (OpenGameArt) and one CC0 plate impact from Kenney, layered with original synthesis. Radio uses the three user-supplied recordings, normalized and transcoded to mono Opus; N/B switches next/previous, P pauses, M mutes all. On-screen controls and separate SFX/radio volume in Workshop. Audio unlocks on driving or a click, as required by browser autoplay policy. See AUDIO-CREDITS.md for source and music rights notes.

Audio and radio are enabled by default, starting with the Funtik song on the first permitted user interaction.

### Frame pipeline

Both renderers update the scene matrices once per frame. The first scene
draw updates the vehicle shadow map using the car layer of the shadow camera.
Shadow work is included in the scene/AA measurement.

Stock rivals share indexed body and wheel geometry. Each rival uses a
single window mesh sampled from the original curves. The player retains
the full six panes. One draw renders the rival lamp glows. The projected
beams omit triangles completely outside their visible falloff.
Both renderers batch intact rival bodies for directional shadows. Dented
bodies use their deformed geometry until repaired. Camera visibility and
shadow visibility are checked separately for wheel instances.

WebGL 2 remains the default. Choose WebGPU in Workshop → Graphics → Graphics API or open `?renderer=webgpu` on localhost or HTTPS. The game falls back to WebGL 2 when native WebGPU is unavailable. F3 displays the active API. Both backends always use indexed rest geometry for all car models and opaque front-to-back sorting; spotlights remain enabled. Vehicle AO is configurable in the Graphics tab.
The F3 panel and `nightshift.renderProbe` collect GPU timings asynchronously
when the device supports timestamp queries.

Matching MSAA modes share the scene draw. WebGPU supports 4× MSAA and
uses a separate depth resolve for optical presets. The base look can
read multisampled depth directly for AO. Mixed modes composite the two
layers before drawing transient effects. TAA tracks wheel transforms
individually and uses a separate unjittered depth pass for AO.

GTAO and SSAO use 32 samples at quarter width and height. Only opaque
vehicle geometry receives screen-space AO. Both the bloom extractor and
the ACES output pass use the result. Without FXAA the output pass also
applies the palette after sRGB encoding. Clean 3D omits the retro Lambert
dither and highlight. Pixel cinema and Fine grain keep them.

Local lights skip inactive contributions. Five PCF shadow taps share one
rotation. Terrain keeps explicit gradients and skips zero-weight layers.


With the server running, use `node tests/render-pipeline.mjs` for WebGL 2
and `node tests/render-webgpu.mjs` for WebGPU. The WebGPU test requires
a WebGPU-capable Chromium installation and checks the actual AO mask.

### Physics mode

Multi-thread is the default. The physics worker owns the active Rapier world,
vehicle simulation, AI, race rules and damage. A separate worker builds terrain.
Presentation uses snapshots and asynchronous camera collision queries.
No browser flags, shared memory or cross-origin isolation headers are needed.

Workshop → Physics mode selects Multi-thread, Single-thread or Auto.
The URL accepts `?physics=worker`, `?physics=single` or `?physics=auto`.
Auto requires at least four reported logical processors. Deterministic
`?review=1` uses local physics. Switching modes, replacing the car or losing
a worker restarts the run. If workers cannot start or fail, local simulation
takes over. `nightshift.physicsMode()` reports the active mode.

Animation frames supply elapsed time. The worker integrates up to six fixed
1/120 s steps per request, keeping up to 100 ms of debt. Overload can slow the
simulation. Pause and hidden tabs suspend physics without catch-up. See
[WORKER-MT22.md](WORKER-MT22.md) for scheduling and replay tests.

## Textured tire and lens VFX (vfx1)

See [VFX update notes (Russian)](VFX-UPDATE-RU.md) for asset credits, controls, render modes and validation.
