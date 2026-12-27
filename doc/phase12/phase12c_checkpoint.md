# Phase 12C Android release verification

## Starting state

- Reviewed the Phase 12A matrix, build and security reports and the completed Phase 12B record. Application candidate is `459aa7e` on `feature/location-aware-authority-routing`; main is `a8451f2`. Preserve existing unrelated working-tree files. The previous acceptance APK was a debug build against isolated Firebase. The previous Android Maps test remains separate from the new camera and video checks.
- Fresh x86_64 debug build uses `demo-fyp-routing`, synthetic Firebase app settings, and `LOCAL_FIREBASE=true`. General routing is disabled in the local fixture to exercise existing legacy reporting. No production Firebase configuration or Maps key is copied into this media test build. The production-connected Pixel 6a AVD and app data are outside this test. Started the existing `Medium_Phone_API_36.0` AVD read-only, without snapshots, with the virtual back camera and front camera disabled. No signing key is created.
- Reused the isolated Firebase Auth, Firestore, Functions and Storage fixtures and their mock Gemini handler. The media exercises use synthetic accounts and the emulator virtual scene.

## Fresh build and installation

| Field | Verified value |
| --- | --- |
| Source and toolchain | `459aa7e`. Flutter 3.35.1, Dart 3.9.0, Java 22, existing Gradle wrapper. Android compile and target SDK 36, minimum SDK 24. |
| Artifact | `%TEMP%/fyp-phase12c-device/phase12c-debug.apk`, Flutter debug x86_64, package `com.example.issue_report`, version `1.0.0` / code `1`. Built with `flutter build apk --debug --no-pub --target-platform android-x64 --dart-define-from-file=<temporary-demo-config>`. |
| APK SHA-256 | `6a91537cf5b63e495f9bf28a1ccabf5128f5b9ae3225862ced895a7a22423e2e`. The actual installed `base.apk` was pulled and independently matched. |
| Existing debug certificate | SHA-1 `2426e6eed220651c7d38602f8d92a4bcb8667a66`. SHA-256 `d66fe96032247076425e66d22d9052f1614c12cb90b04f75c391257d4ecac349`. |
| Runtime isolation | Only the read-only AVD at `emulator-5556`. The installed Dart kernel contains the demo project, current Gemini/account callable references and evidence viewer. The live project ID was absent. Firebase routes through the Android emulator host alias to local Auth 9099, Firestore 8085, Functions 5001 and Storage 9199. |

The first sandboxed emulator start lacked access to SDK lock files. The isolated AVD was restarted with normal SDK access. No changes were made to the production-connected AVD or its app.

## Media walkthrough checkpoint

- A synthetic Citizen signed in to the installed APK and opened the legacy report form through the demo readiness response. The delegated Android Camera captured a virtual-scene image, showed the native preview with Done/Retake/Cancel, and returned the confirmed JPEG as a form attachment. Evidence is `phase12c-camera-capture-preview.png`.
- With Android camera access turned off on the test AVD, the delegated capture path displayed the system’s **Unblock device camera?** dialog. Evidence is `phase12c-camera-privacy-denial.png`. This checks Android’s system sensor denial. The app delegates capture and its manifest does not request its own Camera permission.
- Removed the JPEG from the report form. On cancellation with camera access blocked, the stock Camera reported that it could not connect. Dismissing that Android dialog returned to the same report form with the entered title intact and no attached JPEG. Restored the isolated AVD camera setting before the video test. Evidence is `phase12c-camera-cancel-retained.png`.
- `flutter test --no-pub test/authority_routing_integration_test.dart --reporter expanded` passed all 14 focused tests, including mock draft application and legacy/routed form transitions. No test suite from an unchanged earlier phase was repeated in full.
- Recorded a 703,870-byte MP4 of the Android emulator virtual scene. Accepted the Camera result and submitted one local synthetic complaint with the video and no photo. My Issues showed the complaint as Pending. The Storage emulator and attachment trigger produced the matching video metadata. The authenticated loopback probes returned 200 for the owner and Admin and 403 for the unrelated Citizen across the pending report, attachment document and video object.
- On Android, both the owner and an authorized Admin opened the linked MP4 and observed the running player with its Pause action. The owner had one `issue-attachment-*` app-private cache directory while viewing. Both accounts had zero such directories after Back. The owner opened a synthetic metadata row with no corresponding Storage object and saw **This attachment is no longer available**, with normal Close/Back navigation. Evidence is `phase12c-video-owner-playing.png`, `phase12c-video-admin-playing.png` and `phase12c-video-missing.png`.

### Recovered acceptance evidence

| Check | Result | Layer and evidence |
| --- | --- | --- |
| Camera preview and optional image | PASS | The native JPEG confirmation returned an attachment, which was removed. With camera access blocked, cancelling and dismissing the native error preserved the draft title. The final submitted Android report used only the MP4. |
| Camera-based mock draft | PASS | Android captured a synthetic image, showed the consent dialog, called the local stub and applied title, category and description with **Use draft only**. The screenshot `phase12c-camera-mocked-draft.png` shows the populated form without the photo. `firebase.log` records the local callable. No second report was submitted. |
| Video validation and five-file cap | PASS at tested layers | Native camera completed one small MP4 and the report form accepted and uploaded it. Reused the Phase 12A exact-rule tests that denied unsupported video MIME, oversized files and the sixth slot. The interrupted optional Android six-picker test produced no result. File content inspection and arbitrary video gallery import are outside this result. |
| Pending video access | PASS | The unrelated Citizen received HTTP 403 for the report, metadata and Storage object. Owner and Admin received HTTP 200 with the same MP4 bytes and played the video on Android. |
| Approved video access | PASS | The Admin verified the report through the Android workflow. The separate Citizen then received 200 for all three resources and played the clip from Home. `phase12c-video-approved-citizen-playing.png` shows Pause during playback. The player was closed before withdrawal. |
| Withdrawn video access | PASS for new reads, PARTIAL for Home refresh | An authenticated demo Admin submitted the existing atomic rules-governed rejection and withdrawal with its linked audits. The report became `rejected` / `removed`. The unrelated Citizen again received 403 for the report, metadata and Storage bytes. Owner and Admin retained access. The already-open Home session still displayed the previously loaded card during the observation window. Feed refresh after restart and immediate revocation of already-downloaded bytes were not verified. The observed card does not establish continued server access. |
| Session cleanup | PASS for infrastructure closure | Prior steps signed out the owner and Admin before switching accounts. Recovery found the read-only AVD and all demo listeners stopped. The final observer's app-level Logout could not be clicked after interruption. No AVD snapshot was saved, no temporary server remains, and the temporary synthetic credential file was removed. No production app data or session was touched. |

Recovery reused the verified APK, screenshots and tool results. No Android/Firebase emulator restart, rebuild, extra capture, extra complaint, duplicate upload, production inventory rerun or regression rerun was needed. The evidence PNGs and APK remain outside Git.

## Cloud compatibility and readiness

Read-only metadata returned seven ACTIVE deployed entry points. Revisions match Phase 12B. No production endpoint was invoked in this phase.

| Deployed entry point | Verified revision | App contract and evidence |
| --- | --- | --- |
| `submitIssue` | `submitissue-00004-ciw` | Receives report payloads and routing readiness requests. Historical controlled production submission includes one PNG. General geographic routing stays disabled. |
| `recordIssueAttachment` | `recordissueattachment-00002-xaq` | Storage finalization creates attachment metadata. This is a trigger, not an Android callable. Historical production evidence covers PNG and authenticated owner/Admin image viewing. |
| `draftIssueFromImage` | `draftissuefromimage-00002-miw` | Historical Gemini smoke passed with the approved pilot account. Phase 12C uses a mock only. |
| `saveAuthority` | `saveauthority-00007-yig` | Existing audited directory management and historical restricted routing pilots. No pilot or new directory activation is approved here. |
| `previewComplaintEmail` | `previewcomplaintemail-00001-gax` | Phase 12B demonstrated live Citizen denial and approved Admin access to a held preview. Normal forwarding remains disabled. |
| `sendComplaintEmail` | `sendcomplaintemail-00002-qul` | Historical controlled inbox result only. Current server is a controlled-send revision with an expired window. Normal authority forwarding and the local webhook reconciliation implementation are unavailable in production. |
| `setCitizenAccountStatus` | `setcitizenaccountstatus-00001-xir` | Deployment and unauthenticated denial verified in Phase 12B. State-changing Admin operations and atomic audits verified with synthetic accounts only in the emulators. |

Phase 12A Android and emulator results cover registration, login, profiles, submissions, My Issues, Maps and reverse geocoding, authorized visibility and votes. Existing reporting, moderation and voting use a rule-governed fallback for unavailable `moderateIssue`, `updateIssueStatus` and `setIssueVote` callables. `findPotentialDuplicates` is missing in production, so advisory suggestions may be empty. Same-ID protection remains in the report submission callable. `addIssueComment`, `moderateComment` and `queueEmailRetry` are not deployed and have no corresponding live write fallback. The local demo results do not establish production video playback, geographic general routing or normal email forwarding.

## Signing and distribution

| Option | Compatibility and use |
| --- | --- |
| Existing debug-signed build | Suitable for a supervised FYP demonstration on the prepared isolated Android emulator. It uses only the existing development certificate. The Phase 12C APK is specific to loopback demo Firebase and omits the Maps key. For a separately approved cloud demo, build with the existing ignored cloud configuration and the same certificate. An in-place update on the existing package needs the same signer and a compatible version code. |
| Independently distributed release APK | Requires approval of the distribution signer, private key custody, a release build and verification against the intended Firebase Android app and Maps restrictions. Current Gradle `release` uses the debug signing config. A different certificate normally blocks an in-place update under `com.example.issue_report` unless a supported signing lineage applies. Uninstalling would remove app data and local sessions. A separately approved package can coexist, but requires its own Firebase registration and fresh sign-in. |

Use the verified debug APK for the supervised FYP demo if the assessor accepts a local emulator demonstration. An independently installable release APK is necessary only if the hand-in or distribution requirements call for it. Those requirements were not independently supplied. Do not uninstall the existing app or overwrite its runtime configuration. [Android signing and update compatibility](https://developer.android.com/studio/publish/app-signing) · [Maps Android key restrictions](https://developers.google.com/maps/documentation/android-sdk/get-api-key)

If independent signing is approved, use an owner-controlled keystore and keep an encrypted recovery copy and separate password storage outside the repository. Supply `storeFile`, `storePassword`, `keyAlias` and `keyPassword` through an ignored `android/key.properties` or an approved private build secret. Add a `release` Gradle signing config wired to those values and make the release build fail when they are absent. Back up the key before distributing the first APK. Record the SHA-1 and SHA-256 certificate fingerprints with `apksigner verify --print-certs`, then separately approve registering the distribution package/certificate with Maps and any certificate-bound Firebase integrations. Verify the intended Firebase app ID/project, set `LOCAL_FIREBASE=false`, increment the version code for an update, and build `flutter build apk --release --dart-define-from-file=<private-cloud-config>`. Test the result on an isolated device first. No signing configuration or restriction was changed here.

## Final decision

Ready for the supervised, isolated Android FYP demonstration with mocked services and the documented evidence. Production distribution remains pending an approved signer, a distinct production configuration, and an install/upgrade check. Physical camera behavior and production MP4 playback remain unverified. Production feature gaps include geographic general routing, normal authority forwarding, webhook reconciliation and the callable-backed controls listed above. Neither production configuration nor Android application code changed. Preserve these boundaries for Phase 13A. This checkpoint alone is the Phase 12C Git scope. No remote push or merge is authorized during this phase.
