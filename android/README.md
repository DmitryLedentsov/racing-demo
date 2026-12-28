# Nightshift Android — online release APK (1.0.1)

The Android Activity opens the live game directly in a fullscreen landscape,
hardware-accelerated WebView:

`https://81-0-249-184.sslip.io:8443/index.html?android=2`

The page, relative JavaScript modules, workers, CSS and assets are served by
that HTTPS origin. Pinned dependencies on `https://cdn.jsdelivr.net` are also
allowed. The Android app requires internet access and a valid server TLS
certificate. Cleartext HTTP, the former loopback server and packaged offline
HTML are no longer used. There is deliberately no offline fallback. The web
edition in the project root is unchanged.

## Install the APK

Use `android/dist/nightshift-release.apk`, Android 8.0+ (API 26), an updated
Android System WebView/Chrome with WebGL 2 and a GLES 3-capable GPU. Allow
installation from your chosen file manager if prompted. Version code is 2;
install it as an update to the preceding version signed by the same key.
The app retains landscape touch controls, immersive fullscreen, the native
multiple-file selection dialog for FBX + textures and local storage.
Local storage is origin-specific: settings from the former HTTP loopback
origin will not automatically migrate to the HTTPS origin.

## Build another signed release

Requirements: JDK 17+ with javac, Python 3, Android SDK Platform 35 and Build
Tools 35.0.0. The SDK also accepts custom paths with `ANDROID_BUILD_TOOLS`
and `ANDROID_PLATFORM_JAR`. Alternatively specify a Java 8-compatible Eclipse
compiler jar in `ECJ_JAR`. No Node/npm installation is required for the APK.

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

The script builds the online-only Android wrapper, signs it with your release
key, verifies the signature and checks that no loopback server or offline web
payload is present. The result is `android/dist/nightshift-release.apk`.
Keep your release key private and reuse it for upgrades. Increase versionCode
in AndroidManifest.xml for future releases and update the versioned entry URL
in MainActivity and the corresponding check in check_release.py.

## Verify

```bash
apksigner verify --verbose --print-certs android/dist/nightshift-release.apk
zipalign -c -p 4 android/dist/nightshift-release.apk
python3 android/check_release.py android/dist/nightshift-release.apk
curl -fI 'https://81-0-249-184.sslip.io:8443/main.js?v=air1'
adb logcat -s Nightshift
```

The startup log must show the HTTPS entry above, not a localhost address.
If the old APK is still installed, check its version and update to 1.0.1.
Installation and actual gameplay need testing on a physical Android phone.

`stage_web.py` remains available for running the existing offline browser
regression tests only; it is not part of building the Android release.
