# NIGHTSHIFT — driving study 01

A static Three.js / Rapier browser prototype. Enable GitHub Pages from **master / (root)**. No backend, npm install or build step. Internet access is required for the pinned CDN modules.

## Controls
WASD / arrows — steer, accelerate and brake/reverse. Space — handbrake. C — camera, R — reset, H — headlights, T — workshop. Gamepad left stick, triggers and A button; touch controls on touch devices.

## Design
- Fixed 120 Hz physics and interpolated presentation. One dynamic chassis, four independently raycast suspension contacts, spring/damping, nonlinear lateral tire forces, friction-circle combined grip, rear-wheel drive, surface-dependent traction.
- Workshop for spring rate, damping, grip, power, steering and yaw assist.
- Streamed procedural night highway with coherent turns, changing elevation, textured asphalt, forest, gravel, sparse lamps and layered mountain sky.
- Retro look inspired by The Last Summer's ordered-dither research: stable detailed geometry, material-level diffuse modulation and a fine output palette, bloom and grain. No vertex jitter.
- Three camera modes, headlights, brake lights, skid marks and pooled tire particles.

## Car asset
Default vehicle: supplied 1979 Chevrolet Impala FBX with original 1024x1024 Civil atlas (lossless WebP), full-size model, independently animated wheels and matched chassis collider. The previous Retro Car assets remain in the repository. Workshop supports manual FBX import. Current technical-racing tire and suspension tuning is preserved.

## Development
Serve the repository via any HTTP static server (e.g. `python -m http.server 8000`). No file:// support. Physics constants are in vehicle.js, streamed track and materials in road.js, post effects in graphics.js, presentation in car.js.

This is free-drive, not yet a full race mode. The initial tuning is a starting point, not measured vehicle data. See https://rapier.rs/docs/user_guides/javascript/vehicle_controller/ for the raycast vehicle approach; the tire and suspension forces here are implemented independently.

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
Deterministic split/rejoin country roads and a 2D streamed rolling landscape. No corridor reset; players can cross fields, take alternate gravel tracks or rejoin further ahead. Terrain texture blending uses the supplied StarkCrafts forest ground textures; four tree models, rock and fallen trunk are converted from the supplied FBX with original UVs. Grass and flowers use selected cutout art from PSX Grass and Grass packs, optimized for web delivery. Only the integrated selection is included, not the source asset packs. Road, gravel and meadow have distinct grip; trunks, rocks and fences have colliders. Multiplayer/race rules are not implemented yet.

### Driving and countryside pass 04
Independent chase-camera orbit follows a blend of velocity and body heading, closer framing, damped impact response. Course correction uses bounded perpendicular impulses, enabled only for grounded steering. Terrain has sampled micro-relief, wheel compression creates extra dust, terrain-conforming contact shadow. Added denser clustered vegetation, farmstead landmarks, hay and utility poles; split/rejoin route layout retained. Arcade steering assistance intentionally exceeds a strict tire-only model.

### Handling / optics pass 05
Removed the previous feed-forward course acceleration, increased yaw/roll inertia, filtered steering and tire slip, and reduced the yaw-assist torque. Independent acceleration-limited chase orbit follows body and travel direction. Four depth-aware looks adapted from space-demo/src/optics.js: PSX, Diorama, Macro and Twilight; V cycles looks, Workshop also selects them. The optical pass preserves distant terrain and car detail, operates on a depth texture before bloom, and falls back to baseline PSX if the framebuffer is unsupported.

Optical review refined after inspecting CI screenshots: stronger near/mid-depth lens differences and distinct twilight exposure/haze, keeping the far landscape and vehicle sharp. Browser review captures deterministic turn/countersteer frames and all four looks at an identical pose; the live review harness is opt-in via ?review=1.

### Elimination / moving zone
Six cars including the player, with five independent AI drivers using the same rigid-body and suspension model. W or START RUN begins a 3s countdown. A wide rear elimination line tracks the greatest forward Z reached by an active race leader, 95 m behind, never retreating. There is no forward or lateral limit. A car that falls behind the line is eliminated immediately; last survivor wins. At 145 s the furthest-forward survivor wins. R restarts; Workshop can switch to Free drive. Rival meshes share the imported Impala geometry/textures, with different tints and individual wheels/lights. AI uses lookahead steering, speed control, route preferences, obstacle sensing and stuck recovery, not scripted transforms. No network multiplayer yet.

### Streaming
Terrain rows share cached profiles and normals use the expanded grid instead of redundant height queries. Runtime generation and disposal are resumable with a nominal 2.2 ms work budget per frame; initial loading and explicit restart may preload synchronously. Far grass batches are hidden beyond 175 m. Streaming statistics are exposed in district.streaming.

The browser regression also runs a 20-second real-physics AI-controlled race, verifies survival and actual elimination, and captures the chase view. The AI review driver is only invoked by the opt-in test harness.

### Leader race / pass 07
No pace matching: AI target speeds 86–95 km/h, with a predictive corner braking envelope, alternative route cost, persistent passing lanes, varied aggression and static obstacle raycasts. Cars can make real side and bumper contact, and aggressive AI accepts close parallel lines. No fake collision impulses or speed boosts. Streaming follows the center of the active pack in race mode. The rear wall is fixed 95 m behind the race high-water mark; progress is world Z, not route distance.

Aggressive rivals can also initiate brief side pressure on nearby parallel cars, constrained by available road, curvature and distance from the elimination wall. Contact counts use actual Rapier chassis contact manifolds. Review state reports passing and pressure decisions separately from confirmed contacts.

### Impact and relief / pass 08
Rear wall distance 160 m. Chassis contacts use Rapier contact manifold impulses and points; no duplicate linear impulse. Strong rear quarter hits briefly reduce rear lateral tire authority and suspend the yaw assist, with bounded angular accent. Short sparks and small contact puffs use shared pools. Rival emissive lenses, ground spill and two pooled real spotlights. Broad terrain hills and gullies, alternating localized earth ramps. Terrain is physical, not a scripted jump.

### Sound and radio / pass 09
Web Audio: independent RPM/load engine voices for six cars, stereo distance panning, gear-shift dip, ground/skid noise and force-triggered collision transients. Uses one CC0 engine recording from domasx2 (OpenGameArt) and one CC0 plate impact from Kenney, layered with original synthesis. Radio uses the three user-supplied recordings, normalized and transcoded to mono Opus; N/B switches next/previous, P pauses, M mutes all. On-screen controls and separate SFX/radio volume in Workshop. Audio unlocks on driving or a click, as required by browser autoplay policy. See AUDIO-CREDITS.md for source and music rights notes.

Audio and radio are enabled by default, starting with the Funtik song on the first permitted user interaction.
