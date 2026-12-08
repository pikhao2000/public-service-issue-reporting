import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:issue_report/main.dart';
import 'package:issue_report/screens/home_page.dart';

void main() {
  testWidgets('Admin preview verifies a pending report', (tester) async {
    await tester.pumpWidget(const MyApp());
    final preview = find.text('Preview Admin Dashboard');
    await tester.ensureVisible(preview);
    await tester.tap(preview);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Review Pending Issues'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Broken streetlight near Tamarind Square'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New status'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Verified').last);
    await tester.pumpAndSettle();
    final update = find.text('Update Status');
    await tester.dragUntilVisible(
      update.hitTestable(),
      find.byType(ListView),
      const Offset(0, -180),
    );
    await tester.tap(update);
    await tester.pumpAndSettle();
    await tester.tap(find.text('All'));
    await tester.pumpAndSettle();
    expect(find.text('Majlis Perbandaran Sepang · Verified'), findsOneWidget);
  });

  testWidgets('My Issues lists submitted reports and opens their details', (
    tester,
  ) async {
    await tester.pumpWidget(const MaterialApp(home: HomePage()));
    await tester.tap(find.text('My Issues'));
    await tester.pumpAndSettle();
    expect(find.text('No reports yet'), findsOneWidget);
    await tester.tap(find.text('Report an Issue'));
    await tester.pumpAndSettle();

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'Damaged sidewalk');
    await tester.tap(find.text('Category'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Infrastructure').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Municipal Council'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Majlis Perbandaran Sepang').last);
    await tester.pumpAndSettle();
    await tester.enterText(fields.at(1), 'A cracked slab is blocking access.');
    await tester.enterText(fields.at(2), 'Main Street');
    await tester.dragUntilVisible(
      find.text('Submit'),
      find.byType(ListView),
      const Offset(0, -200),
    );
    await tester.tap(find.text('Submit'));
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(SnackBarAction, 'View Details'));
    await tester.pumpAndSettle();
    expect(find.text('Tracking: Damaged sidewalk'), findsOneWidget);
    expect(find.text('Majlis Perbandaran Sepang'), findsOneWidget);
    expect(find.text('Pending'), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.text('My Issues'));
    await tester.pumpAndSettle();
    expect(find.text('Fallen Power Line on Juniper Ave'), findsNothing);
    expect(find.text('Main Street · Pending'), findsOneWidget);
    await tester.tap(find.text('Damaged sidewalk'));
    await tester.pumpAndSettle();
    expect(find.text('Tracking: Damaged sidewalk'), findsOneWidget);
  });

  testWidgets('Valid preview login opens the Home feed', (tester) async {
    await tester.pumpWidget(const MyApp());
    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'resident@example.com');
    await tester.enterText(fields.at(1), 'preview-password');
    await tester.tap(find.text('Login'));
    await tester.pumpAndSettle();

    expect(find.text('Most Upvoted Issues'), findsOneWidget);
    expect(find.text('Fallen Power Line on Juniper Ave'), findsOneWidget);
    expect(find.text('My Issues'), findsOneWidget);

    final streetlightCard = find.ancestor(
      of: find.text('Broken Streetlight at Elm & 3rd'),
      matching: find.byType(Card),
    );
    final details = find.descendant(
      of: streetlightCard,
      matching: find.text('View Details'),
    );
    await tester.drag(find.byType(ListView), const Offset(0, -250));
    await tester.pumpAndSettle();
    await tester.ensureVisible(details);
    await tester.pumpAndSettle();
    await tester.tap(details);
    await tester.pumpAndSettle();

    expect(
      find.text('Tracking: Broken Streetlight at Elm & 3rd'),
      findsOneWidget,
    );
    expect(find.text('Status Timeline'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Current stage'), 100);
    expect(find.text('Current stage'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('My Issues'), findsOneWidget);
  });

  testWidgets('Login opens registration and can be reached again', (
    tester,
  ) async {
    await tester.pumpWidget(const MyApp());

    expect(find.text('Welcome Back'), findsOneWidget);
    await tester.tap(find.text('Login'));
    await tester.pumpAndSettle();
    expect(find.text('Enter your email or username.'), findsOneWidget);

    await tester.ensureVisible(find.text('Sign Up'));
    await tester.tap(find.text('Sign Up'));
    await tester.pumpAndSettle();
    expect(find.text('Create Your Account'), findsOneWidget);

    await tester.ensureVisible(find.text('Log In'));
    await tester.tap(find.text('Log In'));
    await tester.pumpAndSettle();
    expect(find.text('Welcome Back'), findsOneWidget);
  });
}
