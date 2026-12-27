# Android FYP demonstration procedure

Use the matching artifact and environment. Both APKs share the application ID and debug signer. Keep their installations on separate emulator instances and their APK files outside Git.

| Demonstration | Retained file in the sibling FYP_Demo_Artifacts folder | Client source | Firebase environment |
| --- | --- | --- | --- |
| Cloud assisted authority selection | phase13a-assisted-5732ba0-android-x64.apk | 5732ba0 | fypdemo-7745f with LOCAL_FIREBASE=false |
| Isolated reporting, mock Gemini/email, camera and playback | phase12c-demo-459aa7e-android-x64.apk | 459aa7e | demo-fyp-routing with LOCAL_FIREBASE=true |

## Cloud-assisted selection

- Use the existing Pixel 6a Android x86_64 emulator and its active Citizen session. Identify its device serial with adb devices and verify the existing app before replacing anything. If the matching APK is already installed, reuse it.
- Check SHA-256 **ebe232d9b3883d997f938706a37230a0440297b66cd6e7b37e6be4131b082673**. The retained file matched the pulled installed APK. The approved build marker is **phase13a2-assisted-pixel6a-v1**. The Flutter client and Android source match 5732ba0. The later assisted lifecycle changes are server-side.
- The Android Debug signing certificate has subject C=US, O=Android, CN=Android Debug, SHA-256 d66fe96032247076425e66d22d9052f1614c12cb90b04f75c391257d4ecac349 and SHA-1 2426e6eed220651c7d38602f8d92a4bcb8667a66. This is the supervised demonstration build. An independently release-signed distribution has not been verified.
- Sign in with an existing active cloud Citizen when needed. Open Report an Issue, pin the location, then select the applicable category and service. Confirm the state or jurisdiction if prompted, or the subscribed provider when applicable. Demonstrate a relevant suggestion and a no-match option. Leave the form without submitting, attaching media, drafting with Gemini or sending mail.
- The active audited revision covers Sepang, MBPP, TNB, Unifi and SADA. Assisted selection uses Citizen declarations of jurisdiction and service responsibility. Independently verified geographic routing and normal authority forwarding remain disabled. Assisted submissions create held email entries.

## Reproduce the isolated Android FYP demonstration

## Artifact and scope

The verified Android APK was built from `459aa7e` with Flutter 3.35.1, Dart 3.9.0, Java 22, Android SDK 36 and the existing Gradle wrapper and debug certificate. It is Android x86_64, `com.example.issue_report`, version `1.0.0` / code `1`, and expects demo Firebase at the Android emulator host alias `10.0.2.2`. Its SHA-256 is `6a91537cf5b63e495f9bf28a1ccabf5128f5b9ae3225862ced895a7a22423e2e`. The APK and pulled installed copy matched. The retained copy is `FYP_Demo_Artifacts/phase12c-demo-459aa7e-android-x64.apk`, in the sibling folder beside `FYP_Code`. Keep it and its checksum outside Git. This build omits a Maps key and connects only to local Firebase. The earlier authorized Maps walkthrough is recorded separately in [Phase 12A](../phase12/phase12a_acceptance_matrix.md).

## Prepare a clean emulator workspace

Run the following in PowerShell from the repository. This uses files from the exact build commit and keeps deployment settings and demo accounts outside Git. Use the existing Firebase CLI, Node.js 22 and Android SDK installations.

```powershell
$demo = Join-Path $env:TEMP ('fyp-demo-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $demo | Out-Null
git archive --format=zip --output="$demo/source.zip" 459aa7e firebase.json firestore.rules firestore.indexes.json storage.rules functions-submission functions-email functions-authority functions-account test/fixtures/phase12_mock_callables.cjs
if ($LASTEXITCODE -ne 0) { throw 'Reviewed source archive failed' }
Expand-Archive -LiteralPath "$demo/source.zip" -DestinationPath $demo

$config = Get-Content "$demo/firebase.json" -Raw | ConvertFrom-Json
$config.functions = @($config.functions | Where-Object codebase -in @(
  'submission-media','complaint-email','authority-management','account-management'
))
foreach ($name in @('auth','firestore','functions','storage')) {
  $config.emulators.$name | Add-Member -NotePropertyName host -NotePropertyValue '127.0.0.1' -Force
}
$config.emulators | Add-Member -NotePropertyName ui -NotePropertyValue @{ enabled = $false } -Force
$config | ConvertTo-Json -Depth 20 | Set-Content -Encoding utf8NoBOM "$demo/demo-firebase.json"
Copy-Item "$demo/test/fixtures/phase12_mock_callables.cjs" "$demo/functions-email/index.js" -Force

foreach ($package in $config.functions) {
  Push-Location "$demo/$($package.source)"
  try {
    npm ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "Dependency setup failed for $($package.source)" }
  } finally { Pop-Location }
}
```

The mock entry point refuses to run outside `demo-fyp-routing` with loopback Firestore. It returns a deterministic Gemini draft and routes preview/send test responses through a fake adapter that accepts only the synthetic domain. It makes no external Gemini or email request. The legacy and live provider entry points are excluded from this workspace. Leave general routing disabled for the verified no-Maps-key APK. The seed includes a synthetic Cyberjaya-area polygon so the same fixture can demonstrate matching with an approved map-enabled isolated build.

Save the following as `seed.cjs` in the temporary `$demo` directory. Set `FYP_DEMO_GENERAL=1` in the shell only for that separately configured isolated demonstration. The default keeps the legacy council selector. The script creates a local applicant, observer and Admin, generates passwords at run time, and keeps them in the temporary workspace.

```javascript
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');

assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8085');
const local = createRequire(path.join(__dirname, 'functions-submission/package.json'));
const { authorityFingerprint } = local('./general_routing');
const app = local('firebase-admin/app').initializeApp({ projectId: 'demo-fyp-routing' });
const auth = local('firebase-admin/auth').getAuth(app);
const db = local('firebase-admin/firestore').getFirestore(app);

async function main() {
  const accounts = [];
  for (const name of ['applicant', 'observer', 'admin']) {
    const role = name === 'admin' ? 'admin' : 'citizen';
    const email = `${name}@example.test`;
    const password = randomUUID();
    const { uid } = await auth.createUser({ email, password });
    if (role === 'admin') await auth.setCustomUserClaims(uid, { admin: true });
    await db.doc(`users/${uid}`).set({ email, displayName: `Demo ${name}`, accountStatus: 'active', role });
    accounts.push({ name, email, password });
  }

  const authorityId = 'synthetic-municipal-council';
  const stateCode = 'selangor';
  const districtCode = 'synthetic-sepang';
  const jurisdictionCode = 'synthetic-cyberjaya';
  const authority = {
    authorityName: 'Synthetic Municipal Council', isActive: true, complaintEmail: 'council@phase12.example.org',
    routing: {
      organizationType: 'municipal_council', role: 'primary', providerCode: null, emailEligible: true,
      emailVerificationStatus: 'verified', verificationSource: 'https://example.test/demo', lastVerified: '2026-12-23',
      serviceCategoryIds: { municipal_streetlight: 'infrastructure' },
      coverage: [{ stateCodes: [stateCode], districtCode, jurisdictionCode, status: 'verified' }],
    },
  };
  const boundary = JSON.stringify({ type: 'Polygon', coordinates: [[
    [101.650, 2.917], [101.660, 2.917], [101.655, 2.931], [101.650, 2.917],
  ]] });
  await Promise.all([
    db.doc('categories/infrastructure').set({ categoryName: 'Infrastructure', isActive: true }),
    db.doc(`authorities/${authorityId}`).set(authority),
    db.doc(`publicAuthorities/${authorityId}`).set({ authorityName: authority.authorityName, isActive: true }),
    db.doc('routingConfig/pilot').set({ enabled: false }),
    db.doc('routingConfig/general').set({ enabled: process.env.FYP_DEMO_GENERAL === '1', revision: 'fyp-demo-v1', approvals: [{
      authorityId, stateCode, districtCode, jurisdictionCode, serviceCodes: ['municipal_streetlight'], boundary,
      boundarySource: 'https://example.test/synthetic-boundary', authorityFingerprint: authorityFingerprint(authority),
    }] }),
  ]);
  fs.writeFileSync(path.join(__dirname, 'accounts.json'), JSON.stringify(accounts, null, 2), { flag: 'wx' });
  console.log('Local demo fixtures ready. Use the temporary accounts.json privately.');
  while (!fs.existsSync(path.join(__dirname, 'stop'))) await new Promise(resolve => setTimeout(resolve, 1000));
}

main().then(() => process.exit(0), error => { console.error(error.code || 'Demo seed failed'); process.exit(1); });
```

From the temporary directory, run `firebase emulators:exec --project demo-fyp-routing --config demo-firebase.json --only auth,firestore,functions,storage "node seed.cjs"`. Keep that terminal open. Auth listens on 9099, Firestore on 8085, Functions on 5001 and Storage on 9199. Use synthetic account details from `accounts.json` only on the demo device. Never add them to Git or screenshots.

## Build only if the verified APK is unavailable

Use the exact `459aa7e` source and its dependency lock. A temporary defines JSON outside Git must contain `FIREBASE_PROJECT_ID=demo-fyp-routing`, `FIREBASE_STORAGE_BUCKET=demo-fyp-routing.appspot.com`, `FIREBASE_AUTH_DOMAIN=demo-fyp-routing.firebaseapp.com`, `LOCAL_FIREBASE=true`, and `LOCAL_GENERAL_ROUTING=true`. Supply a syntactically valid fake Firebase API key (`A` followed by 38 zeroes), a matching synthetic sender number and synthetic Android app ID, for example sender `112233445566` and app ID `1:112233445566:android:1234567890abcdef`. Use JSON keys `FIREBASE_API_KEY`, `FIREBASE_MESSAGING_SENDER_ID` and `FIREBASE_APP_ID`. The verified build had no Maps key. For a separately authorized map-enabled demo, only an existing restricted Maps key may be supplied privately. Keep the live Firebase project and provider keys out of the demo configuration.

```powershell
flutter pub get
flutter build apk --debug --no-pub --target-platform android-x64 --dart-define-from-file="<temporary-demo-config.json>"
```

The published checksum identifies the preserved build. A different local debug signer or build environment can produce a different binary. Verify a rebuilt artifact and its installed copy separately. The supported final release-signing procedure and update limitations remain in the [Phase 12C checkpoint](../phase12/phase12c_checkpoint.md).

## Install, demonstrate and shut down

1. Start a separate x86_64 Android AVD with a virtual back camera, read-only and with snapshots disabled. Use an unused emulator port such as 5556. Identify its serial with `adb devices`. Do not use the production-connected AVD or overwrite an existing production app.
2. Use only that serial with `adb -s emulator-5556 install <retained-apk>` and `adb -s emulator-5556 shell am start -n com.example.issue_report/.MainActivity`. Verify the APK checksum before installation. If needed, get the installed `base.apk` path using `adb -s emulator-5556 shell pm path com.example.issue_report`, pull it and compare hashes.
3. Demonstrate the applicant form, mock camera-based draft without a live call, optional synthetic evidence and local submission. Sign in as the observer to verify pending privacy, then use the local Admin for reviewed moderation and the email preview. The optional fake-send outcome is local only. Reopen the viewer as the observer after approval and verify fresh access is denied after rejection. The cached Home card limitation is recorded separately.
4. Sign out the synthetic sessions from the app. Create an empty `stop` file in the temporary demo directory. The seed exits and `emulators:exec` shuts down the demo services. Close only the isolated AVD. Remove the exact temporary `accounts.json` once the demo finishes. Preserve the verified APK outside Git. Do not export emulator data containing credentials or change device data in the production installation.
