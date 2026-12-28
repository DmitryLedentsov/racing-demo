# Nightshift Android — release APK

The Android Activity uses a fullscreen landscape hardware-accelerated WebView
and serves the packaged game from a read-only loopback origin. No external
HTTP server, Node.js runtime, or remote CDN is required on the phone.
The normal browser edition in the project root is unchanged: run
`python3 -m http.server 8000` and open http://localhost:8000 (it uses the
original pinned CDN imports).

## Install the included APK

Use `android/dist/nightshift-release.apk`, Android 8.0+ (API 26), a current
Android System WebView/Chrome with WebGL 2 and a GLES 3-capable GPU. Allow
installation from your chosen file manager if Android prompts.
The app has landscape touch controls, immersive fullscreen, a native
multiple-file selection dialog for FBX + textures, local storage and offline
music assets. The game uses WebGL as on the web. It is not a native Vulkan port.

## Build another signed release

Requirements (build machine only): JDK 17+ with javac, Python 3, Node/npm for
staging the pinned dependencies, Android SDK Platform 35 and Build Tools 35.0.0.
The SDK also accepts custom paths with `ANDROID_BUILD_TOOLS` and
`ANDROID_PLATFORM_JAR`. Alternatively specify a Java 8-compatible Eclipse
compiler jar in `ECJ_JAR`.

From the repository root:

```bash
export ANDROID_SDK_ROOT="$HOME/Android/Sdk"
export RELEASE_KEYSTORE="/absolute/path/to/nightshift-release.p12"
export RELEASE_KEY_ALIAS=nightshift
read -rs -p "Signing password: " RELEASE_STORE_PASSWORD; echo
export RELEASE_STORE_PASSWORD
# If your key password differs, export RELEASE_KEY_PASSWORD too.
./android/build-release.sh
```

This stages only runtime files and the required Three.js addon dependencies,
packages Rapier's embedded WASM module and game assets, compiles Java with
release D8, zip-aligns, signs, and verifies the APK. The result is
`android/dist/nightshift-release.apk`.
The build script never signs with a debug key. Keep your release key private
and reuse it for upgrades. Increase versionCode in AndroidManifest.xml for
subsequent releases. No signing key or password belongs in this repository.

## Verification

`apksigner verify --verbose --print-certs android/dist/nightshift-release.apk`
and `zipalign -c -p 4 android/dist/nightshift-release.apk`.

A browser test of the offline web payload can be run after staging it:
```bash
npm ci
npx playwright install chromium
python3 android/stage_web.py android/.build/assets/web
node tests/surface-browser.mjs
node tests/body-weather-browser.mjs
```
The browser tests check the device profile, Workshop controls, imported
models, particle pool and both GLSL and TSL (WebGL backend) surface shaders.
Running them does not require an Android device. Installation and actual
device performance still need to be tested on a physical Android phone.
