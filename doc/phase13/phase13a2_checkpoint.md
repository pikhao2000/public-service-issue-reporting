# Phase 13A.2 — Assisted authority rollout recovery

## Starting point

- Feature `feature/assisted-authority-selection` at `5732ba0` over `b502d93`.
- Reuse the Phase 13A.1 results for 37 focused Flutter tests, both routing emulator regressions, the debug build and Android matching and rollback. Preserve unrelated working-tree files and Revision 4 drafts.
- The archived Android Functions log shows the first readiness invocation reached the emulator and finished in 1,304 ms. The next readiness invocation finished in 111 ms and opened the assisted form. The first Android client outcome was not logged. The later Google Play services update that stopped the app happened during map testing.

## Production stop condition

- Reviewed `saveAuthority` exposes only `disableAssistedRouting` for this mode. It requires an existing enabled revision. There is no audited operation to create a disabled assisted configuration or open a restricted assisted window.
- The existing restricted pilot branch produces `pilot` readiness. Eligible assisted requests require that pilot to be closed, and setting the current assisted document to enabled would expose the mode to ordinary compatible Citizens. A direct configuration write does not meet the requested audited lifecycle.
- The rollout will stop before any callable deployment or production data write. Independent read-only checks, local verification and the specifically approved feature-branch backup can still be completed.

## GitHub backup

- Verified one outgoing commit and its ten reviewed files. Credential, private address and whitespace scans passed. Local Firebase/secret files remain ignored and outside the outgoing tree.
- GitHub independently returned `5732ba0b5728940fe66a57e91025c45e5c256b2f` for `feature/assisted-authority-selection` after the normal push. GitHub `main` remained at `b502d93514e7976333aaac61eba8201efea057e0`. This new recovery note remains local.

## Read-only production preflight

- Project `fypdemo-7745f`, number `231293670491`. See the release comparison below. No writes were made.

| Function | Active revision |
| --- | --- |
| `submitIssue` | `submitissue-00004-ciw` |
| `saveAuthority` | `saveauthority-00007-yig` |
| `recordIssueAttachment` | `recordissueattachment-00002-xaq` |
| `draftIssueFromImage` | `draftissuefromimage-00002-miw` |
| `previewComplaintEmail` | `previewcomplaintemail-00001-gax` |
| `sendComplaintEmail` | `sendcomplaintemail-00002-qul` |
| `setCitizenAccountStatus` | `setcitizenaccountstatus-00001-xir` |

- Both intended targets use Node.js 22 in `us-central1`, the existing Compute default runtime identity, 256 MiB, one CPU, maximum one instance, concurrency 80 and a 60-second timeout. Cloud Run confirmed the zero minimum default and the traffic-ready revisions. The eventual selectors remain `functions:authority-management:saveAuthority` and `functions:submission-media:submitIssue`.
- Verified 16 scoped document reads. All five existing private/public authority pairs were present. The private recipients matched the reviewed directory, service/category mappings and provider codes matched, the relevant coverage and verification fields were present, and the public records omitted the checked private contact/evidence fields. Sepang remained active and unflagged. MBPP, TNB, Unifi and SADA remained inactive and unflagged in both projections. Infrastructure and Sanitation were active.
- The existing pilot and controlled smoke switches were disabled. The assisted and verified geographic general configuration documents were absent.
- The live Firestore ruleset `71fb3547-429a-49dc-b30d-fdd83af98424` matched local `firestore.rules` after line-ending normalization. There is no client grant for `routingConfig`. The proposed operations use the existing backend transaction path and require no client rule change.
- The previous emulator suite and today's synthetic fixture both confirmed a held assisted email. The source explicitly rejects held attempts on the forwarding path, the legacy retry requires a failed attempt, and the separately scoped delivery-test path requires the original controlled smoke marker and hold reason. No production message or complaint was created. Verified general routing retains its separate polygon requirement.
- The active email sender and preview services both had normal forwarding disabled. There were no deployment-related Artifact Registry writes or storage changes attributable to this phase. Separate billing-charge attribution was not verified.

## Minimum correction for separate approval

1. Extend the existing active-Admin-only `saveAuthority` handler with `prepareAssistedRouting` and `openRestrictedAssistedRouting`. Preparation must create only a disabled `routingConfig/assisted` revision. Verify all directory pairs, approved contacts and scope, compute the current private fingerprints server-side, and atomically write the private config plus a deterministic audit. Require the expected revision, reject drift and allow identical retries.
2. Add an expiring restricted assisted mode to the existing `submitIssue` readiness branch. Require the existing approved active Citizen on the server and the explicitly approved compatible Android build identifier. The identifier only establishes client compatibility. Other accounts stay on legacy. Keep new assisted production submissions unavailable during restricted verification. Require the other routing modes to stay closed. Reuse `disableAssistedRouting` for audited rollback, including after expiry. Verify its ability to close a restricted mode even if readiness fails. Use a new revision for a later rollout so stale restricted sessions and old audits cannot be reused.
3. Verify the new lifecycle locally, including expiry, incompatible builds, denial for other accounts, duplicate and stale requests, audited rollback, held email and unchanged legacy and verified geographic paths. No new function, rule, secret, IAM role or directory record is proposed.
4. After the restricted Android checks pass, separately review a future `activateAssistedRouting` operation for ordinary Citizens. It should require an active Admin, the exact separately approved revision and unchanged private snapshots, closed pilot/smoke/general modes, and an atomic deterministic activation audit. Ordinary eligibility is active Citizen plus compatible Flutter capability and a currently approved authority. State, jurisdiction and responsibility remain declarations. Do not add an executable ordinary activation operation during a restricted-only approval.

## Targeted local evidence

- Restored the existing synthetic assisted scenario in the isolated demo project. The first authenticated call after Functions startup returned five authorities in 6,019 ms. A warm call returned the same response in 98 ms. This confirms the 15-second deadline passed both probes. The archive does not establish why the original Android attempt returned to Home.
- Reran only the Flutter widget test for canceling readiness, duplicate prevention and discarding the late response. It passed.
- Reused the verified local APK without rebuilding. Neither a production build nor a restricted production pilot was started.
- Signed into the isolated Android app as the synthetic Admin and opened the existing assisted-report fixture through Manage Issues. The details displayed `Assisted authority selection` and the Citizen confirmation basis `selangor · mps sepang · municipal streetlight`, with the review prompt. Captured `phase13a2-admin-confirmation.png` outside the repository. The fixture status and moderation were left alone.
- Rolled back the isolated fixture using the existing audited Admin operation. Verified the local assisted switch was disabled and shut down the isolated Android device and Firebase emulator suite. The separate existing Android emulator was left running.

## Restricted lifecycle resumption

- Separate approval received for the restricted correction and the two individual callable updates. Restricted opening still requires confirmation after checking the actual Android artifact, approved Citizen, build identifier and proposed time limit. Ordinary activation still requires separate approval.
- Implemented `prepareAssistedRouting`, `openRestrictedAssistedRouting` and audited disablement in the existing authority callable. Each new revision pins the five existing directory pairs with a reviewed snapshot digest. Opening is bound to one active Auth Citizen and one build, with an expiry of at most 20 minutes. The submission callable validates the private opening audit and blocks restricted assisted submissions before creating any report, attachment or email entry. Ordinary activation has no callable writer in this correction.
- The original Android return to Home remains unexplained. Phase 13A.2's previous Admin and cancellation evidence remains valid.
- Focused Auth, Firestore, Functions and Storage emulator run passed the restricted lifecycle and the affected assisted/verified routing regressions. It exercised concurrent idempotent preparation and opening, directory drift, ineligible accounts and builds, direct client configuration tampering, expiry, blocked report/attachment metadata/email creation, existing legacy and verified modes and audited rollback. Node syntax and scoped whitespace passed.
- Built a cloud-configured Android debug APK with build identifier `phase13a2-assisted-pixel6a-v1`. Installed-artifact and current-account verification are tracked separately below.
