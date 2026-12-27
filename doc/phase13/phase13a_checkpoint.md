# Phase 13A final GitHub integration

## Starting checkpoint

- The reviewed feature branch starts at `b6d2b15`. The last published feature commit is `459aa7e`. The expected local and GitHub main baseline is `a8451f2`. Only committed changes are candidates for integration. Existing local documentation, generated files and untracked files are outside the merge.
- Reused the [Phase 12A acceptance matrix](../phase12/phase12a_acceptance_matrix.md), [Phase 12B deployment record](../phase12/phase12b_checkpoint.md) and [Phase 12C Android record](../phase12/phase12c_checkpoint.md). No application code change or additional production operation is part of Phase 13A.
- Independently verified GitHub main at `a8451f2` and the feature branch at `459aa7e` before integration. Main is an ancestor of the reviewed feature branch. No unexpected remote changes were present.

## Integration and repository checks

- Scanned the 23 feature commits through `b6d2b15`, covering 67 paths and 120 unique new Git blobs. Checked for actual private inboxes and configured client keys without printing values, credential patterns, raw credentials in test source, private configuration, secret files, keystores, APKs, screenshots, diagnostics, generated files and installed dependencies. Classified the sole unrecognized address pattern as a specific local negative-test mailbox. The final candidate will also be scanned after the two Phase 13A documents are committed. Workspace edits and untracked files stay outside the integration.
- `git diff --check` passed for the reviewed range. GitHub's authenticated repository metadata returned zero Actions workflows, webhooks, environments and deployment records, and no Pages site. Neither the base nor candidate tree has a repository deployment workflow. No checked configuration indicates a deployment on pushing main. Branch checks use direct GitHub refs before and after each normal push.
- Merge method is fast-forward only. Use a separate clean Git worktree for main so local changes in the feature worktree never enter the merge. Preserve the existing feature branch. The integration tip is the commit containing this checkpoint and the demo procedure. The completion report supplies the independently verified final local, tracking and GitHub references.

## Final implementation summary

| Included scope | Verification and production position |
| --- | --- |
| Citizen reporting, Maps/reverse geocoding, profiles, secure image/video evidence and Gemini-assisted drafting | Included in the main baseline and preserved. Existing controlled cloud evidence covers Gemini pilot drafting, native map use, report submission and authorized PNG access. Android camera, mock drafting and MP4 playback were verified against isolated Firebase, including owner/Admin and approved observer playback. |
| Location-aware matching, authority directory and general routing | Restricted production pilots have prior controlled evidence. General matching and rollback passed locally with synthetic geometry. Production general routing stays disabled. The reviewed directory contains 29 researched organizations, not all operationally eligible. |
| Admin email preview, forwarding workflow and delivery history | Live preview authorization and held history passed in Phase 12B. The earlier authorized controlled Resend email was received. Normal forwarding and signed webhook reconciliation have local coverage only, and live reconciliation is undeployed. Normal real-authority sending remains disabled pending approval of a verified sender domain. |
| Citizen account suspension, existing moderation and voting | The isolated account callable is active and rejects unauthenticated requests. Synthetic emulator tests cover active Admin enforcement, auditing, suspension/reactivation and rules-enforced access. Suspension does not revoke Firebase Auth tokens or prevent credential sign-in. Moderation and voting retain their existing Firestore fallbacks. Some callable-backed functions remain unavailable in production as recorded in Phase 12C. |

Kept the existing evidence. Phase 12A passed 41 Flutter tests, Firebase regressions and six integrated emulator scenarios. Phase 12B passed focused account authorization, atomic audit and session tests. Phase 12C passed 14 focused Flutter tests and the Android camera and video walkthrough. No implementation change invalidates those tests, so Phase 13A does not rerun them.

## Known limitations and production status

- An already open Android Home feed briefly retained a withdrawn card. Fresh report, metadata and video reads by the unrelated Citizen were denied after withdrawal. Feed refresh after restart remains unverified. Previously issued bearer download links and already downloaded data are outside immediate session-based revocation.
- Physical-device camera behavior and production MP4 playback remain unverified. Independent APK distribution needs an approved release signer and production install and upgrade testing. Keep existing app data and sessions intact.
- The latest recorded production inventory has seven active functions, including `previewcomplaintemail-00001-gax` and `setcitizenaccountstatus-00001-xir`. Phase 13A performs Git integration only. Production routing and real-authority forwarding remain disabled. No deployment, data write, credential rotation, signing change or billing operation is part of this phase.

## Demonstration and next phase

- Reverified the original APK and pulled installed APK against SHA-256 `6a91537cf5b63e495f9bf28a1ccabf5128f5b9ae3225862ced895a7a22423e2e`. The retained copy beside the repository was independently hashed. No rebuild or reinstall was needed. The [demo procedure](phase13a_demo.md) records the original source, isolation, mock services, synthetic coverage and accounts, installation and cleanup.
- Phase 13B remains a separate academic documentation phase. Reconcile the DFD, ERD, use case and sequence diagrams, data dictionary, acceptance matrix and evidence references with the integrated baseline. Distinguish disabled or historical controlled behavior from current production behavior. Preserve the user's existing diagrams and uncommitted documentation edits.
