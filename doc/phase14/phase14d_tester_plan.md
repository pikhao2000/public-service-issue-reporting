# Phase 14D — Private tester distribution plan

Approval is required for the tester list, release artifact and test scope. The owner-only group remains reserved for release smoke tests. For external UAT, use a separate private group such as `fyp-uat` after approval, with only named Google accounts. Review the group member count and absence of public invitation links before granting access to the release.

## Candidate and release notes

**Public Service Reporting System for Android — 1.0.3 (4)**

- Adds the installed version to Profile.
- Private tester builds offer **Check for tester updates** in Profile. Updates are optional.
- Includes the existing complaint draft form, map pin selection, reverse geocoding, and assisted authority suggestions for supported locations and services.
- This release is for the approved FYP test scenarios below. Use synthetic examples and avoid real addresses, evidence or personal information in test material.

The proposed artifact is the same ARM APK verified in the owner test, with SHA-256 `66c12895f11ed8f53a1fb4122e682aaec1334f15bfb2ab27f791aad7aa637cb3`. It supports ARM64 and ARMv7 Android devices from Android 7.0 (API 24). The tested physical phone was an OPPO A98 5G running Android 15. Reuse the verified artifact if it remains available and approved.

## Tester installation

1. Open the Firebase invitation on the Android phone. Accept it with the Google account that received the invitation. Keep the invitation private.
2. Open the release in Firebase App Distribution, download the APK and follow Android's installation prompt. If Android requests permission for the installer, grant it only to the app handling this trusted download. If an existing install has a different signer or higher version, stop and report the message. Leave the existing app and its data intact.
3. Open the app and sign in using your authorized FYP account. This login is separate from the Google account used for App Distribution.
4. Scroll to the bottom of Profile and confirm the version. For later releases, use the Firebase release email or **Check for tester updates**. You can decline or postpone the update.

[Firebase instructions for Android testers](https://firebase.google.com/docs/app-distribution/get-set-up-as-a-tester?platform=android)

## Short user acceptance checklist

| Test | Expected result |
|---|---|
| Launch, login and navigation | The authorized account opens Home. My Issues and Profile remain usable. |
| Profile version and update | Profile shows the expected version. An approved newer release appears in the tester update flow and installs in place after consent. |
| Connection interruption | An offline or failed update check leaves normal app navigation available. Retry after reconnecting. |
| Map and assisted selection | A synthetic draft can select a map pin and display a reverse-geocoded address. Eligible services show the expected authority or provider. Unsupported selections show no match. Cancel the draft. |
| Camera and draft editing | Capture a synthetic, non-personal photo, edit draft fields, then remove or discard it before leaving the form. |
| Media and session retention | If approved evidence is available, play it using an account authorized to view it. Following an update, check that the prior login and an existing report remain available. |

Record pass, fail or not tested with Android version, app version, and a short description. Crop screenshots and remove names, account identifiers, precise coordinates and other personal information.

## Privacy and production test boundaries

- Use cloud builds for read-only walkthroughs and unsent drafts. Do not submit synthetic complaints into the production reporting workflow, upload evidence, contact authorities, request live Gemini analysis or modify real reports during this UAT.
- Any approved submission and moderation walkthrough should use isolated Firebase emulator fixtures and synthetic accounts. Prefix test titles with **[FYP SYNTHETIC TEST]** and use generated imagery, fictional descriptions and test coordinates. Verify the test issue stays private and that any fixture email entry remains held. Use no real recipient. The title is a label and does not provide security. The current production `testOnly` protection applies to the restricted server-controlled test path and is not created by ordinary citizen report titles.
- Verify tester identities and the private group before sharing a release. Keep the tester list and Google account addresses outside Git, separate from FYP documentation. Collect only the test outcomes needed for evaluation. Remove group access at the end of the approved test window. Previously installed APKs can remain on tester phones, so application access continues to depend on normal authorization.
- Firebase lists App Distribution as a no-cost product. Cloud app activity may still consume Firebase, Cloud Functions, Storage and Maps quotas. Keep the cohort and test window small, monitor project usage, and keep the existing RM5 budget alert. A budget alert does not cap spending. [Firebase pricing](https://firebase.google.com/pricing) · [Google Cloud budgets](https://docs.cloud.google.com/billing/docs/how-to/budgets)

## Future release procedure

1. Start with the reviewed source and determine the highest code previously installed or distributed. Set the next unused higher code in `pubspec.yaml`. The next proposed release after code 4 is `1.0.4+5` if code 5 remains unused.
2. Reuse `com.example.issue_report`, the permanent release key and ignored `android/key.properties`. Load the password into the two release signing environment variables with a private masked prompt and clear them after building. The private Phase 14B helper already implements this for this workstation. Keep the encrypted backup separate from the working key.
3. Use the existing cloud Firebase client configuration and assisted build identifier. Add `FYP_TESTER_UPDATES=true` only to private tester builds.

   ```powershell
   flutter build apk --release --no-pub --target-platform android-arm,android-arm64 --dart-define-from-file=firebase.android.json --dart-define=LOCAL_FIREBASE=false --dart-define=AUTHORITY_ROUTING_BUILD=phase13a2-assisted-pixel6a-v1 --dart-define=FYP_TESTER_UPDATES=true
   ```

4. Before upload, record the Git commit, APK SHA-256, Android package and version, signer SHA-256, ARM runtimes and App Distribution installer/bridge markers. Verify the cloud configuration and scan for server credentials. Keep the APK and signing backup off Git. Perform the owner smoke update before expanding access.
5. After approval, use the Firebase console or distribute the verified artifact with the existing Firebase Android app ID, the explicitly approved group alias and reviewed release notes. Use Firebase's built-in release notification emails. Verify the release and recipient scope in Firebase.

   ```powershell
   firebase appdistribution:distribute "<verified-apk>" --app "<existing-android-app-id>" --groups "<approved-group-alias>" --release-notes-file "<reviewed-notes>" --project fypdemo-7745f
   ```

If a release is defective, stop distributing it and issue a corrected APK under the same signing key with a higher code. A lower version code cannot replace an installed higher version through the normal Android update flow.
