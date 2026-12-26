# Phase 12A Android acceptance build record

| Field | Verification |
| --- | --- |
| Source | `a6cc0b1223a5518e1a441d1b7f41e1cdb33930cc` on `feature/location-aware-authority-routing`. Application, Android build configuration and dependency lock had no local edits. The later Phase 12A files are tests and documentation. |
| Build | Fresh Flutter **debug** Android x86_64 acceptance APK. The debug Android manifest permits cleartext connections to isolated emulator ports. This is the FYP demo acceptance artifact, not a production-distribution build. |
| Toolchain | Flutter 3.35.1 stable, Dart 3.9.0, JDK 22 and Node 22.18.0 for the local Functions runtime. Existing Gradle wrapper and locked dependencies. |
| Firebase | `demo-fyp-routing` exclusively. Android host alias `10.0.2.2`; Auth 9099, Firestore 8085, Functions 5001 in `us-central1`, Storage 9199. `LOCAL_FIREBASE=true`, `LOCAL_GENERAL_ROUTING=true`. Synthetic Firebase identifiers and key-format placeholder. |
| Maps and providers | Existing restricted Maps SDK configuration reused privately for the Android native picker. Native Maps/geocoder behavior is separate from demo Firebase. Workflows that stub map selection or geocoding are labelled in the matrix. Gemini and Resend are local-only callable fixtures with no external provider adapter. |
| Output | `%TEMP%/fyp-phase12a-device/phase12a-debug-acceptance.apk`. Generated APK SHA-256 `f5d36be2e7e7f87b75613991410579bd0d84874c17b9732de9e0f11e2947d46c`. |
| Installation | Installed only on the read-only, no-snapshot `Medium_Phone_API_36.0` AVD at `emulator-5556`. Pulled the actual installed base APK and independently matched its SHA-256. Inspected the installed Dart kernel for the general-routing revision, authority/no-match text, email preview, account-management callable and demo project markers. The production app and its sessions were left alone. |

Reproduction inputs are the named commit, existing lockfiles and installed versions above, the package's existing debug signing setup, a host-only demo emulator configuration, and a temporary ignored or off-repository Dart-defines JSON. It must contain fake Firebase values in valid SDK formats, the demo project ID, both local flags and optionally the existing authorized Android Maps configuration. The synthetic route polygons and provider mocks live only in the test environment. The exact build command was:

```powershell
flutter build apk --debug --no-pub --target-platform android-x64 --dart-define-from-file="<private temporary demo config>"
```

The recorded checksum verifies this build's installation. A different SDK, development signing key, key configuration or build environment can produce a different byte digest. The existing Gradle release variant uses debug signing. Separately approve production signing/configuration and validate the signed artifact on a test device before distribution. Do not reuse the local Firebase build as a cloud build.
