import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:issue_report/screens/authority_directory_page.dart';

void main() {
  const initial = <String, dynamic>{
    'authorityName': 'MPSepang local fixture',
    'shortName': 'MPS',
    'state': 'Selangor',
    'jurisdiction': 'Sepang',
    'complaintEmail': 'aduan@mpsepang.gov.my',
    'isActive': true,
    'routing': {
      'organizationType': 'municipal_council',
      'serviceCategoryIds': {'municipal_streetlight': 'infrastructure'},
      'coverage': [
        {
          'stateCodes': ['selangor'],
          'jurisdictionCode': 'mps-sepang',
          'districtCode': null,
          'status': 'verified',
        },
      ],
      'emailVerificationStatus': 'verified',
      'verificationSource': 'https://www.mpsepang.gov.my/jabatan-pengurusan/',
      'lastVerified': '2026-12-23',
    },
  };

  testWidgets(
    'structured routing controls save the unchanged callable contract',
    (tester) async {
      tester.view.physicalSize = const Size(530, 1090);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      Map<String, dynamic>? saved;
      final boundary = GlobalKey();
      await tester.pumpWidget(
        RepaintBoundary(
          key: boundary,
          child: MaterialApp(
            home: AuthorityEditor(
              id: 'sepang',
              initial: initial,
              routingEnabled: true,
              loadCategories: () async => {
                'infrastructure': 'Infrastructure',
                'sanitation': 'Sanitation',
              },
              saveAuthority: (payload) async => saved = payload,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      Future<void> tap(Finder finder) async {
        await tester.ensureVisible(finder);
        await tester.tap(finder);
        await tester.pumpAndSettle();
      }

      await tap(find.widgetWithText(CheckboxListTile, 'Waste'));
      await tap(find.text('Waste category'));
      await tester.tap(find.text('Sanitation').last);
      await tester.pumpAndSettle();
      await tap(find.text('Add coverage area'));
      final second = find.byType(Card).last;
      await tap(
        find.descendant(
          of: second,
          matching: find.widgetWithText(FilterChip, 'Johor'),
        ),
      );
      expect(find.text('Coverage area 2'), findsOneWidget);
      await tap(find.byTooltip('Remove coverage area 2'));
      expect(find.text('Coverage area 2'), findsNothing);

      final output = Platform.environment['FYP_PHASE9E_SCREENSHOT'];
      if (output != null) {
        await tester.ensureVisible(find.text('Geographical coverage'));
        await tester.pumpAndSettle();
        await tester.runAsync(() async {
          final image =
              await (boundary.currentContext!.findRenderObject()!
                      as RenderRepaintBoundary)
                  .toImage(pixelRatio: 1.5);
          final png = await image.toByteData(format: ui.ImageByteFormat.png);
          await File(output).writeAsBytes(png!.buffer.asUint8List());
          image.dispose();
        });
      }

      await tap(find.text('Save local authority'));
      expect(saved?['authorityId'], 'sepang');
      expect(saved?['contactPhone'], '');
      final routing = saved?['routing'] as Map;
      expect(routing['serviceCategoryIds'], {
        'municipal_streetlight': 'infrastructure',
        'waste': 'sanitation',
      });
      expect(
        routing['coverage'],
        initial['routing'] is Map
            ? (initial['routing'] as Map)['coverage']
            : null,
      );
      expect(routing['emailVerificationStatus'], 'verified');
    },
  );

  testWidgets('legacy editor omits routing payload and still requires email', (
    tester,
  ) async {
    Map<String, dynamic>? saved;
    await tester.pumpWidget(
      MaterialApp(
        home: AuthorityEditor(
          id: 'sepang',
          initial: {
            ...initial,
            'contactPhone': '03-8319 0200',
            'complaintEmail': '',
          },
          routingEnabled: false,
          loadCategories: () async =>
              throw StateError('Legacy should not load categories'),
          saveAuthority: (payload) async => saved = payload,
        ),
      ),
    );
    final save = find.text('Save local authority');
    await tester.ensureVisible(save);
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(saved, isNull);
    expect(find.text('Enter complaint email.'), findsOneWidget);
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Complaint email'),
      'aduan@mpsepang.gov.my',
    );
    await tester.ensureVisible(save);
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(saved?['routing'], isNull);
  });
}
