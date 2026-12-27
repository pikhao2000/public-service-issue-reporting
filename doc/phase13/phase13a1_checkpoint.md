# Phase 13A.1 — Assisted authority selection

## Recovery checkpoint

- Started on `feature/assisted-authority-selection` from `b502d93`.
- Reviewed prior routing and release checkpoints. Revision 4 documentation remains pending separately.
- Local scope only. No cloud configuration, deployments, live submissions or email sends are authorized.
- Design: opt-in readiness capability, fixed authority scope, private revisioned approvals, citizen declarations, held email and audited rollback.

## Implementation

| Area | Files and change |
| --- | --- |
| Readiness and validation | `functions-submission/index.js`, `functions-submission/assisted_routing.js`. Keep protocol 2 and add the optional version-1 assisted capability. Resolve eligible private directory records, validate current scope and revision when saving, and use the existing report transaction. |
| Rollback | `functions-authority/index.js`. The active-Admin-only `disableAssistedRouting` operation takes the exact revision. It disables the configuration and creates one deterministic audit in the same transaction. Identical retries return the existing audit. |
| Citizen and Admin clients | `lib/screens/home_page.dart`, `lib/screens/report_issue_page.dart`, `lib/services/firebase_backend.dart`, `lib/screens/admin_issue_page.dart`. The existing form uses the map pin, native address lookup, optional state clarification, a municipal jurisdiction selection where applicable and explicit service responsibility confirmation. Admin issue details show the declaration. |
| Tests | `test/general_routing_emulator.cjs`, `test/authority_routing_integration_test.dart`. Cover readiness compatibility, scope, contact privacy, the five initial authorities, old reports, audited rollback and form behavior. |

Assisted reports retain the existing `routing` object and add `routingMethod: "assisted"`, `assistedRoutingRevision` and `confirmedResponsibility: true`. These attributes record the Citizen's declaration. The coordinates are validated for format and retained with the report. Assisted selection makes no geometric jurisdiction claim. Verified general routing still uses approved polygons and server-side containment. The existing `emailLogs/attempt-1` is marked `held` with `holdReason: "assisted_authority_review"`. Real-authority forwarding stays disabled.

## Rollout proposal — pending approval

1. Record production callable revisions and verify that restricted pilot, controlled smoke and general routing are closed. Read the five existing private/public directory pairs and active categories. Compare contacts, services and coverage against the already reviewed directory, and check for partial or drifted records. Leave any unverified authority outside the initial revision. Do not change authority flags, directory contacts or historical data.
2. Deploy the two reviewed callable targets individually while assisted routing remains disabled.

   ```powershell
   firebase deploy --only functions:authority-management:saveAuthority --project fypdemo-7745f
   firebase deploy --only functions:submission-media:submitIssue --project fypdemo-7745f
   ```

   Verify the live revisions, and verify that the separately deployed attachment trigger and its Eventarc settings remain unchanged. No rules, secrets, IAM or billing changes are required by this implementation.
3. Under separate approval, use the authorized deployment operator to create the private `routingConfig/assisted` document with `enabled: false`, a unique `revision` and an `authorityFingerprints` map. Compute each digest with `authorityFingerprint` from the exact reviewed private snapshot. Eligible keys are `sepang`, `mbpp`, `tnb`, `unifi` and `sada`; begin only with the verified subset. The initial code caps Sepang to the reviewed Selangor jurisdiction, MBPP to its Penang jurisdiction, SADA to Kedah and TNB/Unifi to Selangor, Penang and Kedah. Verified service responsibility and complaint email must already exist in each reviewed record. Keep these digests and directory contact evidence private. Clients lack access to the configuration. There is no client-side activation operation.
4. Verify the compatible Android build against the disabled deployment, including legacy submission compatibility and no assisted entries in older client responses. When approved, atomically set `enabled: true` on the reviewed revision with a precondition on the configuration version, and record activation with the same authorized deployment operation in a private audit. Open a fresh form with an ordinary active Citizen to verify expected suggestions and a no-match. Stop and roll back on directory drift or unexpected visibility. Actual complaint submission requires its own approval.
5. Roll back through `saveAuthority` with `operation: "disableAssistedRouting"` and the exact revision. Verify the private flag, `adminLogs/assisted_routing_disable_<revision>`, disabled readiness, legacy flow and rejection of new assisted submissions from stale forms. Exact saved-ID retries remain available. Use a new revision for any future activation to preserve audit uniqueness.

Readiness uses one callable per fresh reporting form. With all five authorities and two categories, the assisted branch reads up to 12 document snapshots before retries: profile, pilot, controlled smoke, general, assisted, five authorities and two categories. A new assisted submission reads eight snapshots and writes three Firestore documents before media processing. Location, category, service and authority filter changes require no additional Firestore reads. Rollback reads three snapshots and writes two documents before retries. These are implementation estimates. Usage depends on request volume, transaction retries and attachments.

## Verification progress

- Android debug APK built from the local feature using isolated demo Firebase configuration.
- Focused Flutter suite passed 37 tests. It included matching, backwards compatibility, Android-style callable decoding, confirmation, map cancellation, invalidation and preserved draft fields.
- Firebase Emulator Suite passed both the existing verified-routing checks and the new assisted checks for all five authority IDs. It verified wrong state/jurisdiction/provider rejection, untrusted recipient and mode rejection, private configuration and reports, directory fingerprint drift, held email, legacy fallback and one atomic rollback audit.
- Flutter analysis reported three pre-existing lint notices in `admin_management_page.dart` and no new findings. Node syntax and scoped whitespace checks passed.
- The isolated Android APK signed in with a synthetic Citizen and opened assisted reporting against local Firebase. The first readiness attempt returned to Home. A later attempt opened the assisted form, and the emulator logged the authenticated callable. The exact client-side cause of the first attempt was not captured.
- During map testing the Android system stopped the app while installing a Google Play services update. Relaunching the same APK recovered the session. The real map picker accepted a Cyberjaya pin and Android's reverse geocoder supplied the address, Selangor and the Cyberjaya locality suggestion.
- Android showed Sepang after explicit jurisdiction and streetlight responsibility confirmation. Changing the service to Water supply at the same pin cleared Sepang and displayed the no-match message. The isolated Admin rollback succeeded, and a fresh Android form displayed the legacy Municipal Council field.
- Android screenshots are saved outside the repository as `phase13a1-sepang-match.png`, `phase13a1-no-match.png` and `phase13a1-legacy.png`. The Android walkthrough covered the Citizen flow. The other authority submission cases and Admin access were covered in emulators. The Admin label was reviewed in source, and was not exercised on Android.
- No production Firebase changes, live complaint submission, Gemini request or email delivery occurred. Credential and private information scans passed and local configuration remains excluded. The Phase 13B drafts and unrelated working-tree files were preserved.
