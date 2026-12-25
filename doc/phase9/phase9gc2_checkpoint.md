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
