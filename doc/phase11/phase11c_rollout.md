# Phase 11C staged production rollout proposal

## Decision and first eligible scope

Keep general routing disabled. No authority is approved for activation, import or enrichment. The first conditional proposal is the existing `sepang` ID, `selangor` state and `mps-sepang` jurisdiction, with **`infrastructure` → `municipal_streetlight` only**. The previous restricted Cyberjaya match and MPSepang engineering remit justify investigating that one service. The release needs an authoritative operating or smaller service-area Polygon with redistribution permission, verified council ownership of the eligible streetlight assets, confirmed receipt channel and a documented way for the Citizen to distinguish council assets from TNB, JKR, concession or private assets. Scope stays narrow when ownership is ambiguous. Use the existing no-match or confirmation behavior.

MBPP is a later independent island-only candidate once equivalent evidence exists. TNB, Unifi and SADA remain restricted to provider or asset confirmation in their earlier evidence. The existing 19 records and all 10 new proposals remain outside any automatic bulk activation. The first Sepang rollout needs no directory import and no legacy flag change. A future change to the existing Sepang private or public record, if evidence shows it is required, needs a separately approved narrow enrichment and diff. Keep its legacy ID, contact and historical references. See the [geographic sources](phase11c_geographic_sources.md) and [individual authority decisions](phase11c_authority_readiness.md).

## Ordered release gates

| Gate | Proposed operation | Pass evidence and stop conditions |
| --- | --- | --- |
| 1. Approve the evidence | Review the exact dataset, reuse terms, effective boundary, immutable version/checksum, precision and service owner. Confirm proposed area identifiers against the existing private and public Sepang snapshots, including whether district should be absent or a verified required identifier. Record the expected `privateAuthority` fingerprint using the existing `authorityFingerprint` helper. Prepare synthetic test fixtures for role/abuse cases and licensed fixtures for true geometry. | Official sourced inside/outside, border/uncertainty, overlap, cross-state, wrong labels, wrong service/provider, retired configuration and stale recipient tests pass. Authority contact, scope and provenance agree. If no valid safe Polygon fits the current format, stop. |
| 2. Prepare a separately reviewed patch | Phase 11B has tested server authorization, readiness, submission and audited disablement. It does not implement preparation or enablement. Add only the required audited operations to the existing `saveAuthority` callable, using fixed approved input and the existing private `routingConfig/general` document. Use the existing admin claim and active Admin profile. | Test unauthorized, stale, concurrent, duplicate and malformed requests, exact historical data preservation, held email protection, border policy and compatibility. Existing `firestore.rules` and `storage.rules` require no changes under the current design. The private config stays inaccessible to client SDKs. Stop if the current deployed baseline differs or if additional IAM, APIs, resources, rule changes or external infrastructure are required. |
| 3. Deploy the two reviewed callables while disabled | After explicit deployment approval, verify the live project, prior revision/source, private bindings, runtime settings and rollback artifacts. Compare live Firestore and Storage rules to the approved baselines. Deploy `submitIssue` and `saveAuthority` one at a time, and independently verify each active revision and exact source. | General config remains missing or disabled and the restricted pilot and controlled smoke remain disabled. Keep prior runtime/region/service identities, timeouts, concurrency and min/max limits. Preserve the known Artifact Registry handling and retention. If the CLI reports a cleanup warning after an update, determine live state before considering a retry. |
| 4. Verify legacy and publish the reviewed Android build | Build an Android client with the existing application ID, signing identity, approved Maps configuration and cloud Firebase project. Existing release builds without protocol 2 remain eligible for the same active legacy authorities. Retain any approved private pilot build binding for the separate pilot. | Test one older installed client and the new client with general disabled. Both offer only the approved legacy authorities, preserve profile/history and avoid exposing inactive routed-only authorities. General readiness is enabled by the server. Modern Android clients declare protocol 2 when Maps is available. It does not confer authorization and does not require a citizen UID allowlist. |
| 5. Prepare disabled, then enable only with separate authorization | Prepare a unique revision with the approved one-entry configuration, `enabled: false`. Read the acknowledged prepared audit and exact configuration before enabling the same revision. Keep the initial production activation to a supervised window agreed in advance. | Both operations require authorized active Admin, exact predecessor and approval payload, private/public record consistency, expected fingerprint, active category, reviewed geometry and no enabled pilot or open controlled smoke cycle. Repeating an identical operation returns its deterministic audit. Conflicting payloads or revisions are rejected without writes. |
| 6. Verify and roll back on failure or at the test endpoint | Check ordinary authenticated Citizens can reach the one approved scoped choice. Use supported Android for exact known locations and distinct approved accounts, without editing their records. Check older client legacy dropdown, no-match and network/readiness error distinction, category/location changes, and scope/privacy. Keep normal forwarding disabled; there is no production submission or send in the first readiness-only check. | Wrong recipients, a misleading boundary, readiness/compatibility regression, unexpected costs or privacy failure trigger immediate rollback. An authorized operator verifies disabled state and audit. A live report, actual delivery or a second authority requires separate approval. |

Future deployment commands, **only after Gates 1 and 2 and separate authorization**:

```powershell
firebase deploy --only functions:submission-media:submitIssue --project fypdemo-7745f
firebase deploy --only functions:authority-management:saveAuthority --project fypdemo-7745f
```

The last recorded reviewed production checkpoints for these endpoints were `submitissue-00004-ciw` and `saveauthority-00007-yig`, with Node.js 22 in `us-central1`, minimum 0, maximum 1, concurrency 80 and timeout 60 seconds. Verify actual metadata immediately before a separately approved deployment. Use function-qualified targets. The independently deployed `recordIssueAttachment` and its Eventarc bucket/trigger, the Gemini callable, and the email stack are outside the release. [Phase 9G-C2 production verification](../phase9/phase9gc2_checkpoint.md)

For an approved Android development launch using the existing ignored cloud config:

```powershell
flutter run -d emulator-5554 --dart-define-from-file=firebase.android.json --dart-define=LOCAL_FIREBASE=false
```

Use the existing signed distribution method for an installed-client test. Keep `LOCAL_GENERAL_ROUTING` for isolated emulator fixtures. General readiness does not use the pilot-only `AUTHORITY_ROUTING_BUILD` as an authorization credential. Test on a reviewed Android build before broader distribution. Existing server validation rejects newly submitted stale revisions even if an old form is still open.

## Audited activation contract proposed for Gate 2

The operation names and fields in this subsection are proposals, not existing callable operations or authorization to invoke them:

- `prepareGeneralRouting` accepts the reviewed canonical approval packet ID, unique revision and expected prior disabled revision or explicit absence. Resolve the packet from trusted, reviewed server inputs. Permit only the approved existing Sepang record and one service for this rollout. Create or replace only the disabled config and create one deterministic `prepare_general_routing` audit. Validate lawful client disclosure, positional accuracy and service area with the approved packet during preflight. Do not accept arbitrary geometry, operational scope or recipients from the Citizen client.
- `enableGeneralRouting` accepts only the exact prepared revision and packet identity. Recheck Admin authorization, expected disabled configuration, the prepare audit and current evidence/category/directory/pilot/smoke state in the same transaction. Change only `enabled` and create one deterministic `enable_general_routing` audit. Keep name, contact, legacy flags and prior audits intact. Never reuse a disabled revision for a second activation. Preserve current Phase 11B behavior that general readiness and submission fail closed if a pilot or controlled smoke conflicts.
- Use the existing implemented `disableGeneralRouting` immediately upon failure or at the end of the authorized window. It needs only the current revision and active Admin authorization:

```json
{"operation":"disableGeneralRouting","revision":"<exact-active-revision>"}
```

The existing rollback transaction writes `enabled: false` and creates one `general_routing_disable_<revision>` audit. Confirm both with minimum read-only verification. Verify a fresh non-pilot Android form returns to legacy and a new stale routed submission cannot be created. Existing reports, audit rows, held and queued entries and attachments are preserved. Exact retries of saved reports remain idempotent. If a revision itself causes a compatibility defect, first leave general disabled. Restore prior tested callable snapshots only under separate rollback deployment approval and without rolling back unrelated cloud services.

## Usage and costs for one-authority rollout

| Action | Approximate logical Firestore operations | Invocations and scope |
| --- | --- | --- |
| General readiness, one authority and one category | 6 reads, 0 writes | 1 `submitIssue` readiness call per opened report form. |
| Current-client disabled readiness | 4 reads, 0 writes | 1 readiness call. Existing public authority and category queries are separate when the legacy form opens. |
| Category/service/provider/pin edits | 0 routing reads or writes | 0 routing calls. Existing native geocoding is separate. |
| General submission, if separately approved | 7 reads, 3 writes | 1 `submitIssue` call. With readiness, about 13 reads, 3 writes and 2 calls per report session before optional duplicate checks or evidence. |
| Proposed prepare and enable | Budget about 8 reads and 2 writes for each transaction | 1 Admin call each. Estimate assumes profile, config, prior audit, pilot/smoke, both authority projections and one category. Actual counts follow the separately tested implementation. |
| Existing rollback | 3 reads, 2 writes | 1 Admin call. Identical completed rollback writes zero. |
| Evidence and retention | An attachment typically adds 2 logical Firestore reads and 1 metadata write | Plus a Storage upload and one Eventarc finalization. No new evidence during readiness-only rollout. |

The historic two-callable Phase 9G-B and 9G-C2 deployments each added about 29 MB in Artifact Registry. For planning, allow roughly **30–60 MiB** of incremental storage and **two builds**. An illustrative 5–10 minutes per build at the published Iowa default-pool e2-standard-2 price of US$0.006/minute is **US$0.06–0.12** total if all those minutes are billable. The illustrative storage increase is about **US$0.003–0.006 per month** if wholly above the billing-account allowance at approximately US$0.10/GiB-month. These are planning estimates, not observed bills. Build worker type, duration, pooled free allowances, current stored artifacts, logs, network usage and storage beyond the new builds can change the result. Confirm actual rates and retained usage before any authorized deployment. [Cloud Build pricing](https://cloud.google.com/build/pricing), [Artifact Registry pricing](https://cloud.google.com/artifact-registry/pricing), [Firebase Functions deployment costs](https://firebase.google.com/docs/functions/faq-and-troubleshooting), [Firestore pricing](https://cloud.google.com/firestore/pricing)

Preserve the RM5 budget alert and existing cost controls. No deployment, geographic service purchase or billing instrumentation was run in Phase 11C.
