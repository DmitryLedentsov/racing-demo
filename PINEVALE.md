# Pinevale • 8.22 km

Run `python3 -m http.server 8000 --bind 127.0.0.1` from the directory containing index.html. Open [Pinevale](http://127.0.0.1:8000/?map=vale) in a current WebGL 2 browser. The browser build includes the game assets, Three.js and Rapier. No build step is needed. The game loads binary files and workers over HTTP.

From the original game press **T → Game → Map → Pinevale**. **W** starts the countdown. Race five rivals through the finish gate, or choose Free drive. The rear elimination wall stays active in race mode. The 145-second cap is removed and a sole survivor still has to finish. R restarts a race and returns a free-drive car to the road. In free drive, overshooting the runoff returns the car to the finish approach facing back down the road.

## Pinevale 2.1 update

This cumulative update fixes the startup failure in Baked Standard and Baked High. Only Dynamic allocates and resizes screen-space ambient occlusion targets.

For the small update, extract the ZIP over your existing Pinevale installation beside index.html and replace the matching files. The full package works on its own. Hard-reload the tab after installation. In the console, `window.nightshift.build` should return `pinevale-2.1`.

## Compare lighting

Press **T → Pinevale → Benchmark all three modes**. Keep the tab visible at a constant size. The test reloads the same stage three times and replays four short solo drives with the standard Impala, clear weather, a chase camera, single-thread physics and your saved graphics presets. It excludes loading and 12 warm-up frames per sector. It measures 288 frame intervals per mode. Lower mean and P99 times are better. The Change column compares each mode with Dynamic. GPU ms uses asynchronous WebGL timing queries when available. A dash means timing was unavailable. Refresh rate and browser scheduling can limit measured FPS. A 30% gain over 50 FPS is 65 FPS, or 15.38 ms per frame. A browser synced to a 60 Hz display can hide that gain. On such a display compare GPU times too. Solo playback isolates the lighting workload. Use F3 in a six-car race to include rivals and physics.

For manual testing choose **Stage lighting** in the same tab. This reloads the stage. **F3** shows the active mode, frame times and draw counts. Use the same camera, weather, forest preset and display resolution across trials. Use the Medium forest preset to compare against the original desktop Auto shadow density. Setting forest effects to Off disables the dynamic reference effects. Baked modes lock those controls. The diagnostic selector can display ambient visibility and sun visibility directly.

| WebGL 2 mode | Sun visibility | Ambient visibility and bounce | Clear reflection capture |
| --- | --- | --- | --- |
| [Dynamic](http://127.0.0.1:8000/?map=vale&lighting=dynamic) | Live proxy shadows per forest preset | Original screen-space AO per preset | Original HDR sky and optional wet SSR |
| [Baked Standard](http://127.0.0.1:8000/?map=vale&lighting=standard) | 512 × 1024 per 48 × 96 m | 64 × 128 per sector | 3 cubemaps at 128² per face |
| [Baked High](http://127.0.0.1:8000/?map=vale&lighting=high) | 1024 × 2048 per 48 × 96 m | 128 × 256 per sector | 3 cubemaps at 256² per face |

Standard matches the nominal 9.375 cm sampling pitch of Northwood's 1024² shadow camera spanning 96 m. High halves that pitch. World-space AO and screen-space AO use different coordinates, so their pixel counts are not directly comparable. Display resolution stays unchanged. Allow roughly 56 MiB or 225 MiB of GPU memory for the two lightmap arrays including mipmaps, in addition to the base game's textures and probes. High can be slower on memory-constrained GPUs. Explicit WebGPU sessions use Dynamic. Choosing a baked mode switches to WebGL 2.

## What changed in version 2

- The loader prepares foliage normals and bend weights, pairs adjacent survey samples and reorders rock indices for vertex reuse. Normal adjustments update when the foliage setting changes. Wet surface effects still run in rain.
- The baked renderer omits screen-space AO resources and compiles out the SSR and AO composite code. Static objects skip moving-shadow filtering. Point and spot lights skip shading only where their contribution is zero. The game keeps the same shadow, ambient and probe texel counts.
- The renderer tests each rock against the camera and uses the permanent 18 m terrain seams to hide fully blocked rocks and terrain patches. It disables terrain occlusion at tile gaps and near the ground. Tree bounds include maximum wind motion. Tree detail selection and fades run before the tighter visibility check.
- On 288 sampled views from four sectors, the mean submitted scenery count fell from 915,901 to 778,608 triangles. Run `node tools/measure-vale.mjs` to repeat the geometry test. The script uses a fixed synthetic camera and excludes cars, screenspace passes and GPU timing. Use the in-game benchmark for FPS.

## How it works

The authored route is 8,222.38 m along the survey centerline, with a 7,680 m longitudinal span. The archive stores 15,361 route samples, 684 heightfields, surface weights, normals, 29,182 trees, ground cover, rock transforms and collision descriptors. The game decodes the archive before driving. It activates nearby tiles as the car moves. The worker receives the same survey and collision data, without creating a second landscape. The old maps retain their own procedural tile producer.

The offline compiler projects terrain, alpha-tested tree meshes and rocks along the fixed sunlight direction. It also integrates eight terrain horizons, contact and canopy attenuation, and an approximation of diffuse bounce. At startup the loader resolves the visibility bits at the requested resolution, filters them, builds mipmaps and captures and prefilters three local HDR environments before adding cars. The ground, lit vegetation and vehicle finishes sample these maps. The render loop skips the forest shadow pass, screen-space AO and SSR. Moving car shadows, vehicle materials, headlights, fog, wind and weather remain live.

The high-detail lighting strip extends 24 m to either side in world X and fades near the margins. Farther away the original vertex shading and sky lighting remain. Elevated objects use a projected approximation that fades toward the canopy. Tree shadows stay fixed in wind. Local probes switch by section, so reflections can change at transitions. Rain and snow use the weather sky probe. Devices without HDR capture use the sky fallback. These are approximations, not full global illumination. The benchmark stops if local probes are unavailable.

## Rebuild or test

For source tests, install pinned dependencies with `npm ci` and run `node --test tests/vale*.test.js`. For the full worker drive on Linux use `FULL_STAGE=1 node --test tests/vale-worker.test.js`. All prebuilt stage data is included. Only rebuild if you edit survey stations, terrain, assets or sunlight.

```sh
node tools/build-vale.mjs
g++ -O3 -std=c++17 -fopenmp tools/vale-light.cpp -l:libwebp.so.7 -lz -o .vale-build/light
.vale-build/light .vale-build
```

The compiler requires Linux, Node 20+, a C++17 compiler with OpenMP, libwebp and zlib development files. The archive contains the web game and Android project sources. It omits the original signing credentials, signing backup and old APK. Keep your original signing files privately for Android releases.

## Ultra lighting for Pinevale 2.1

Select **T → Pinevale → Stage lighting → Baked · Ultra** in WebGL 2.
The existing automated benchmark still runs Dynamic, Standard and High.
For a matched still, open [Ultra at 3480 m](http://127.0.0.1:8000/?map=vale&renderer=webgl&review=1&still=3480&lighting=ultra).
Press **U** to reload the same camera in High or Ultra. Change still to 32, 1870 or 6080 for another location. Remove still and review to resume normal play.

Ultra keeps the 4.6875 cm High sampling pitch. The offline baker uses LOD0 trees and rocks and stores 32 disk samples as fractional sun visibility per texel. The estimated separation from blockers widens the penumbra. Ambient visibility and diffuse bounce use 16 horizon directions at 256 × 512 per sector. Three 512² HDR probes are filtered at startup. The 4096² live shadow camera covers nearby vehicles when vehicle shadows are enabled.

The shadow LOD transition starts at 200 m in horizontal camera distance and reaches two coarser mip levels at 240 m. Normal texture filtering remains active. This does not widen the 48 m lighting corridor, force distant tiles to load or enlarge the vehicle shadow camera. Ultra needs about 246 MiB for lightmap arrays with mipmaps, plus vehicle shadows, probes and other game assets.

The binary Git patch includes both compressed lightmaps. For a fresh offline bake after editing the stage, run the following in a clean working copy. The first command rewrites the fixed stage files.

```sh
node tools/build-vale.mjs
node tools/ultra-models.mjs
g++ -O3 -std=c++17 -fopenmp tools/vale-light.cpp -l:libwebp.so.7 -lz -o .vale-build/light
.vale-build/light .vale-build ultra
node --test tests/vale-ultra.test.js
```
