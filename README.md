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
Original FBX with independent wheels and authored UVs, red and black source-resolution 1024x1024 atlases (lossless WebP). Original separate glass material is translucent. Switch paint in Workshop; C cycles through chase, high chase, hood and inspection view. Physics is tuned for technical racing rather than maximum speed: larger steering at low speed, lateral traction priority, compliant suspension and progressive engine cutoff from 78 to 100 km/h.

## Development
Serve the repository via any HTTP static server (e.g. `python -m http.server 8000`). No file:// support. Physics constants are in vehicle.js, streamed track and materials in road.js, post effects in graphics.js, presentation in car.js.

This is free-drive, not yet a full race mode. The initial tuning is a starting point, not measured vehicle data. See https://rapier.rs/docs/user_guides/javascript/vehicle_controller/ for the raycast vehicle approach; the tire and suspension forces here are implemented independently.

## High-speed handling notes
The chassis now uses explicit mass properties (1280 kg, roll inertia 560 kg m²), independent spring/damper loads, axle anti-roll bars and tire force application offsets. Spring stiffness 32 kN/m and damping 4.4 kN s/m per corner correspond to roughly 1.6 Hz and 0.69 damping ratio for an equally supported mass. A speed-dependent steering envelope uses the bicycle-model lateral acceleration relationship, with a small slip/understeer allowance. Tire loads use a combined friction circle, load sensitivity and transient slip relaxation. No axis locking or upright teleport is used during driving.
References: [Bullet raycast vehicle](https://github.com/bulletphysics/bullet3/blob/master/src/BulletDynamics/Vehicle/btRaycastVehicle.cpp), [PhysX vehicles](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Vehicles.html), [Rapier mass properties](https://rapier.rs/docs/user_guides/javascript/collider_mass_properties/). These are game tuning parameters, not measurements of the supplied car.
