# Phase 9F-B rollout checkpoint

- Branch: feature/location-aware-authority-routing, baseline a8451f2.
- Approval verified. No production changes performed.
- Next: verify cloud inventory and rules, verify older installed app without submission, and run local regressions before deploying either callable.
- Directory writes, rules publication, pilot activation, and live reports remain on hold.

## Read-only recovery after laptop restart

- Recovery verified the workspace remains on feature/location-aware-authority-routing at a8451f2. Local main, the origin/main tracking ref, and live GitHub main match. Nothing is staged. All 21 expected implementation and documentation files inspected are present and non-empty. Both callable sources and lockfiles match the Phase 9F-A emulator copies. Node syntax checks, directory JSON parsing, and Git whitespace checks passed.
- Both approved deployments are NOT STARTED in production. submitIssue is ACTIVE on submitissue-00001-ruh (2026-12-21 14:39:07 UTC). saveAuthority is ACTIVE on saveauthority-00001-veh (2026-12-21 14:59:25 UTC). The Cloud Functions operation list and available audit records show no newer update or in-progress deployment for either. draftIssueFromImage and recordIssueAttachment remain ACTIVE on their earlier revisions.
- Firestore ruleset 3e8394b9-2576-4d0d-8337-4ceaa4a4e37c and Storage ruleset 16c05a07-78da-447c-952c-1fc18267e657 match the baseline rules. No pilot document exists. Both authority pairs match Phase 9E document update timestamps. sepang remains active and unflagged in both projections.
- Eventarc remains configured for the existing Storage bucket and dedicated service account. The attachment service's sole Invoker is the dedicated trigger identity. The available Admin Activity logs show no Phase 9F-B API, IAM, Eventarc, or rules changes. Artifact Registry has no cleanup policy. Firebase billing is enabled and the separate Gemini project still has billing disabled. The RM5 budget was last verified previously. The recovery Budget API read returned HTTP 403.
- The Phase 9F-B Flutter regression/build attempt and older-client walkthrough have no completion evidence. No Android device was connected during recovery. Prior Phase 9F-A verification remains valid evidence for that checkpoint.
- Exact next action, after renewed approval: resume the older installed Pixel 6a app and verify the legacy council selector using an existing authorized account without submitting a report. Finish the interrupted local regressions, then recheck the deployed submitIssue revision immediately before issuing only the approved targeted submitIssue command. Verify deployment independently before proceeding to saveAuthority.
- Stop here. No production writes, deployments, directory imports, rules publication, pilot activation, Gemini calls, or live complaints were performed during recovery.

## Phase 9F-B resume

- Before local safety checkpoint: explicit 17-file Phase 9 scope reviewed. Private Firebase configuration, environment files, secret files, unrelated documentation edits, generated files and dependency folders are excluded.
- Next: validate the exact staged list and staged credential scan before creating the authorized local commit.

- Local safety commit: cfe32a1704f554e391a4bbcd4a24fc959cce30df.
- Exact committed files:
  - functions-authority/index.js
  - functions-submission/index.js
  - lib/models/issue.dart
  - lib/models/authority_option.dart
  - lib/screens/authority_directory_page.dart
  - lib/screens/home_page.dart
  - lib/screens/report_issue_page.dart
  - lib/services/firebase_backend.dart
  - lib/services/authority_matcher.dart
  - test/authority_editor_test.dart
  - test/authority_matcher_test.dart
  - test/authority_routing_integration_test.dart
  - test/authority_save_emulator.cjs
  - test/routed_submission_emulator.cjs
  - doc/phase9/authority_directory_draft.json
  - doc/phase9/plan_authority_import.cjs
  - doc/phase9/phase9fb_checkpoint.md
- Staged scope, credential-pattern scan, Node syntax, and staged whitespace checks passed. Existing private inputs remain ignored and untracked.
- Flutter regression/build and demo emulator verification started. The Pixel 6a legacy APK has not been replaced. No cloud writes or deployment attempts performed.
- Next: finish the installed legacy Citizen walkthrough and local tests before any deployment.

- Legacy compatibility before deployment: existing signed-in production Citizen session, Home, My Issues, issue details, and the Municipal Council selector with Sepang selected. The installed APK contains the fypdemo-7745f project marker, no demo project marker, and no routing-pilot selector. No fresh credential entry, account changes, submissions, or Gemini calls.
- Local checks complete: 24 Flutter tests passed. Android debug build passed without installing it. Flutter analysis reported only three existing informational notices. Demo emulator submission, candidate rules, routing rollback, attachment, moderation, voting, and Admin authority regressions passed. Node syntax and Git whitespace checks passed.
- Next: confirm both baseline revisions and targeted source inventory, then deploy only submitIssue. Any CLI error requires independent verification before a retry.

- Before targeted submitIssue deployment: live baseline submitissue-00001-ruh, saveauthority-00001-veh. Required APIs already enabled. Registry reports approximately 213.588 MB and no cleanup policy. Verified deployment sources match cfe32a1 and contain only the expected package files and local locked dependencies.
- If interrupted, inspect the live revision before retrying. Do not proceed to saveAuthority until submitIssue and the legacy form are verified.

- Targeted submitIssue command selected only submission-media:submitIssue, uploaded its source and started the Cloud Functions update. The CLI checked already-enabled APIs and requested the standard Eventarc/Pub/Sub service-identity checks. No prompt or separate grant was accepted. Deployment verification is pending.

- submitIssue rollout completed and independently verified: submitissue-00002-mov is ACTIVE, us-central1, Node.js 22, min 0, max 1, concurrency 80, timeout 60s. Firebase reported successful deployment, then returned a nonzero exit because no Artifact Registry cleanup policy was configured. Repository policy was independently checked and remains unconfigured. Do not retry submitIssue.
- Other function revisions still match recovery, including saveauthority-00001-veh. Artifact Registry reported approximately 242.474 MB after the first deploy.
- Next: verify the installed legacy council selector after the update, then target only saveAuthority if checks pass.

- After submitIssue deployment: older production APK reopened Home and Report an Issue. Municipal Council still lists Majlis Perbandaran Sepang. No report was submitted.
- Before saveAuthority deployment: confirmed saveauthority-00001-veh is still the target baseline. Proceed only with authority-management:saveAuthority. If interrupted, verify revision before any retry.

- Targeted saveAuthority command selected only authority-management:saveAuthority, uploaded its source, and began the existing function update. Pending independent verification. The older authenticated My Profile and report statistics screen were also read successfully without editing the profile.

## Phase 9F-B rollout verification complete

- submitIssue is ACTIVE on submitissue-00002-mov, deployed 2026-12-23 10:10:53 UTC. saveAuthority is ACTIVE on saveauthority-00002-mip, deployed 2026-12-23 10:14:19 UTC. Both confirmed in us-central1, Node.js 22, minimum 0, maximum 1, concurrency 80, timeout 60 seconds. Do not retry either deployment.
- Both CLI invocations selected the named callable only and reported a successful update before exiting nonzero because Artifact Registry has no cleanup policy. Live function metadata and Cloud Audit Logs independently confirmed both successful updates. No cleanup policy was configured. No unrelated update, IAM change, API activation or Extension installation appeared in the rollout audit window.
- Older production Citizen build still showed the existing Home, My Issues and profile screens. Sepang was available before and after the submitIssue deployment. The walkthrough reused the signed-in session and performed no live submissions or account edits. Production Admin save and production routed submission were not exercised.
- draftIssueFromImage remains draftissuefromimage-00002-miw and pinned to secret version 3. recordIssueAttachment remains recordissueattachment-00002-xaq with the same Eventarc trigger and identity. Firestore and Storage releases match recovery. Both sepang projections remain active, unflagged and at their prior timestamps. No routingConfig/pilot document exists.
- Final Artifact Registry footprint: 271,356,939 bytes. The prior check reported about 213.588 MB. No deployment charge was verified. Budget settings were not changed and the separate Gemini project still has billing disabled.
- Stop before inactive import, Sepang enrichment, rules publication, pilot activation, live testing, or GitHub integration. Next approved phase must review the 18 candidates individually, review the exact Sepang merge and exact tested rules diff, and separately authorize a safe pilot recipient and build. If restarting, read this record first and do not redeploy either callable.
- Before the final local checkpoint: only this sanitized progress document is eligible for the second commit. Legacy documentation edits, generated registrants, local dependency folders, and stray files are excluded. Final commit hash is recorded in the working checkpoint after Git creates it.
