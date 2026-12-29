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
