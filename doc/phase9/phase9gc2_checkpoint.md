# Phase 9G-C2 restricted routed submission checkpoint

Baseline: `feature/location-aware-authority-routing` at `f4c9976`. The last production check confirmed that cycle `01c3f94e-fe19-4371-85ad-00fae4759fc0` is disabled. All work in C2 is local. No inbox was supplied, and no new account, authority, report, deployment, or email was created.

## Implemented behavior

`saveAuthority` adds audited prepare, enable and disable operations for a separate smoke configuration. Normal routing must be disabled on its audited predecessor. The approved Citizen and Android build use the existing runtime bindings. The configured owner-confirmed email is checked only by the test path. The ordinary authority editor and import path reject the reserved ID. The test fixture has a 20-minute window from activation and cannot be reopened after disable.

`submitIssue` exposes only the synthetic authority to the approved account and build while the test is enabled and unused. It validates Infrastructure, Municipal streetlight, Selangor, Sepang district, the existing Cyberjaya routing identifier and a pin within 0.004 degrees of (2.92242, 101.65433). The coordinate tolerance is for the synthetic fixture. It makes no claim about official jurisdiction. The first request ID is reserved in the same transaction as the report, status log and held email. Different IDs cannot reserve the allowance concurrently. Identical owner retries with the original build remain valid after closure, for an interrupted attachment upload. Changed replays are denied.

## Exact proposed production records

| Path | Fields or changes |
| --- | --- |
| `publicAuthorities/fyp-controlled-routing-smoke-v1` | `authorityName: "TEST ONLY — FYP Controlled Inbox"`, `shortName: "FYP Test"`, `state: "Selangor"`, `jurisdiction: "Cyberjaya synthetic fixture"`, `isActive: false`, `testOnly: true`. |
| `authorities/fyp-controlled-routing-smoke-v1` | Same public fields plus `complaintEmail` from the approved private runtime binding and `recipientSource: "owner_confirmed"`. No official evidence or eligibility claims are stored. |
| `routingConfig/controlledSmoke` | Server-generated `cycleId`, exact `previousCycleId`, bound `citizenUid` and `build`, fixed `authorityId`, private `inboxDigest`, `enabled: false`, `closed: false`, `issueId: null`, and `expiresAt: null`. Enable sets a deadline and `enabled: true`. Submit reserves `issueId`. Disable sets `enabled: false` and `closed: true`. |
| `adminLogs/controlled_routing_smoke_{cycleId}_{prepare,enable,disable}` | Deterministic Admin audits with transition, config ID, cycle, test authority, actor and timestamp. Prepare also records the normal pilot predecessor. The address is omitted. |
| `issues/{requestId}` | Existing report fields plus `testOnly: true`. Initial state is `pending / pending_review`, with `aiAssisted: false`. |
| `issues/{requestId}/emailLogs/attempt-1` | Server-resolved recipient, `deliveryStatus: "held"`, `testOnly: true`, `holdReason: "controlled_smoke_no_delivery"`, and `sentAt: null`. The unchanged retry callable requires both a failed attempt and an active authority. The held entry is denied, and even a failed fixture attempt is denied because the test authority remains inactive. |

Prepare takes `{"operation":"prepareControlledRoutingSmoke","previousCycleId":"01c3f94e-fe19-4371-85ad-00fae4759fc0","confirmInboxOwnership":true}` if that exact production predecessor still matches. Enable and disable take `{"operation":"enableControlledRoutingSmoke","cycleId":"<prepared-cycle>"}` and `{"operation":"disableControlledRoutingSmoke","cycleId":"<prepared-cycle>"}`. Set `AUTHORITY_SMOKE_RECIPIENT` privately on `saveAuthority` only after the mailbox owner approves and confirms the address. No email password, Gmail login or sender credentials are needed.

## Publication guard required before production

The current Firestore rules leave pending reports private but allow an authorized Admin to publish them by direct approval or verification. The tracked rules remain unchanged. Before the live test, request approval for exactly these two replacement lines in a separate Firestore rules candidate:

```text
allow update: if admin() && resource.data.get('testOnly', false) == false && validStatusUpdate();
allow update: if admin() && resource.data.get('testOnly', false) == false && validFeedApproval();
```

This guard preserves the existing feed query and status behavior for ordinary reports. The test stays in `pending_review` for existing Storage upload rules. Confirm that the legacy privileged moderation callables remain undeployed before activation. If they are ever brought back, they must independently protect these reports because Admin SDK calls bypass Firestore rules.

## Deployment plan after separate approval

1. Verify the currently deployed rules baseline and save a private rollback copy. Publish only the separately approved, tested two-line candidate using `firebase deploy --only firestore:rules --project fypdemo-7745f` from its dedicated configuration. Confirm the exact published rules.
2. Deploy the revised callables separately with `firebase deploy --only functions:authority-management:saveAuthority --project fypdemo-7745f` and `firebase deploy --only functions:submission-media:submitIssue --project fypdemo-7745f`. Verify deployed archives, revisions and preserved runtime settings. Existing APK, Storage rules, retry callable, Eventarc trigger and Gemini deployment require no changes.
3. Check the reserved ID, configuration and audits for collisions. Prepare the disabled test and verify exactly the proposed records. Activate it only after the separately approved one-report smoke test is ready.
4. On the existing APK, use the title “TEST ONLY — FYP routed streetlight smoke test”, editable description “Synthetic test fixture. No defect or action requested.”, the Cyberjaya pin and reverse-geocoded address, and the dedicated test authority. Attach only `phase9gc2-synthetic-streetlight.png`. Stop if the selected authority or runtime scope differs. Submit once without Gemini.
5. Verify one issue, status record, held attempt, PNG object and attachment metadata record. Confirm the recipient privately and verify pending privacy, owner/Admin access and unrelated Citizen denial. If upload is interrupted, retry from the same open form with the same request ID and original inputs.
6. Disable the exact cycle and verify its audit and continued absence from legacy and ordinary routing. Preserve the issue, attachment, queue record and audits. Keep the publication guard while the test issue is pending. Do not send an email.

Expected first-attempt use is 13 Firestore writes, about 40 Firestore reads for lifecycle/readiness/submission/finalization, 2 Auth lookups, one Storage upload of the 5,875-byte PNG and one finalize event. UI, security rule reads, verification, retries, viewing and deployment artifacts add usage.

## Verification

- All 33 Flutter tests passed, including the stubbed Gemini draft and routed submission payload. Flutter analysis reported only the three existing informational lints in `admin_management_page.dart`.
- The local Auth, Firestore, Functions and Storage emulators passed both with the unchanged rules and with the proposed two-line guard. The guard run denied both an audited feed approval and a verification-driven publication of the synthetic report. Ordinary moderation continued to pass.
- The controlled flow verified unauthorized and unsupported callers, tampered recipients, out-of-scope routes, expiry, concurrent new IDs, one private issue and attachment, one held attempt, denied Citizen and Admin retries, identical post-rollback retry, denial of edited replay, and exactly one audit per transition. Existing legacy and ordinary routed submissions passed. The local retry check loaded the actual existing retry handler without adding any sender.
- The app source, tracked security rules, IAM, billing, artifacts and existing production services were unchanged. Node syntax and Git whitespace checks passed.

## Approved production continuation

- The user explicitly confirmed ownership of the controlled recipient and approved the exact guard, both targeted releases and one live synthetic report. The private recipient is omitted here.
- Read-only inventory found only submitIssue, saveAuthority, draftIssueFromImage and recordIssueAttachment among Cloud Functions and Cloud Run services. No deployed moderation callable was present. Normal routing is still disabled on cycle `01c3f94e-fe19-4371-85ad-00fae4759fc0`.
- Verified Firestore baseline `e059d656-ace9-4267-af33-6dcf02ab13fc` and unchanged Storage rules `16c05a07-78da-447c-952c-1fc18267e657`. The exact two-line candidate SHA-256 is `3eb55a461a0f6a2ef342d15b28366c79d396a779de6608ec20f7fdeb951e8ae6`. The verified rollback source is saved privately outside the repository. The exact-candidate emulator verification is in progress. No rules or functions have been deployed and the test has not been prepared.
- The exact-candidate emulator run passed. Both controlled publication paths and owner, unrelated Citizen and Admin attempts to remove or clear the marker were denied. Ordinary report approval, rejection, feed visibility, attachment access and the other regression cases passed. A 42-document production batch fingerprinted the existing authority pairs and confirmed the reserved paths were unused.
- Published only Firestore rules. The live release `71fb3547-429a-49dc-b30d-fdd83af98424` exactly matches the tested two-line candidate. Storage release `16c05a07-78da-447c-952c-1fc18267e657` is unchanged. The verified Firestore file is reconciled locally. Next release is only `saveAuthority` from the reviewed C2 checkpoint.
- Targeted `saveAuthority` succeeded before the known retention-policy CLI exit. Independently verified `saveauthority-00007-yig` ACTIVE, exact three-file source at `50f9980`, Node.js 22 in `us-central1`, min 0, max 1, concurrency 80 and timeout 60 seconds. The live private inbox hash and existing Citizen/build bindings match. Other function revisions and the attachment trigger were unchanged. Do not redeploy `saveAuthority`.
- The installed Pixel 6a APK matched SHA-256 `99f1a756d5de8fe3e7dcb9ea219aeb773a3c8e2508bca0eab1ac386f3658d66a`. Copied the 5,875-byte synthetic PNG onto the emulator for the later test and verified Home. No app build or install was performed.
- Targeted `submitIssue` also succeeded before the known cleanup-policy exit. Independently verified `submitissue-00004-ciw` ACTIVE with the exact reviewed source and unchanged runtime settings. `saveauthority-00007-yig`, Gemini, and the attachment revision and trigger were unchanged. The private inbox binding was excluded from both deployed source archives. Artifact Registry showed 343.910 MB, an increase of 28.968 MB from the prior checkpoint, with the same absent cleanup policy. The filtered deployment audit query found no IAM, API, Eventarc, retention or billing update. No charge was verified.
- The isolated cloud Admin helper at localhost port 18775 is held pending manual sign-in. No controlled cycle, authority, report, queue entry, or email exists yet. The next write is the approved disabled preparation only.
- The existing cloud Admin signed in. The audited prepare operation atomically created both inactive test-only authority projections, the disabled configuration and its audit. Four independent lookups verified cycle `ee456e7c-f7ba-48ee-ab1b-477d870be878`, the exact D5 successor baseline from 9G-B, approved private recipient and Citizen/build bindings, and no reserved issue ID. The test remains disabled.
- The audited enable operation returned `enabled: true` for the same controlled cycle. The temporary helper retains an automatic disable timer. If interrupted, verify the reserved issue ID before any submission action, then close this exact cycle. Do not open another cycle.
- Independently verified the enabled scope, unchanged approved inbox binding, two audits, and empty issue reservation. On Pixel 6a the draft has the exact synthetic title, Infrastructure / Municipal streetlight, the test-only authority, confirmed Cyberjaya pin and geocoded address, synthetic description, and one PNG. Android MediaStore confirmed the selected file name and 5,875-byte size. Evidence: `phase9gc2-routed-draft.png`. The next UI action is a single Submit tap.
- Tapped Submit once. Cloud Firestore confirmed reservation of `fa9e2c66-fbe5-4829-81a6-23ee8f2e7429` for this cycle, and the app navigated to My Issues. Do not submit again. Verify the record, held attempt and media, then release disable immediately.
- Independent verification found one report with the approved routing fields and exact pin, pending/private status, one 5,875-byte PNG object at slot 0, one Eventarc-created attachment record, one status record and one held queue entry. The recipient matched the approved private binding and `sentAt` was null. Requested disable for this cycle after the evidence check began.
- Interruption recovery independently confirmed the exact cycle is disabled and permanently closed, with its original issue reservation and all three lifecycle audits intact. The original local helpers no longer listen. Post-rollback reads reconfirmed exactly one private pending report, one PNG, one metadata record and one held attempt addressed to the approved inbox. Sepang and all 18 imported authority pairs match their pre-test fingerprints. The live rules guard exactly matches the tested candidate. Twenty earlier audit fingerprints match and all three 9G-B pilot audit records were verified. No new report, media, attempt, deployment or activation occurred during recovery.

## Completion and cleanup

- Live Android owner access passed. The existing synthetic PNG was visible in the signed-in owner’s attachment viewer. Local evidence includes `phase9gc2-routed-draft.png`, `phase9gc2-owner-report.png` and `phase9gc2-owner-image.png`.
- The read-only cloud Admin session read the report and attachment metadata, received Storage HTTP 200 for the PNG and found no match in the scoped public-feed query. The unrelated Citizen’s direct report and attachment metadata reads returned permission-denied and Storage returned HTTP 403. That Citizen’s scoped feed query was denied, so it did not establish the behavior of the general Citizen feed.
- Production publication was not attempted. The exact published guard denied both Admin publication paths and marker tampering in the emulator. Duplicate submission and same-ID retry behavior were verified in the emulator only.
- Verified sign-out for the original Admin helper and both read-only sessions. Closed the temporary tabs and confirmed no listeners on ports 18775, 18776 or 18777.
- The closed cycle retains one pending, private report, one PNG, one attachment metadata record and one held email entry. No actual email, additional submission, upload, activation or deployment occurred during recovery. The live test produced 13 logical Firestore writes, one upload and one Eventarc finalization. Recovery added read-only verification traffic. No billed charge was verified.
