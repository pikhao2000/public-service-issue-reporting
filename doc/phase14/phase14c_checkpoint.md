# Phase 14C — Private distribution and optional update alerts

## Verified starting point

- The authorized OPPO A98 5G (CPH2529) reports Android 15 and installed package `com.example.issue_report`, version `1.0.1+2`.
- The installed base APK SHA-256 is `4991cf21b39a4492b8bfdfc97a4c44f10f63f564d0e4ee1578516852e415c6b1`. It matches the Phase 14B APK, whose verified permanent signing certificate SHA-256 is `9e2a7c20d8dd5f98a0c107b2c65c9e259770debbff828afd0e9552bca101e954`. The approved Maps restriction includes this signer's SHA-1.
- Phase 14B prepared the private `fyp-testers` group with zero invitees, releases or invitation links. Phase 14C subsequently received separate approval for one owner account, the App Testers API and one owner-only release.

## Local implementation

- The existing Android Profile page reads its version name and code from Android package metadata and displays them below Logout. This can work offline and adds no Flutter dependency.
- The native Firebase App Distribution Android beta SDK is pinned to `16.0.0-beta21` and included only when Flutter passes `--dart-define=FYP_TESTER_UPDATES=true` into the Android build. Default builds use an SDK-free implementation and display only version information. The full SDK is for private APKs and must be excluded from any Google Play build.
- In an opted-in cloud tester build, **Check for tester updates** uses the official SDK's consent and optional update flow. There is no startup check, forced update, retry loop or change to application authentication. The SDK may ask testers to sign in with the Google account used to accept their App Distribution invitation. An offline or failed check leaves the app usable and shows a brief message. This implementation does not request notification permission for Android download progress.
- Firebase's standard release notification emails remain the default distribution notification method. They work independently of the in-app SDK.

## Production configuration proposal

1. Read-only verification confirmed the existing Android registration in `fypdemo-7745f` matches the package and the ignored Android Firebase client config. Use that existing app and group. Leave the group empty until the tester list is approved.
2. `firebaseappdistribution.googleapis.com` was already enabled. The exact existing Firebase Android client key already allowed the App Testers API. The owner-only test enabled `firebaseapptesters.googleapis.com` without a key restriction change. The separate Maps key, application credentials, billing, IAM and backend deployment settings were preserved.
3. Use built-in distribution email notifications. For the controlled test, seek approval for owner-only access and the specific APK releases before testing any remotely delivered update. No public invitation link is needed.

[Firebase Android SDK setup](https://firebase.google.com/docs/app-distribution/set-up-alerts?platform=android) · [Firebase App Distribution troubleshooting](https://firebase.google.com/docs/app-distribution/troubleshooting?platform=android) · [Firebase CLI distribution](https://firebase.google.com/docs/app-distribution/android/distribute-cli)

## Reproducible release process

1. Record the reviewed Git revision. Increase `pubspec.yaml` from `1.0.1+2` to the next unused code (proposed owner test build `1.0.2+3`). Keep `com.example.issue_report`, the permanent signer, `LOCAL_FIREBASE=false`, and approved routing identifier `phase13a2-assisted-pixel6a-v1`. Review the highest existing App Distribution or owner test version before choosing a subsequent code.
2. Use the existing ignored masked PowerShell signing helper from the repository. Its owner-test mode retains both versioned APK artifacts. Leave the tester Dart define absent for ordinary APKs.

   ```powershell
   & ./build/phase14b/sign-and-build.ps1 -OwnerUpdateTest
   ```

   On another workstation, restore the ignored `android/key.properties` with the working keystore path and alias and the authorized `firebase.android.json`. Supply the two signing password environment variables through a local masked prompt and clear them afterward. For the current source version, the tester build command is:

   ```powershell
   flutter build apk --release --no-pub --target-platform android-arm,android-arm64 --dart-define-from-file=firebase.android.json --dart-define=LOCAL_FIREBASE=false --dart-define=AUTHORITY_ROUTING_BUILD=phase13a2-assisted-pixel6a-v1 --dart-define=FYP_TESTER_UPDATES=true
   ```

3. Verify the signed ARM APK against the Phase 14B certificate and inspect its version, ABIs, checksum, cloud options, approved routing marker, and provider-credential scan. Retain the artifact and release notes privately with its version and SHA-256. Preserve an offline encrypted backup of the same signing key.
4. Once the owner approves a release and its recipients, distribute that exact verified APK. Use a reviewed release-note file and the existing Firebase Android App ID. App Distribution itself is listed as no-cost. Testers can still generate normal usage of existing backend services.

   ```powershell
   firebase appdistribution:distribute "<verified-signed-apk>" --app "<existing-Firebase-Android-App-ID>" --groups "fyp-testers" --release-notes-file "<reviewed-notes>" --project fypdemo-7745f
   ```

## Controlled OPPO update plan

1. With approval, install the signed code-3 APK in place using ADB with the normal replace flag. Recheck the phone's current version and signer first. Compare the installed checksum afterward. Verify the existing sign-in, navigation, Profile version and a read-only Maps/assisted selection flow. Do not clear data, reinstall an older version, upload evidence, submit reports or call Gemini.
2. In code 3, check the version while offline and try the tester update action. Confirm that the failure or timeout leaves the app usable. Reconnect and use the invited owner's App Distribution Google account when prompted.
3. With separately approved owner-only release access, distribute the next same-signed, higher-code APK (proposed code 4). Open Profile on code 3, check for the update, verify it can be declined, then accept and install it in place. Confirm Profile shows the higher code and the existing application session and data are retained. Verify the Firebase release notice separately.
4. If an update fails, keep the existing app installed and inspect the signer, code, recipient access or API configuration. No actual tester invitations, APK uploads, or owner-device update have occurred in this phase.

[Firebase pricing](https://firebase.google.com/pricing)

## Local verification and stopping point

- Android debug Kotlin compilation succeeded with the tester SDK and again with the default configuration. The default runtime dependency graph contains neither App Distribution module.
- Six targeted Flutter tests passed, including two new Profile tests covering installed version visibility, tester-only opt-in, and recovery after a failed check. Focused Flutter analysis reported no issues.
- The OPPO remains on the verified Phase 14B release. Signed tester build, enrollment, real SDK delivery, offline behavior on the physical device and upgrade retention are pending the approved owner-only test. No production settings, tester lists or APK releases changed.

## Approved owner-only update test — in progress

- Owner approved the single App Testers API enablement, private personal-account enrollment, a code-3 in-place bootstrap and an owner-only code-4 Firebase release. No external testers or public links are authorized.
- Verified project `fypdemo-7745f` (`231293670491`) and enabled only `firebaseapptesters.googleapis.com`. A subsequent service listing verified it enabled.
- No code-3 or code-4 APK existed at preflight. The source version is now `1.0.3+4`; the signing helper can create the intentional same-source bootstrap `1.0.2+3` and candidate `1.0.3+4` in one masked-password session. It retains the code-2 baseline and skips any existing owner artifacts for independent verification.
- Owner account input is handled through a separate masked PowerShell prompt. The helper does not write the address or token to local files and verifies that the private group contains exactly the provided account, with no links and no releases at enrollment.

- Retained the existing signed code-2 APK as `build/app/outputs/flutter-apk/phase14b-fyp-cloud-arm-v2.apk` and independently verified its checksum. The owner APK verifier is ready to check the same signer, tester SDK manifest entries, version, ARM ABIs, cloud markers and credential scan for codes 3 and 4 without rebuilding.
- At the latest independent check, `fyp-testers` still had zero members, releases and invite links. Owner masked email and key-password prompts are pending. No new APK has been installed or distributed.
- Resume in this order: verify code-3/4 artifacts and the owner-only membership, install and checksum-verify code 3 in place, release exactly code 4 to `fyp-testers`, then capture the owner’s result after the USB cable is disconnected. An eventual ADB version/checksum read can follow the wireless update and does not perform it.

### Owner enrollment verified; owner APK builds blocked before signing

- The local private enrollment marker was present, and an independent cloud read confirmed exactly one member, zero releases and zero invite links in `fyp-testers`.
- The OPPO still has the verified code-2 APK and original installation time. No code-3 or code-4 APK was present.
- The owner-build helper stopped before signing when .NET resolved a relative APK backup path against its process working directory. Fixed the helper to stream the absolute PowerShell-resolved path and verified the retained code-2 APK plus both signing files while deliberately setting the process working directory elsewhere.
- Await masked entry for the corrected build helper. No account enrollment, API setup, signing-key generation, install or distribution was repeated.

### Owner APKs built; rejected during SDK verification

- The code-3 and code-4 APKs were signed, but their manifests and DEX contained no Firebase App Distribution SDK. Both artifacts are retained for diagnosis under their original names. Neither was installed or distributed.
- The owner builds did not select the SDK through the process Gradle property. Changed the opt-in to an explicit Flutter Dart define that is decoded by the Android Gradle build. The helper now retains corrected owner artifacts under `phase14c-fyp-owner-sdk-arm-v3.apk` and `phase14c-fyp-owner-sdk-arm-v4.apk`.
- Remote state remains one verified enrolled owner, zero releases and zero public invite links. The OPPO remains on the verified code-2 installation with its original app ID, data directory and installation time.

- With the corrected Flutter flag, the release runtime dependency graph includes both official Firebase App Distribution modules. The release manifest task also confirmed the official SDK installer activity. The corrected signed owner artifacts are pending the owner's masked signing input. No installation or private release was performed with the initial artifacts.

### Independently verified corrected owner APKs

- Code 3 / `1.0.2` SHA-256 `a257e0a26dce8b861b1e4c3a0af9bbc9a98243c7927645b8c723447b6f2683ea`.
- Code 4 / `1.0.3` SHA-256 `66c12895f11ed8f53a1fb4122e682aaec1334f15bfb2ab27f791aad7aa637cb3`.
- Both APKs match the permanent release certificate and expected package, contain full Flutter runtime libraries for ARM64 and ARMv7, and contain the expected Firebase app ID, project and assisted-routing build marker. The Maps configuration and provider credential scan passed.
- Both APKs package the Firebase App Distribution installer and sign-in activities, Registrar and update bridge. The earlier ARM verification rejected an auxiliary x86_64 AndroidX DataStore library brought by the tester SDK. It is not an x86_64 Flutter runtime. The revised verifier checks the complete ARM runtimes and allows only that identified auxiliary library for tester builds. No rebuild was made.
- The group independently showed one enrolled member, zero releases and zero public invite links before code-3 installation.

### Code 3 bootstrap installed

- The OPPO accepted the in-place update after its ColorOS confirmation. Installed base APK SHA-256 matches the verified code-3 file. Android retained app ID, data directory and first installation time, and the app cold-launched successfully.
- The available foreground UI metadata did not establish whether an existing Citizen session resumed. The owner was asked to verify that directly without signing in again.
- The first release-list probe returned NOT_FOUND before any APK upload, while the exact Firebase Android registration and App Distribution app metadata existed and the verified group had no releases. The first-release path now accepts only that specific pre-upload state and requires a successful independent post-upload release listing.

### Code 4 private release verified

- Firebase CLI succeeded and a separate Firebase App Distribution read confirmed version `1.0.3` / code `4`. Group `fyp-testers` has one member, one release and zero invitation links. Only the exact verified code-4 artifact was released. The private release identifier is retained in the ignored local distribution status file.
- The owner has the wireless walkthrough. Open the code-3 app and check session continuity, accept the Firebase invitation with the enrolled Google account, unplug USB and use **Profile → Check for tester updates** while connected to Wi-Fi. After code 4 opens, confirm Profile shows the higher version and existing signed-in data are accessible. An ADB version/checksum read can follow only after the owner reports a completed wireless install.
- No additional enrollment, API enablement, key generation, rebuild, uninstall or data clear took place. Code-4 download and installation and account session/data content checks await the owner.

## Final owner acceptance result

- The owner confirmed that the wireless update from `1.0.2 (3)` to `1.0.3 (4)` succeeded and the existing login session stayed active without signing in again.
- After USB was reconnected, a read-only Android check reported package `com.example.issue_report` and version `1.0.3` / code `4`. The installed base APK SHA-256 exactly matched the verified code-4 artifact and its permanent signer. The Android app ID, app-data directory and first installation time were also unchanged.
- The owner had not checked the content of My Issues at the time of the session-retention confirmation. This functional data check is separate from Android's verified package-data retention.
- Codes 2, 3 and 4 and the permanent signing material remain in their existing private locations. No second wireless update, external invitation, release upload, billing change or backend deployment was performed while closing this phase.
- The [Phase 14D private tester plan](phase14d_tester_plan.md) is ready for approval.
