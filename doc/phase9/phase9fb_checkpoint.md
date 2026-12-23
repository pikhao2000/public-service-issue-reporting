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
