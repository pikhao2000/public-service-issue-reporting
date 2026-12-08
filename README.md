# issue_report

## Admin preview and Firebase sign-in

Run `flutter run` and select **Preview Admin Dashboard** on Login to try the
admin flow with a sample report. The preview is available only when the app is
started without a Firebase project ID.

For a Firebase build, enable Email/Password Authentication and use the Firebase
app settings for the target platform. Start Flutter with
`--dart-define-from-file=<path-to-your-config.json>`. The config file uses these
keys:

```json
{
  "FIREBASE_PROJECT_ID": "<project ID>",
  "FIREBASE_API_KEY": "<app API key>",
  "FIREBASE_APP_ID": "<platform app ID>",
  "FIREBASE_MESSAGING_SENDER_ID": "<sender ID>",
  "FIREBASE_AUTH_DOMAIN": "<web auth domain>"
}
```

Use the Android app registered as `com.example.issue_report` for the Android
build and the web app settings for Edge. Deploy the repository's Cloud Functions,
Firestore rules, and indexes to the project used by the app. For an admin, set
the Firebase Auth custom claim `admin: true` from a trusted environment and
provision `users/{uid}` with `role: admin` and `accountStatus: active`. The
sign-up form creates citizen accounts. For an admin issue to appear in the
dashboard, the Firestore document must have a `createdAt` timestamp.

The Firebase citizen feed shows approved or visible issues. My Issues uses the
signed-in UID and includes pending reports. The submission form requires active
records in `categories` (with `categoryName`) and `publicAuthorities` (with
`authorityName`) plus the matching private routing record in `authorities`.
Report submission, duplicate checks, voting, comments, and moderation use the
repository's callable functions. Preview mode keeps reports in memory.

For Android maps, enable Maps SDK for Android in Google Cloud and add
`GOOGLE_MAPS_ANDROID_API_KEY` to the local JSON used with
`--dart-define-from-file`. Restrict that key to Maps SDK for Android and the
Android package name and signing certificate SHA-1. Rebuild the app after
changing the key. The picker stores a selected pin alongside the written address.

Optional Gemini drafting uses the callable `draftIssueDescription`. Configure
`GEMINI_API_KEY` using Firebase Functions secrets and set `GEMINI_MODEL` to a
Gemini model enabled for your project. Citizens review the generated text
before replacing their notes. For attachments, configure Cloud Storage, deploy
`storage.rules` and the attachment indexing function, and supply
`FIREBASE_STORAGE_BUCKET` if your bucket differs from the default.

A new Flutter project.

## Getting Started

This project is a starting point for a Flutter application.

A few resources to get you started if this is your first Flutter project:

- [Lab: Write your first Flutter app](https://docs.flutter.dev/get-started/codelab)
- [Cookbook: Useful Flutter samples](https://docs.flutter.dev/cookbook)

For help getting started with Flutter development, view the
[online documentation](https://docs.flutter.dev/), which offers tutorials,
samples, guidance on mobile development, and a full API reference.
