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
The supplied original Retro Car FBX, red color atlas and emissive map are bundled in assets/retro-car-bundle-v2.js. The color atlas is optimized to 512px for browser distribution. The game loads this model automatically; the Workshop still supports importing other variants.

## Development
Serve the repository via any HTTP static server (e.g. `python -m http.server 8000`). No file:// support. Physics constants are in vehicle.js, streamed track and materials in road.js, post effects in graphics.js, presentation in car.js.

This is free-drive, not yet a full race mode. The initial tuning is a starting point, not measured vehicle data. See https://rapier.rs/docs/user_guides/javascript/vehicle_controller/ for the raycast vehicle approach; the tire and suspension forces here are implemented independently.
