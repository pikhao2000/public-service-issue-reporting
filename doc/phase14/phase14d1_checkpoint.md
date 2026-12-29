# Phase 14D.1 — Report submission form hotfix

## Baseline and reproduction

- The latest and only App Distribution release observed in production was Android `1.0.3`, version code `4`. The retained tester APK has SHA-256 `66c12895f11ed8f53a1fb4122e682aaec1334f15bfb2ab27f791aad7aa637cb3`. The matching reviewed Android source checkpoint is `9ef4ba4`; its report form is byte-identical to integrated main. The tester screenshots show the failure and the before/after category but do not contain an installed-version screen.
- The active `submitIssue` revision `submitissue-00006-xak` was verified read-only. Its immutable source entrypoint matched the repository. It accepts a trimmed nonempty title up to 120 UTF-16 code units. It rejected an empty title with the same error shown by the tester, without a report or email write. The unchanged callable accepted the exact title `Broken light` with the supplied description and valid assisted choices in isolated Firebase.
- On the original report screen, a 390 × 700 widget reproduction selected Infrastructure, confirmed the Cyberjaya map pin and Sepang selections, then scrolled to Submit. The captured submission contained an empty title and the category label was absent after scrolling back. Lazy list disposal removed offscreen FormFields from validation and saving, and discarded the category dropdown's local state. The text controller and independent routing fields still made the other values appear retained.

## Correction

- The bounded report form now keeps its FormFields mounted while scrolling. This preserves validation, saving and dropdown selections in the same form without adding a second copy of its state or changing route invalidation.
- The title field now checks the same trimmed 120-character maximum as the callable, with a specific inline message for an overlong title and the existing required-field guidance for blank input. Validation scrolls to the first invalid field.
- Keep the existing request ID for the same open form. The callable reuses the existing report and email entry across retry, and Storage uploads use the same numbered paths and skip existing objects. No backend code, rules, recipient configuration or production data changed.

## Local verification

- The new assisted regression failed on the unchanged form with `("", 0)` for outgoing title and visible Infrastructure label, then passed after the fix with `("Broken light", 1)`. It also verifies the address, pin, category, service, authority, responsibility confirmation and description remain usable on retry.
- **22 Flutter tests passed**, including the assisted and legacy small-screen scenarios, blank and overlong title feedback, photo retention after simulated failures, map selection/reverse geocoding with test callbacks, category and service switching, mocked Gemini drafts, and the Admin preview workflow. Focused analysis reported no issues.
- The isolated assisted routing emulator scenario verified the empty-title rejection, the corrected same-ID submission, one held email, and the existing authorization and routing guards. In a fresh emulator session, the submission and Storage suite passed for both image and MP4 attachment metadata, retry idempotency, authenticated media access and audited Admin verification/withdrawal. The MP4 fixture verifies upload and metadata rather than playback. A shared-fixture run of the two suites caused routing setup to collide; the affected suite passed in its own isolated session.
- The hotfix was not signed, built into a new APK or tested on a physical device. Emulator and widget results are separate from eventual tester-device acceptance.

## Proposed tester release — approval required

- Source version `1.0.4+5`, application ID `com.example.issue_report`, cloud project `fypdemo-7745f`, assisted build identifier `phase13a2-assisted-pixel6a-v1`, and tester-only Firebase App Distribution update support.
- Use the existing permanent release key with SHA-256 certificate fingerprint `9e2a7c20d8dd5f98a0c107b2c65c9e259770debbff828afd0e9552bca101e954`. Verify the highest release code again before signing. Use the existing masked signing workflow and include the tester flag in the signed owner candidate:

  ```powershell
  flutter build apk --release --no-pub --target-platform android-arm,android-arm64 --dart-define-from-file=firebase.android.json --dart-define=LOCAL_FIREBASE=false --dart-define=AUTHORITY_ROUTING_BUILD=phase13a2-assisted-pixel6a-v1 --dart-define=FYP_TESTER_UPDATES=true
  ```

- Verify the code-5 output's signer, package, version, ARM runtimes, cloud identity, SDK installation components, checksum and credential scan before any upload. Verify an owner-only in-place update and confirm the app receives and preserves form inputs in a separately approved test. Keep production forwards disabled. Do not submit test reports to production.
- Release note: Fixed report submission after scrolling on smaller screens, preserved category and draft inputs when submission fails, and added clearer title length guidance.
- This is a Flutter APK update only. No backend deployment is needed. Stop before signing or distribution. Phase 15B remains paused with its dataset and results untouched.
