# Phase 10C — Admin complaint email preview and approval

Baseline: `6b88fcc` on `feature/location-aware-authority-routing`. Existing documentation and unrelated workspace edits are outside the changeset. Phase 10B's accepted inbox test, failed audit and held queue are historical evidence.

## Implementation

- Added Authority Forwarding to the live Admin issue page. It keeps the update-status and moderation workflows separate. The existing Admin tools show historical queue entries under Email queue history.
- A new read-only `previewComplaintEmail` callable returns the trusted, verified recipient, preview and forwarding outcome to active Admins. No recipient is accepted from the client. The same plain-text message builder runs inside the send reservation transaction. The confirmation token binds the sender, authority, recipient and exact message checked at preview time.
- Normal sending checks for a verified, publicly approved complaint, an active verified authority and the original eligible queue entry. Test, rejected, pending and withdrawn reports are ineligible. A changed recipient or complaint invalidates confirmation. The provider is called only after an explicit Admin confirmation and one transactional reservation.
- No new collection or Firestore rule is needed. Forwarding status is taken from the existing normal delivery audit, with the original queue used for eligibility and held status. Accepted is separate from inbox delivery. Failed and ambiguous attempts are never automatically retried.
- Production remains disabled. The normal sender requires explicit complaint mode and an approved, verified sender domain that matches its sender address. The Resend test domain cannot be used for real-authority forwarding.
- The plain-text template excludes account and profile data, uploads and stored download URLs. It strips customer-entered links and redacts common email, telephone and credential patterns. The Admin must review remaining complaint text before forwarding. Free-text redaction cannot identify every possible personal detail.

## Verification checkpoint

- All 35 Flutter tests passed. The widget tests covered the preview, confirmation cancellation, one explicit send request and forwarding status labels. Flutter analysis reported only the three existing informational brace lints in Admin Management.
- The demo Firebase Auth, Firestore, Functions and Storage emulator suite passed with a mocked provider. It covered preview and send authorization, eligible and ineligible complaints, missing, inactive or unverified authorities, recipient and content changes, disabled sender configuration, concurrent and repeated approvals, and provider outcomes. It also verified the original queue and Phase 10B test behavior, and passed existing routing, submission, moderation and authority regressions.
- Node.js syntax and the local Android debug build passed. No Android device was connected for this run. The four screenshots are captures of the implemented Flutter forwarding component in a local synthetic widget fixture, not device or cloud screenshots.
- Local screenshot filenames: `phase10c-authority-forwarding.png`, `phase10c-email-preview.png`, `phase10c-forwarding-confirmation.png`, and `phase10c-provider-accepted.png`. No private data is present in the synthetic fixture. Images and APK are excluded from Git.

## Remaining deployment and usage notes

- Sender-domain verification is a separate production prerequisite. The runtime requires complaint mode and an explicitly configured verified-domain name matching the sender. A deployment operator must confirm verification in Resend before providing the value. Production forwarding, real-authority contacts, and received or bounced event reconciliation are outside Phase 10C. [Verified domains](https://resend.com/docs/dashboard/domains/introduction)
- An eligible preview reads about five Firestore documents. A confirmed send reads about six and writes two audit states, plus one provider request; the automatic post-send status refresh adds about five reads. Estimates exclude contention, empty queries, retries, other screens and provider reconciliation. A durable reservation stays authoritative after the Resend idempotency window. [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)
- No live email or provider request was made. No deployment, rule, IAM change, purchase, or billing configuration was performed. Only the local feature-branch commit is in scope.
