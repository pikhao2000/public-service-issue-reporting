import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geocoding/geocoding.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:issue_report/models/authority_option.dart';
import 'package:issue_report/models/issue.dart';
import 'package:issue_report/screens/report_issue_page.dart';

AuthorityOption council(String id, String name, String state, String area) =>
    AuthorityOption.fromPublicDirectory(id, {
      'authorityName': name,
      'isActive': true,
      'routing': {
        'emailEligible': true,
        'categoryIds': ['infrastructure'],
        'serviceCodes': ['municipal_streetlight'],
        'serviceCategoryIds': {'municipal_streetlight': 'infrastructure'},
        'coverage': [
          {
            'stateCodes': [state],
            'jurisdictionCode': area,
            'status': 'verified',
          },
        ],
      },
    });

void main() {
  final sepang = council(
    'sepang',
    'Majlis Perbandaran Sepang',
    'selangor',
    'mps-sepang',
  );
  final putrajaya = council(
    'ppj-demo',
    'Putrajaya fixture',
    'putrajaya',
    'ppj',
  );
  const selector = 'Responsible Authority / Service Provider';

  Future<void> choose(WidgetTester tester, String label, String option) async {
    await tester.ensureVisible(find.text(label).first);
    await tester.tap(find.text(label).first);
    await tester.pumpAndSettle();
    await tester.tap(find.text(option).last);
    await tester.pumpAndSettle();
  }

  Future<void> openReport(
    WidgetTester tester, {
    Future<LatLng?> Function(LatLng?)? pickLocation,
    Future<List<Placemark>> Function(double, double)? lookupAddress,
    bool stubAi = false,
    Future<void> Function(Issue)? onSubmit,
  }) async {
    tester.view.physicalSize = const Size(1080, 2350);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        home: ReportIssuePage(
          loadOptions: () async => [
            {'infrastructure': 'Infrastructure', 'sanitation': 'Sanitation'},
            <String, String>{},
          ],
          loadRoutingAuthorities: () async => [sepang, putrajaya],
          pickLocation: pickLocation,
          lookupAddress: lookupAddress,
          onSubmit:
              onSubmit ?? (_) async => fail('Submission is outside this test.'),
          captureDraftPhoto: stubAi
              ? () async => base64Decode(
                  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLeQAAAAASUVORK5CYII=',
                )
              : null,
          analyzePhoto: stubAi
              ? (_) async => {
                  'issueDetected': true,
                  'categoryId': 'sanitation',
                  'title': 'Blocked drain',
                  'description': 'Synthetic draft description',
                }
              : null,
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets(
    'pin matches Cyberjaya, cancellation retains selection, new area clears it',
    (tester) async {
      var picks = 0;
      Issue? submitted;
      await openReport(
        tester,
        onSubmit: (issue) async {
          submitted = issue;
          throw StateError('Synthetic submission failure');
        },
        pickLocation: (_) async => switch (picks++) {
          0 => const LatLng(2.92, 101.65),
          1 => null,
          _ => const LatLng(2.93, 101.69),
        },
        lookupAddress: (lat, _) async => [
          if (lat == 2.92)
            const Placemark(
              street: 'Pilot Street',
              locality: 'Cyberjaya',
              administrativeArea: 'Selangor',
            )
          else
            const Placemark(
              street: 'Second Street',
              locality: 'Putrajaya',
              administrativeArea: 'Putrajaya',
            ),
        ],
      );
      await tester.enterText(find.byType(TextFormField).first, 'Unsaved title');
      await choose(tester, 'Category', 'Infrastructure');
      await tester.tap(find.text('Pin on map'));
      await tester.pumpAndSettle();
      expect(find.text('Pilot Street, Cyberjaya, Selangor'), findsOneWidget);
      await choose(tester, 'Service type', 'Municipal streetlight');
      await choose(tester, selector, sepang.name);

      await tester.tap(find.textContaining('Change pin'));
      await tester.pumpAndSettle();
      expect(find.text(sepang.name), findsOneWidget);

      await tester.tap(find.textContaining('Change pin'));
      await tester.pumpAndSettle();
      expect(find.text(sepang.name), findsNothing);
      expect(find.text('Unsaved title'), findsOneWidget);
      expect(find.text('Second Street, Putrajaya'), findsOneWidget);
      await choose(tester, 'Confirm local authority area', putrajaya.name);
      await choose(tester, selector, putrajaya.name);
      expect(find.text(putrajaya.name), findsNWidgets(2));
      await tester.enterText(
        find.byType(TextFormField).last,
        'Unsaved description',
      );
      await tester.ensureVisible(find.text('Submit'));
      await tester.tap(find.text('Submit'));
      await tester.pumpAndSettle();
      expect(submitted?.council, 'ppj-demo');
      expect(submitted?.routing, {
        'stateCode': 'putrajaya',
        'districtCode': null,
        'jurisdictionCode': 'ppj',
        'serviceCode': 'municipal_streetlight',
        'providerCode': null,
        'role': 'primary',
      });
      expect(submitted?.pin?.latitude, 2.93);
      expect(
        find.textContaining('Your draft is still in the form'),
        findsOneWidget,
      );
      expect(find.text('Unsaved description'), findsOneWidget);
    },
  );

  testWidgets('manual location and stubbed Gemini category refresh routing', (
    tester,
  ) async {
    await openReport(tester, stubAi: true);
    await choose(tester, 'Category', 'Infrastructure');
    await choose(tester, 'Confirm state', 'Selangor');
    await choose(tester, 'Service type', 'Municipal streetlight');
    await choose(tester, 'Confirm local authority area', sepang.name);
    await choose(tester, selector, sepang.name);
    await tester.tap(find.text('Draft with Gemini'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.text('Analyze photo'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.text('Use Draft'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.text('Use draft only'));
    await tester.pumpAndSettle();
    expect(find.text('Sanitation'), findsOneWidget);
    expect(find.text('Blocked drain'), findsOneWidget);
    expect(find.text('Synthetic draft description'), findsOneWidget);
    final select = tester.widget<DropdownButtonFormField<String>>(
      find.byKey(const ValueKey<(String, String?)>((selector, null))),
    );
    expect(select.initialValue, isNull);
  });

  test(
    'public eligibility is a server projection and does not expose email',
    () {
      expect(sepang.hasEligibleEmail, isTrue);
      expect(sepang.complaintEmail, isNull);
      final old = AuthorityOption.fromPublicDirectory('legacy', {
        'authorityName': 'Old record',
        'isActive': true,
      });
      expect(old.hasEligibleEmail, isFalse);
      expect(old.id, 'legacy');
    },
  );
}
