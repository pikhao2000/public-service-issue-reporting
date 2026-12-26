# Phase 11A recovery checkpoint

## Baseline and backup

- Started on `feature/location-aware-authority-routing` at `60ccc78` in `FYP_Code`. GitHub feature branch was fast-forwarded from `e025de2` to the verified `60ccc78` after whitespace, credential and controlled-inbox scans. GitHub `main` stayed at `a8451f2`.
- Reviewed the Phase 9 directory import, pilot rollback and Phase 10D recovery checkpoints. The 19 prior records and five-authority pilot are the comparison baseline. Pre-existing documentation, generated macOS and untracked files remain outside the Phase 11A scope.

## Research in progress

- Kedah, Penang, Perak, Selangor and Negeri Sembilan municipal complaint channels reviewed. Alor Setar, Seberang Perai, Manjung, Petaling Jaya and Seremban have published complaint inboxes.
- Melaka, Johor, Pahang and Kuala Lumpur municipal channels reviewed. MBMB, Kulai, Kuantan and DBKL have published complaint inboxes. DBKL is limited to council-managed assets and does not resolve road ownership.
- Perlis, Terengganu, Kelantan and Putrajaya municipal leads reviewed. Where the official evidence identifies only a portal, hotline, general inbox or integrity channel, hold the organization out of the proposed import.
- Utility evidence reviewed after municipal research. Hold highway routing until road class and operator evidence fit the existing matcher. State-level availability does not prove service at an address.
- Phase 11A remains offline. No Firebase project calls or emails were made. Pending dataset, tests, cost estimate, and local commit.

## Dataset and dry run

- Draft and review complete. Added 10 email-eligible primary councils across ten jurisdictions. Each is inactive and partial. The JSON retains the 19 original authority rows and the complete original locality mappings. The review separates email eligibility, jurisdiction evidence and asset ownership.
- The offline planner found 10 new candidates, 19 existing records for review, zero enrichments, zero invalid rows and zero conflicts against a synthetic snapshot. Future import estimate is 55 transaction reads and 30 writes for all ten, before external checks and retries. No production collision checks, Firebase calls, authority contacts or billing changes were made.
- New candidates are outside the current server import allowlist. Individual review, authorized import support, production collision checks and verified boundary/ownership evidence are separate rollout steps. No runtime files were modified.

## Local verification

- All 38 Flutter tests passed. Analysis returned the three existing informational brace lints in Admin Management, with no new findings. The three offline planner tests, Node syntax checks and scoped working-tree whitespace check passed.
- Firebase Auth, Firestore, Functions and Storage emulators passed routed and legacy submission verification, provider and role checks, same-ID retries, attachment metadata, visibility/access rules, authority authorization, atomic import, conflict handling and projection privacy.
- The extended local emulator run replayed the exact earlier 18-record import against isolated fixtures and verified Sepang and the five-authority pilot. Audited scope, legacy dropdown isolation, routed validation, same-ID retry and rollback all passed. These are local regression results. Phase 11A added no live routing or Android pilot tests.
- Verify the local commit against its parent with `git log -1` and `git show --stat HEAD`. Phase 11A is deliberately local. The GitHub feature branch remains at the Phase 10D backup and main remains at `a8451f2`.
