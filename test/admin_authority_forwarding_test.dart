import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:issue_report/screens/admin_authority_forwarding.dart';

const _recipient = 'complaints@fixture.example.com';
const _message = {
  'from': 'sender@fixture.example.com',
  'to': [_recipient],
  'subject': 'Public service complaint · test-report',
  'text':
      'Dear Synthetic Municipal Council team,\n\n'
      'An administrator reviewed and verified the following complaint.\n\n'
      'Reference: test-report\n'
      'Responsible authority: Synthetic Municipal Council\n'
      'Title: Broken streetlight\n'
      'Category: Infrastructure\n'
      'Service: municipal streetlight\n'
      'Submitted: 2026-01-03 (UTC)\n'
      'Reported address: Synthetic Avenue\n\n'
      'Complaint description\n'
      'The light outside the crossing is out.',
};
const _eligible = {
  'authorityId': 'synthetic-council',
  'authorityName': 'Synthetic Municipal Council',
  'recipient': _recipient,
  'status': 'awaiting_approval',
  'approvalToken': 'preview-token',
  'message': _message,
};

Future<String?> _evidenceFont(WidgetTester tester, String? screenshots) async {
  if (screenshots == null) return null;
  return tester.runAsync<String?>(() async {
    final flutterRoot = Platform.environment['FLUTTER_ROOT'];
    if (flutterRoot != null) {
      final icons = File(
        '$flutterRoot/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf',
      );
      if (icons.existsSync()) {
        final loader = FontLoader('MaterialIcons')
          ..addFont(icons.readAsBytes().then(ByteData.sublistView));
        await loader.load();
      }
    }
    final fontPath = Platform.isWindows
        ? r'C:\Windows\Fonts\segoeui.ttf'
        : '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
    if (!File(fontPath).existsSync()) return null;
    final loader = FontLoader('EvidenceSans')
      ..addFont(File(fontPath).readAsBytes().then(ByteData.sublistView));
    await loader.load();
    return 'EvidenceSans';
  });
}

Future<void> _capture(
  WidgetTester tester,
  GlobalKey key,
  String? screenshots,
  String name,
) async {
  if (screenshots == null) return;
  final boundary =
      key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
  await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 2);
    try {
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      await File('$screenshots/$name.png').writeAsBytes(
        bytes!.buffer.asUint8List(bytes.offsetInBytes, bytes.lengthInBytes),
      );
    } finally {
      image.dispose();
    }
  });
}

void main() {
  testWidgets(
    'preview is explicit, cancel does not send, confirmation sends once',
    (tester) async {
      final calls = <Map<String, dynamic>>[];
      final key = GlobalKey();
      final screenshots = Platform.environment['FYP_PHASE10C_SCREENSHOTS'];
      final font = await _evidenceFont(tester, screenshots);
      tester.view.physicalSize = const Size(420, 760);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      Future<void> capture(String name) =>
          _capture(tester, key, screenshots, name);

      await tester.pumpWidget(
        RepaintBoundary(
          key: key,
          child: MaterialApp(
            debugShowCheckedModeBanner: false,
            theme: ThemeData(
              colorScheme: ColorScheme.fromSeed(
                seedColor: const Color(0xFF087DE8),
                primary: const Color(0xFF087DE8),
              ),
              scaffoldBackgroundColor: const Color(0xFFF4F5F6),
              appBarTheme: const AppBarTheme(backgroundColor: Colors.white),
              cardTheme: CardThemeData(
                color: Colors.white,
                elevation: 0,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                  side: const BorderSide(color: Color(0xFFD7DEEA)),
                ),
              ),
              fontFamily: font,
            ),
            home: Scaffold(
              appBar: AppBar(title: const Text('Update Issue')),
              body: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  const Text('Broken streetlight'),
                  AdminAuthorityForwarding(
                    issueId: 'test-report',
                    authority: 'Synthetic Municipal Council',
                    load: (_) async => calls.isEmpty
                        ? _eligible
                        : {
                            'authorityName': _eligible['authorityName'],
                            'recipient': _recipient,
                            'status': 'accepted',
                            'attemptedAt': '2026-01-03T10:00:00Z',
                          },
                    forward: (request) async => calls.add(request),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Awaiting Admin approval'), findsOneWidget);
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Forward Complaint'),
            )
            .onPressed,
        isNull,
      );
      await capture('phase10c-authority-forwarding');

      await tester.tap(find.text('Preview Email'));
      await tester.pumpAndSettle();
      expect(find.text('Email preview'), findsOneWidget);
      expect(find.text('To $_recipient'), findsOneWidget);
      expect(find.text(_message['text'] as String), findsOneWidget);
      await capture('phase10c-email-preview');
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Forward Complaint'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(calls, isEmpty);

      await tester.tap(find.text('Forward Complaint'));
      await tester.pumpAndSettle();
      await capture('phase10c-forwarding-confirmation');
      await tester.tap(find.text('Confirm forwarding'));
      await tester.pumpAndSettle();
      expect(calls.single, {
        'issueId': 'test-report',
        'authorityId': 'synthetic-council',
        'mode': 'complaint',
        'confirmSend': true,
        'approvalToken': 'preview-token',
      });
      expect(find.text('Accepted by email provider'), findsOneWidget);
      expect(
        find.text('Inbox delivery has not been confirmed.'),
        findsOneWidget,
      );
      expect(find.textContaining('Attempt ·'), findsOneWidget);
      await capture('phase10c-provider-accepted');
    },
  );

  testWidgets('delivery history shows verified events and failure details', (
    tester,
  ) async {
    final key = GlobalKey();
    final screenshots = Platform.environment['FYP_PHASE10D_SCREENSHOTS'];
    final font = await _evidenceFont(tester, screenshots);
    tester.view.physicalSize = const Size(420, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    var status = 'delivered';
    const timestamp = '2026-01-03T10:00:00Z';
    const later = '2026-01-03T10:03:00Z';
    await tester.pumpWidget(
      RepaintBoundary(
        key: key,
        child: MaterialApp(
          debugShowCheckedModeBanner: false,
          theme: ThemeData(
            fontFamily: font,
            scaffoldBackgroundColor: const Color(0xFFF4F5F6),
            colorScheme: ColorScheme.fromSeed(
              seedColor: const Color(0xFF087DE8),
            ),
          ),
          home: Scaffold(
            appBar: AppBar(title: const Text('Update Issue')),
            body: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                const Text('Synthetic streetlight complaint'),
                AdminAuthorityForwarding(
                  issueId: 'synthetic',
                  authority: 'Synthetic Municipal Council',
                  load: (_) async => {
                    'recipient': _recipient,
                    'status': status,
                    'attemptedAt': timestamp,
                    if (status == 'failed')
                      'reason':
                          'The provider declined the request because a sending limit was reached.',
                    'history': [
                      {
                        'label': 'Authority forwarding',
                        'status': status,
                        'authority': 'Synthetic Municipal Council',
                        'recipient': _recipient,
                        'approvedAt': timestamp,
                        'attemptedAt': timestamp,
                        'acceptedAt': status == 'delivered' ? timestamp : null,
                        'deliveredAt': status == 'delivered' ? later : null,
                        'outcomeAt': later,
                        if (status == 'failed')
                          'reason':
                              'The provider declined the request because a sending limit was reached.',
                        if (status == 'delivered')
                          'events': [
                            {'status': 'delivered', 'occurredAt': later},
                            {
                              'status': 'delayed',
                              'occurredAt': '2026-01-03T10:01:00Z',
                            },
                          ],
                      },
                    ],
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Delivered to recipient mail server'), findsOneWidget);
    await tester.tap(find.text('Delivery history'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Provider accepted ·'), findsOneWidget);
    expect(find.textContaining('Delivery delayed ·'), findsOneWidget);
    expect(find.textContaining('Delivered to mail server ·'), findsOneWidget);
    await _capture(tester, key, screenshots, 'phase10d-delivery-history');
    status = 'failed';
    await tester.tap(find.byTooltip('Refresh forwarding status'));
    await tester.pumpAndSettle();
    expect(find.text('Failed'), findsOneWidget);
    expect(find.textContaining('sending limit was reached'), findsNWidgets(2));
    expect(find.textContaining('Delivered to mail server ·'), findsNothing);
    await _capture(tester, key, screenshots, 'phase10d-delivery-failed');
  });

  testWidgets(
    'ineligible and terminal states explain why forwarding is disabled',
    (tester) async {
      for (final (state, label) in [
        ('awaiting_approval', 'Awaiting Admin approval'),
        ('held', 'Held'),
        ('failed', 'Failed'),
        ('bounced', 'Bounced'),
        ('delayed', 'Delivery delayed'),
        ('uncertain', 'Delivery uncertain'),
        ('sending', 'Sending'),
        ('not_forwarded', 'Not forwarded'),
      ]) {
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: AdminAuthorityForwarding(
                key: ValueKey(state),
                issueId: 'synthetic',
                authority: 'Synthetic Council',
                load: (_) async => {
                  'status': state,
                  'reason': 'Production forwarding is disabled.',
                },
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text(label), findsOneWidget);
        expect(
          tester
              .widget<FilledButton>(
                find.widgetWithText(FilledButton, 'Forward Complaint'),
              )
              .onPressed,
          isNull,
        );
      }
    },
  );
}
