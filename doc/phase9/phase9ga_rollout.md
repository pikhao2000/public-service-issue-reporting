# Phase 9G-A multi-authority routing

This phase uses local Firebase fixtures. The production project is `fypdemo-7745f`. Its last verified pilot cycle is the disabled D5 cycle. The 18 imported authority pairs remain in place.

## Availability and authorization

- Legacy reporting uses `publicAuthorities.isActive` for the dropdown, `authorities.isActive` for callable submission, and the active public projection for direct Firestore issue creation. The existing direct-create rule also rejects routing-required public records and routed fields.
- Sepang keeps its active legacy documents and existing routing metadata. The four routing-only IDs are `mbpp`, `tnb`, `unifi` and `sada`. Both projections keep `isActive: false`. The private `authorities/{id}.routingAvailable` flag is optional and defaults to unavailable for these inactive documents. The public projection receives no new field.
- `submitIssue` exposes eligible routing-only records only to an approved active Citizen and supported build under the enabled pilot. It rechecks private availability, pilot scope, verified recipient, service/category, provider and advertised coverage in the submission transaction. Already saved same-ID retries return the existing issue without adding a second queue record. The server checks submitted routing codes against the directory. It has no independent geographic boundary or subscriber verification.
- `saveAuthority` adds `prepareMultiAuthorityRoutingPilot`. Its only input alongside the operation is the closed predecessor cycle ID. The pilot scope comes from fixed server authority/state lists and the existing private Citizen UID and Android build configuration. Preparation starts disabled and verifies the imported record pairs against their deterministic import digests, Sepang's baseline, active categories and the approved account. Enable repeats readiness checks before changing the flags. Disable works even when the account, category or a candidate is unavailable. Each transition has its own deterministic audit and supports safe retries.
- Ordinary saves cannot set the availability flag, activate these four legacy records or edit one while its routing flag is true. Other authority saves and the Sepang-only lifecycle retain their existing operation names and behavior. Firestore rules, Storage rules, Flutter code, issue schema and dependencies need no changes for this phase.

## Proposed pilot scope

One existing approved Citizen, Android compatibility identifier `phase9fd-sepang-pixel6a-v1`, and three states: Selangor, Penang and Kedah. State limits intersect the reviewed coverage rather than replacing it.

| Authority | Coverage within this cycle | Services and categories | Official recipient evidence |
| --- | --- | --- | --- |
| Sepang | Verified Sepang municipal jurisdiction in Selangor | Municipal streetlights, council roads and public facilities · Infrastructure | [Sepang management department](https://www.mpsepang.gov.my/jabatan-pengurusan/) |
| MBPP | Verified MBPP jurisdiction on Penang Island | Municipal streetlights, council roads and public facilities · Infrastructure. Waste and local drainage · Sanitation | [Government directory listing](https://www.motac.gov.my/asean-tourism-award-category/asean-tourism-awards/asean-clean-tourist-city-awards/), [MBPP complaint services](https://www.mbpp.gov.my/ms/perkhidmatan/jabatan/jabatan-penguatkuasaan?catid=12&id=53%3Asoalan-lazim&view=article) |
| TNB | Reviewed electricity coverage in the three pilot states | Electricity supply and confirmed TNB-owned streetlights · Infrastructure | [Energy Commission](https://www.st.gov.my/contact-us/feedback-and-complaint/making-complaint), [TNB streetlight ownership](https://www.tnb.com.my/residential/apply-for-streetlights/charges-and-tariff-rates) |
| Unifi | Reviewed three-state footprint with a confirmed Unifi subscription | Internet · Infrastructure | [Unifi support](https://unifi.com.my/support/contact-us?source=eShop) |
| SADA | Kedah coverage | Water supply · Infrastructure | [SADA water complaints](https://www.sada.com.my/aduan) |

No test message was sent to these recipients. The official sources support the contacts and service responsibilities. They do not establish premise-level ISP availability or individual asset ownership.

## Local verification

All 33 Flutter tests passed, including category/service changes, provider confirmation, location changes, selection retention and invalidation, and stubbed Gemini drafting. Flutter analysis reported three pre-existing informational lints in `admin_management_page.dart`. Node syntax and Git whitespace checks passed.

The isolated Firebase Auth, Firestore, Storage and Functions emulator suites passed the existing 18-record import regression, Sepang lifecycle, and the expanded lifecycle. They exercised old-client active-authority queries, Sepang legacy submission, inactive and unauthorized write denials, valid and invalid routed submissions, trusted recipient queue creation, same-ID retry, attachment metadata, audited moderation, voting and post-withdrawal access. The multi-authority Android UI and delivery to an inbox remain future controlled tests.

A read-only production check confirmed D5 cycle `f46249ca-f0cd-4d3d-b351-26ad592b992a` remains disabled. This phase wrote no production records and deployed no resources.

## Production approval and rollback

1. Verify the live D5 cycle is still disabled, the five authority pairs and two categories match the reviewed baseline, and the existing Citizen/build bindings are still approved.
2. If separately approved, deploy only `submitIssue` and `saveAuthority`. Use `firebase deploy --only functions:submission-media:submitIssue --project fypdemo-7745f` and `firebase deploy --only functions:authority-management:saveAuthority --project fypdemo-7745f`. Verify both live revisions before releasing preparation. Keep the separate Gen 2 attachment trigger configuration intact by avoiding a whole-codebase submission-media deploy.
3. Prepare from the closed D5 predecessor. The only writes are the disabled private pilot configuration and prepare audit. Enable writes `enabled: true`, one enable audit and `routingAvailable: true` on the four private records. Sepang and every public authority record stay as they are.
4. Disable the exact cycle. The operation writes `enabled: false`, one disable audit and `routingAvailable: false` on any of the four private records still enabled. Verify the flags, audits and legacy Sepang query. Preserve all historical records.

First-attempt estimates before transaction retries: readiness reads 2 documents while disabled or up to 9 when enabled. Each new routed callable submission reads 5 documents and writes 3, before media handling. Prepare and enable each read up to 22 Firestore documents plus an Auth lookup. Disable reads up to 9 Firestore documents. A full cycle writes up to 14 Firestore documents. Independent verification, client reads, transaction retries and deployments have separate usage.

## Later controlled-inbox test

Obtain separate approval for a synthetic authority and an inbox the user owns and controls. Keep the five real recipients unchanged. Use one synthetic case and verify four distinct outcomes: the issue is created, the authoritative test recipient is selected, exactly one queue record is created, and an independently authorized sender delivers to the controlled inbox. Queue creation alone supplies no email delivery evidence. Test direct-write isolation and shut down the test scope with its audited rollback.
