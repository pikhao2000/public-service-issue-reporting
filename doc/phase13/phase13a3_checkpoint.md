# Phase 13A.3 — Ordinary assisted routing preflight

## Verified baseline

- Reviewed the completed five-authority walkthrough and rollback in `phase13a2_checkpoint.md`. Reused the prior emulator and Android evidence.
- Production `submitIssue` is ACTIVE at `submitissue-00005-qan`, source generation `1798370385214234`. `saveAuthority` is ACTIVE at `saveauthority-00008-luj`, source generation `1798370548672190`. Both match the last verified deployment.
- Revision `phase13a2-assisted-pixel6a-r1` is disabled. Its preparation, opening and disablement audits agree, and the restricted window closed before expiry. Verified geographic general routing, the earlier pilot and the controlled smoke test remain off.
- Feature branch HEAD is `84d80f3`. The Phase 13A.2 recovery edits and unrelated working-tree changes are preserved.
- Pulled the actual installed Pixel 6a APK and confirmed it matches the verified pilot SHA-256 `ebe232d9b3883d997f938706a37230a0440297b66cd6e7b37e6be4131b082673`. Verified its Android Debug signature and compiled project, build `phase13a2-assisted-pixel6a-v1`, and assisted readiness/submission markers. No rebuild or reinstall was needed.

## Approval required before implementation and deployment

The live ordinary readiness branch in `functions-submission/index.js` recognizes an active ordinary configuration and matching activation audit. Only its restricted branch compares the authenticated Citizen and Android build. The ordinary submission branch checks the ordinary mode, revision and activation audit. Neither ordinary branch enforces an approved-build list. `matchesAssistedAudit` currently matches the revision and authority fingerprints. Adding the build list to a configuration written by `saveAuthority` would leave its enforcement missing.

Stop before code changes, callable deployments and activation. Request separate approval for a focused update and targeted deployment of `functions:submission-media:submitIssue` to project `fypdemo-7745f`. The authorized `saveAuthority` update depends on this change.

1. Have `saveAuthority` verify the closed restricted revision and audit, recheck the existing five authority pairs, and create a fresh ordinary revision and activation audit atomically. Record the same approved build list in both documents. Preserve stale-revision rejection and audited rollback.
2. Have `submitIssue` verify the build list against the matching activation audit and require the request's compatible build in both ordinary readiness and submission. Missing, unsupported or inconsistent builds must fail closed for assisted routing. The active Firebase Citizen authorization and authority/service checks remain prerequisites. The build identifier establishes compatibility. Existing clients retain their existing legacy and routing mode behavior.
3. Test ordinary activation authorization, correct and wrong build on both endpoints, tampered audit/config, held email, duplicates and stale revisions, rollback, and existing modes with synthetic emulator fixtures. Verify and deploy the two targeted callables separately only after the additional approval and tests. Activate after both live revisions are verified and the Admin signs in.

The current client source carries the build in assisted readiness and submission, and sends the assisted revision and citizen declaration. Phase 13A.2 verified the debug demonstration client and the five authority suggestions. A separately distributed release-signed APK and a live ordinary assisted submission remain unverified. No release signing, new APK build, live submission or production write is part of this preflight.

## Approved correction

- The user approved the additional targeted deployment of `submitIssue` alongside `saveAuthority`. Ordinary activation will pin the five reviewed authority pairs to the single verified demonstration build `phase13a2-assisted-pixel6a-v1` and remove the restricted UID from the ordinary configuration.
- Implemented Admin-only activation tied to the closed restricted revision and its matching preparation, opening and pre-expiry rollback audits. The server rechecks the reviewed directory and closed routing modes, then atomically writes a fresh ordinary config and audit. Identical active retries reuse the audit. Stale and closed revision retries fail.
- Ordinary readiness and submission require the same approved build in both configuration and audit. Active Citizen authorization is checked independently. New assisted reports record their compatibility build to reject missing or incorrect builds on duplicate retries. Held email and the existing legacy, restricted and polygon-verified paths remain in scope for regression checks.
- Focused Auth, Firestore, Functions and Storage emulator run passed. Tests exercised real Admin activation, including unauthorized, stale and repeated requests and directory drift, an active Citizen outside the restricted UID, invalid/missing/unsupported builds on both endpoints, config/audit disagreement, recipient and service checks, held email, duplicate handling and audited rollback. The affected restricted, polygon-verified and legacy checks passed in the same run. Node syntax and scoped whitespace checks passed.
