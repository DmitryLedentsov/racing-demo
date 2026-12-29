# Stage 1: single-thread reference

Before any simulation refactor, install the pinned dependencies and run:

    npm install
    npm run reference:capture
    npm test
    npm run smoke

Keep `tests/reference/physics.json` in the project and in subsequent archives.
Capture refuses to overwrite an existing baseline. Do not recapture after a
refactor to make a failing comparison pass. The AI baseline is included.
The physics baseline must be captured on the original implementation because
Rapier and Three.js were unavailable in the patch authoring environment.

The fixture uses a flat asphalt collider, default Vehicle, 120 Hz, scripted
inputs and tick-indexed checkpoints (every 30 ticks and at phase boundaries).
It exercises acceleration, steering reversal, braking, lateral slip, handbrake,
rear-quarter contact and full damage/repair. AI tests use fixed traffic poses;
these are not a full six-car race replay. Existing browser smoke tests cover
actual road streaming, imported vehicles and a six-car race.
Numeric comparisons use absolute + relative tolerance 1e-5; discrete state
and structure must match exactly. This is a same-runtime regression reference,
not a guarantee of cross-platform bitwise determinism. No wall-clock timing
or rendering is included. Keep runtime/dependency versions consistent.
