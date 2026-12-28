import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:issue_report/screens/profile_page.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('com.example.issue_report/release');
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;

  Future<void> showProfile(WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ProfilePage(backend: null, onMyIssues: () {}, onSignOut: null),
        ),
      ),
    );
    await tester.scrollUntilVisible(find.text('Version 1.0.2 (3)'), 250);
    await tester.pumpAndSettle();
  }

  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  testWidgets('ordinary Profile shows the installed version only', (
    tester,
  ) async {
    messenger.setMockMethodCallHandler(channel, (call) async {
      expect(call.method, 'installedRelease');
      return {'version': '1.0.2', 'build': 3, 'testerUpdates': false};
    });
    await showProfile(tester);
    expect(find.text('Version 1.0.2 (3)'), findsOneWidget);
    expect(find.text('Check for tester updates'), findsNothing);
  });

  testWidgets('tester check starts only on tap and recovers after failure', (
    tester,
  ) async {
    var attempts = 0;
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'installedRelease') {
        return {'version': '1.0.2', 'build': 3, 'testerUpdates': true};
      }
      expect(call.method, 'checkForTesterUpdate');
      attempts++;
      return 'unavailable';
    });
    await showProfile(tester);
    final check = find.text('Check for tester updates');
    await tester.scrollUntilVisible(check, 100);
    expect(attempts, 0);
    await tester.tap(check);
    await tester.pumpAndSettle();
    expect(attempts, 1);
    expect(find.text('Version 1.0.2 (3)'), findsOneWidget);
    expect(
      find.text('Could not check for updates. Try again when connected.'),
      findsOneWidget,
    );
    expect(
      tester
          .widget<TextButton>(
            find.ancestor(of: check, matching: find.byType(TextButton)),
          )
          .onPressed,
      isNotNull,
    );
  });
}
