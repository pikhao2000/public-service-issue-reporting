# Phase 14D.2 · Citizen Comments

## Recovery status

- Branch `feature/android-tester-distribution`, baseline `4159276`.
- Comment implementation completed locally. No production writes, deployment, APK signing, distribution or merge was performed.
- The Phase 14D.1 follow-up and Phase 15B evaluation remain separate workspace changes.

## Verified cause

Home rendered the comment icon and count as static content. Issue Details had an embedded thread, but its composer depended on `addIssueComment`. The read-only production inventory showed neither `addIssueComment` nor `moderateComment` deployed. The precise error shown on a tester handset was not independently reproduced against production.

## Implementation

| Area | Files | Change |
| --- | --- | --- |
| Citizen interface | `lib/screens/issue_activity.dart`, `home_page.dart`, `issue_details_page.dart`, `my_issues_page.dart` | Dedicated issue thread, live public count, own pending comments, own deletion confirmation, keyboard-safe composer and safe retry. |
| Client data | `lib/models/issue_comment.dart`, `lib/services/firebase_backend.dart` | Reads the existing report and comment records. Reuses the same comment ID when retrying an unconfirmed post. |
| Callable package | `functions-comments/index.js`, `package.json`, `package-lock.json`, `functions/index.js`, `firebase.json`, `.gitignore` | Isolated Node.js 22 codebase for the existing add and moderation callables and the new owner deletion callable. Legacy unrelated exports are preserved. |
| Access | `firestore.rules` | Active Citizens may read public comments and their own pending comments on eligible public reports. Existing Admin access remains. Direct client writes remain denied. |
| Regression | `test/comments_page_test.dart`, `test/comments_emulator.cjs` | Focused Flutter and isolated Firebase coverage. |

Comments remain in `issues/{issueId}/comments/{commentId}`. Existing `userId`, `content`, `moderationStatus` and `createdAt` are reused. New comments use a server-selected `authorName`, and author deletion sets `deletedByAuthor`, `deletedAt` and the existing `removed` status. Only approved or visible comments contribute to `issues/{issueId}.commentCount`. A new pending comment appears immediately in its author's thread once acknowledged. Moderation continues using `adminLogs`. Legacy comments without a display-name snapshot use the Citizen fallback. No user profile is copied to the thread.

The parent report must be approved or visible, have a verified, in-progress or resolved status, and be outside the controlled test flow. Author identity and timestamps are enforced server-side. App retries reuse the comment ID while the thread remains open. Drafts are kept in the current page and do not survive closing the thread or restarting the app.

## Verification

- Isolated Auth, Firestore and Functions emulator suite passed with two Citizens, a suspended account and an Admin. It checked both Citizens' posts, multilingual text, trusted identity, pending privacy, approval/removal and count changes, same-ID retries, cross-account and direct-write denial, and unavailable report states.
- Seven focused Flutter widget tests passed. These include Home-to-thread navigation, cancelled and confirmed deletion, keyboard insets on a 390 × 720 viewport, a simulated lost response followed by an identical retry, offline recovery, an empty thread and withdrawal while the thread is open.
- Focused Flutter analysis, Node syntax checks and whitespace checks passed. The isolated functions package loaded all three callables with the locked Firebase Admin and Functions dependencies.
- A debug UI fixture ran on the temporary Android emulator. Back navigation, the delete confirmation and a visible composer above the actual keyboard were verified. These screenshots contain synthetic UI fixture data. The authenticated Firebase operations were verified separately in the emulator suite.

[Comments thread](evidence/phase14d2-comments.png) · [Delete confirmation](evidence/phase14d2-delete.png) · [Keyboard layout](evidence/phase14d2-keyboard.png)

## Release gate

A separately approved release requires all three pieces: the comments-only Firestore rules revision, the three callables from the isolated `citizen-comments` codebase and a signed tester APK with a higher version code. Before deploying, confirm the live callable inventory and current Firestore rules baseline and recheck the exact candidate. Keep the legacy, Gemini, submission, attachment, authority, account and email codebases out of the deployment.

Proposed Firebase selector for the three reviewed callables:

```powershell
firebase deploy --only functions:citizen-comments --project fypdemo-7745f
```

## Controlled tester rollout

- Live preflight found seven existing active functions. No comment callable was deployed. The active Firestore ruleset is `71fb3547-429a-49dc-b30d-fdd83af98424`. Its retrieved source matches the pre-comments baseline after line-ending normalization. The tested candidate changes only the read rule under `issues/{issueId}/comments/{commentId}`. A private local rollback copy is under `build/phase14d2-rollout/firestore-live-baseline.rules`.
- The only exports are `addIssueComment`, `deleteIssueComment` and `moderateComment`. Each uses Gen 2, Node.js 22, `us-central1`, zero minimum instances, one maximum instance, concurrency one, a 30-second timeout and default CPU and memory. Locked dependencies are Firebase Admin 13.10.0 and Firebase Functions 6.6.0. No secrets or external provider dependencies are declared.
- The default Gen 2 compute identity is already used by the submission callable and has an existing project Editor binding. The comment handlers need Firestore entity reads, updates and creates for their transactions and moderation audit. No expanded runtime access is proposed. The installed Firebase CLI automatically applies service-level `roles/run.invoker` for `allUsers` when it creates each of the three callable services. Deployment is held for explicit approval of these three bindings. Firebase Auth and app authorization still gate comment operations.
- After approval, verify the three live revisions and service IAM, then publish only Firestore rules using `firebase deploy --only firestore:rules --project fypdemo-7745f`. Independently compare the active rules source with the reviewed candidate. Reconfirm the seven existing functions and Storage rules. Do not submit production comments to verify deployment.
- App Distribution lists codes 4 and 5. The existing private `fyp-testers` group has four testers, two releases and no invitation links reported. The next candidate is `1.0.5+6`, using the permanent Android signer, existing application ID, production Firebase configuration, compatible routing identifier and tester-only update SDK. It includes the Phase 14D.1 form-state fix and reviewed free-text follow-up.
- Distribution is gated on the verified signed candidate and independently confirmed production backend and rules. Reconcile the release list before any upload or repeat operation.

### Physical-device acceptance

1. Install the update from the private tester group over the existing APK. Check the Profile version and confirm the current login session persists.
2. Open an existing eligible public report and tap the comment icon or count. Confirm the issue details, public count, scroll, keyboard and composer. Use only a separately authorized fixture and synthetic test accounts for the write steps below.
3. As Citizen A, submit one short synthetic multilingual comment. Confirm it appears as Awaiting review for A and is absent for Citizen B. The public count should stay the same.
4. As an authorized Admin, approve the fixture comment using the existing moderation panel. Confirm it appears for B and that the public count increases by one on Home, Issue Details and Comments.
5. As Citizen A, cancel deletion once and confirm the comment remains. Then confirm deletion and verify both Citizens lose access to the comment and the public count returns to the baseline. Citizen B should never see a deletion menu for A's comment.
6. Verify existing report form title guidance and draft retention without submitting a production complaint.
