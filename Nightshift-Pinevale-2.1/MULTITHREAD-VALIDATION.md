# Stage 12 validation

This patch adds opt-in measurements and a real-browser lifecycle regression test. It does not change physics, worker transport or graphics. Single-thread was the default at stage 12. Render 23 starts in Multi-thread with automatic fallback.

## Automated checks

1. `npm ci` and `npm test` (includes frozen reference replay, AI, damage, worker transport and profiler tests). Do not regenerate the reference to make a regression pass.
2. `npx playwright install chromium` and `npm run smoke` for the existing visual/physics review.
3. In a separate terminal run `python3 -m http.server 8000`; then `node tests/multithread-smoke.mjs`. Set `RACING_URL` if needed. This checks actual worker startup, tick progress, pause/resume and return to single-thread. A fallback is a failure, not a successful worker test. Software WebGL numbers are not phone benchmarks.

## Device measurement

Use the same phone, browser, viewport, car, graphics, race mode, weather, route and input sequence; disable battery saver and avoid thermal throttling. Alternate single/worker order, warm up 30 seconds, record at least three 60-second runs per mode. Enable the performance HUD in both modes or neither. In remote DevTools console:

```js
nightshift.profile.status() // actual mode, transition, tick and snapshot age
nightshift.profile.start()
// drive for 60 seconds without switching tabs or modes
const result = nightshift.profile.stop(); console.log(JSON.stringify(result))
```

Compare median run FPS, frame P99, CPU P99 and ticks/second. CPU is main-loop elapsed time (includes render submission, not GPU completion or worker CPU). FPS is based on uncapped RAF intervals; tick rate is observed simulation progress, not the configured fixed timestep. Invalid captures must be repeated. GPU timing is available separately in the existing HUD if the extension is supported; record it consistently. Worker snapshot age is not end-to-end input latency.

## Remaining manual gates

- Compare acceleration, braking, steering, drift, collision/damage and AI with the same recorded inputs in both modes. Existing reference tests do not establish worker/main equivalence.
- Check touch response (high-speed video of touch and screen, same device/settings), restart, car change, Auto, background/foreground and injected Worker failure. Record actual mode and errors.
- Run 20–30 minutes per mode, compare browser memory snapshots after warmup and at end, look for sustained growth, stalls or detached buffers. Browser heap does not measure total GPU/WASM memory.
- If startup remains at Starting physics worker, capture status and console/network errors after 30 seconds; do not treat fallback as worker performance. No fix for stage 11 startup is included here.
- These gates measure performance and physics parity independently of the selected startup mode.
