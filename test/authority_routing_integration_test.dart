import 'dart:async';
import 'dart:convert';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geocoding/geocoding.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:issue_report/models/authority_option.dart';
import 'package:issue_report/models/issue.dart';
import 'package:issue_report/models/routing_boundary.dart';
import 'package:issue_report/screens/home_page.dart';
import 'package:issue_report/screens/report_issue_page.dart';
import 'package:issue_report/services/authority_matcher.dart';
import 'package:issue_report/services/firebase_backend.dart';

class _ReadinessBackend extends Fake implements FirebaseBackend {
  final result = Completer<RoutingReadiness?>();
  int requests = 0;

  @override
  Future<RoutingReadiness?> productionRoutingPilot() {
    requests++;
    return result.future;
  }

  @override
  Stream<List<Issue>> citizenIssues({required bool mine}) =>
      Stream.value(const []);

  @override
  Future<Map<String, String>> activeOptions(
    String collection,
    String field,
  ) async => collection == 'categories'
      ? {'infrastructure': 'Infrastructure'}
      : {'sepang': 'Majlis Perbandaran Sepang'};
}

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
  Map<String, dynamic> androidReadiness({List<Object?>? coverage}) {
    const codec = StandardMessageCodec();
    final decoded = codec.decodeMessage(
      codec.encodeMessage({
        'authorities': [
          {
            'id': 'sepang',
            'authorityName': 'Majlis Perbandaran Sepang',
            'isActive': true,
            'routing': {
              'emailEligible': true,
              'role': 'primary',
              'providerCode': null,
              'categoryIds': ['infrastructure'],
              'serviceCodes': ['municipal_streetlight'],
              'serviceCategoryIds': {'municipal_streetlight': 'infrastructure'},
              'coverage':
                  coverage ??
                  [
                    {
                      'stateCodes': ['selangor'],
                      'jurisdictionCode': 'mps-sepang',
                      'status': 'verified',
                    },
                    {
                      'stateCodes': ['putrajaya'],
                      'status': 'partial',
                    },
                  ],
            },
          },
        ],
        'categories': {'infrastructure': 'Infrastructure'},
      }),
    );
    // FlutterFire 5.8.2 only converts the outer map after the codec round trip.
    return Map<String, dynamic>.from(decoded as Map);
  }

  for (final seconds in [2, 5, 16]) {
    testWidgets('readiness responds within its 15-second budget ($seconds s)', (
      tester,
    ) async {
      var completed = false;
      var requests = 0;
      RoutingReadiness? result;
      final future =
          FirebaseBackend.requestRoutingReadiness((deadline) async {
            expect(deadline, const Duration(seconds: 15));
            requests++;
            await Future<void>.delayed(Duration(seconds: seconds));
            return androidReadiness();
          }).then((value) {
            completed = true;
            result = value;
          });
      await tester.pump(const Duration(seconds: 1));
      expect(completed, isFalse);
      if (seconds > 3) {
        await tester.pump(const Duration(seconds: 3));
        expect(completed, isFalse);
      }
      await tester.pump(
        Duration(
          seconds: (seconds > 15 ? 15 : seconds) - (seconds > 3 ? 4 : 1),
        ),
      );
      expect(completed, isTrue);
      expect(result?.authorities.single.id, seconds > 15 ? isNull : 'sepang');
      if (seconds > 15) await tester.pump(const Duration(seconds: 1));
      await future;
      expect(requests, 1);
    });
  }

  testWidgets(
    'readiness loading prevents duplicates and cancellation discards late result',
    (tester) async {
      final backend = _ReadinessBackend();
      await tester.pumpWidget(MaterialApp(home: HomePage(backend: backend)));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Report'));
      await tester.pump(const Duration(milliseconds: 350));
      expect(find.text('Checking available authorities…'), findsOneWidget);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Report'));
      await tester.pump(const Duration(milliseconds: 350));
      expect(backend.requests, 1);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      backend.result.complete(
        FirebaseBackend.decodeRoutingReadiness(androidReadiness()),
      );
      await tester.pumpAndSettle();
      expect(find.text('Report an Issue'), findsNothing);
      expect(find.text('Home'), findsWidgets);
    },
  );

  testWidgets('disabled readiness opens one legacy report form', (
    tester,
  ) async {
    final backend = _ReadinessBackend();
    await tester.pumpWidget(MaterialApp(home: HomePage(backend: backend)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Report'));
    await tester.tap(find.text('Report'), warnIfMissed: false);
    await tester.pump(const Duration(milliseconds: 350));
    expect(backend.requests, 1);
    backend.result.complete(
      FirebaseBackend.decodeRoutingReadiness({
        'mode': 'disabled',
        'authorities': [],
      }),
    );
    await tester.pumpAndSettle();
    expect(find.text('Report an Issue'), findsOneWidget);
    expect(find.text('Municipal Council'), findsOneWidget);
  });

  testWidgets('unavailable readiness does not silently open the legacy form', (
    tester,
  ) async {
    final backend = _ReadinessBackend();
    await tester.pumpWidget(MaterialApp(home: HomePage(backend: backend)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Report'));
    await tester.pump(const Duration(milliseconds: 350));
    backend.result.complete(
      FirebaseBackend.decodeRoutingReadiness({
        'mode': 'unavailable',
        'authorities': [],
      }),
    );
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Could not check available authorities'),
      findsOneWidget,
    );
    expect(find.text('Report an Issue'), findsNothing);
  });

  test('general readiness requires a reviewed boundary for each recipient', () {
    final data = androidReadiness();
    final row = (data['authorities'] as List).single as Map;
    final routing = row['routing'] as Map;
    routing['coverage'] = [(routing['coverage'] as List).first];
    data['mode'] = 'general';
    data['revision'] = 'synthetic-v1';
    expect(FirebaseBackend.decodeRoutingReadiness(data), isNull);
    row['boundary'] =
        '{"type":"Polygon","coordinates":[[[1,1],[4,1],[1,4],[1,1]],[[2,2],[2.5,2],[2,2.5],[2,2]]]}';
    final result = FirebaseBackend.decodeRoutingReadiness(data)!;
    final boundary = result.boundaries.values.single;
    expect(result.mode, RoutingMode.general);
    expect(result.revision, 'synthetic-v1');
    expect(boundary.contains(latitude: 1.2, longitude: 1.2), isTrue);
    expect(boundary.contains(latitude: 2.1, longitude: 2.1), isFalse);
    expect(boundary.contains(latitude: 1.0, longitude: 1.2), isFalse);
    expect(boundary.contains(latitude: 3.2, longitude: 3.2), isFalse);
  });

  test('Android callable codec preserves verified and partial coverage', () {
    final data = androidReadiness();
    final row = (data['authorities'] as List).single as Map;
    final coverage = ((row['routing'] as Map)['coverage'] as List).first;
    expect(coverage, isA<Map<Object?, Object?>>());
    expect(coverage, isNot(isA<Map<String, dynamic>>()));
    final pilot = FirebaseBackend.decodeRoutingReadiness(data)!;
    final authority = pilot.authorities.single;
    expect(pilot.categories, {'infrastructure': 'Infrastructure'});
    expect(authority.hasEligibleEmail, isTrue);
    expect(authority.coverage.first.districtCode, isNull);
    expect(authority.coverage.last.jurisdictionCode, isNull);
    final matcher = AuthorityMatcher(pilot.authorities);
    AuthorityMatch match(String state, [String? jurisdiction]) => matcher.match(
      location: RoutingLocation(
        stateCode: state,
        jurisdictionCode: jurisdiction,
      ),
      categoryId: 'infrastructure',
      serviceCode: 'municipal_streetlight',
    );
    expect(match('selangor', 'mps-sepang').primary, [authority]);
    expect(match('selangor', 'another-council').primary, isEmpty);
    expect(match('selangor').fallback, RoutingFallback.confirmLocation);
    expect(match('putrajaya').fallback, RoutingFallback.confirmCoverage);
    expect(match('putrajaya').primary, isEmpty);
    expect(match('johor').fallback, RoutingFallback.noVerifiedMatch);
    expect(match('johor').retainSelection('sepang'), isNull);
    expect(match('selangor', 'mps-sepang').retainSelection('sepang'), 'sepang');
  });

  test('invalid coverage fails readiness without broadening authority scope', () {
    for (final invalid in <Object?>[
      'not a map',
      {
        'stateCodes': ['selangor', 'sabah'],
        'status': 'verified',
      },
      {
        'stateCodes': ['selangor', 1],
        'status': 'verified',
      },
      {'stateCodes': [], 'status': 'verified'},
      {'stateCodes': 'selangor', 'status': 'verified'},
      {
        'stateCodes': ['selangor'],
        'status': 'unknown',
      },
      {
        'stateCodes': ['selangor'],
        'status': 'verified',
        'districtCode': 1,
      },
      {
        'stateCodes': ['selangor'],
        'status': 'verified',
        'jurisdictionCode': '',
      },
      {
        'stateCodes': ['selangor'],
      },
    ]) {
      expect(
        FirebaseBackend.decodeRoutingReadiness(
          androidReadiness(coverage: [invalid]),
        ),
        isNull,
        reason: '$invalid must not broaden readiness',
      );
    }
    // The same empty readiness response is used for unsupported builds and users.
    expect(FirebaseBackend.decodeRoutingReadiness({'authorities': []}), isNull);
    expect(FirebaseBackend.decodeRoutingReadiness({}), isNull);
    expect(
      FirebaseBackend.decodeRoutingReadiness(androidReadiness(coverage: [])),
      isNull,
    );
  });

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
    bool pilotOnly = false,
    bool assistedRouting = false,
    bool legacy = false,
    Map<String, RoutingBoundary>? routingBoundaries,
    Future<void> Function(Issue)? onSubmit,
  }) async {
    tester.view.physicalSize = const Size(1080, 2350);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        home: ReportIssuePage(
          assistedRouting: assistedRouting,
          routingBoundaries: routingBoundaries,
          loadOptions: () async => [
            {'infrastructure': 'Infrastructure', 'sanitation': 'Sanitation'},
            legacy ? {'sepang': sepang.name} : <String, String>{},
          ],
          loadRoutingAuthorities: legacy
              ? null
              : () async => [sepang, if (!pilotOnly) putrajaya],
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

  testWidgets('general routing filters the confirmed pin and retains the draft', (
    tester,
  ) async {
    var picks = 0;
    final boundary = RoutingBoundary.parse(
      '{"type":"Polygon","coordinates":[[[101.64,2.91],[101.68,2.91],[101.64,2.95],[101.64,2.91]]]}',
    );
    await openReport(
      tester,
      routingBoundaries: {sepang.id: boundary},
      pickLocation: (_) async => switch (picks++) {
        0 => const LatLng(2.92, 101.65),
        1 => const LatLng(2.921, 101.651),
        _ => const LatLng(2.93, 101.69),
      },
      lookupAddress: (_, _) async => [
        const Placemark(
          street: 'Synthetic Street',
          administrativeArea: 'Selangor',
        ),
      ],
    );
    await tester.enterText(find.byType(TextFormField).first, 'Synthetic draft');
    await choose(tester, 'Category', 'Infrastructure');
    await tester.tap(find.text('Pin on map'));
    await tester.pumpAndSettle();
    await choose(tester, 'Service type', 'Municipal streetlight');
    await choose(tester, selector, sepang.name);
    await tester.tap(find.textContaining('Change pin'));
    await tester.pumpAndSettle();
    expect(find.text(sepang.name), findsWidgets);
    await tester.tap(find.textContaining('Change pin'));
    await tester.pumpAndSettle();
    expect(
      find.text('No verified authority covers this map pin.'),
      findsOneWidget,
    );
    expect(find.text(sepang.name), findsNothing);
    expect(find.text(putrajaya.name), findsNothing);
    expect(find.text('Municipal Council'), findsNothing);
    expect(find.text('Synthetic draft'), findsOneWidget);
  });

  testWidgets(
    'valid no-match keeps routed form and restores eligible options',
    (tester) async {
      var picks = 0;
      await openReport(
        tester,
        pilotOnly: true,
        pickLocation: (_) async => switch (picks++) {
          0 || 2 => const LatLng(2.92, 101.65),
          _ => const LatLng(2.93, 101.69),
        },
        lookupAddress: (latitude, _) async => [
          if (latitude == 2.92)
            const Placemark(
              locality: 'Cyberjaya',
              administrativeArea: 'Selangor',
            )
          else
            const Placemark(
              locality: 'Putrajaya',
              administrativeArea: 'Putrajaya',
            ),
        ],
      );
      await tester.enterText(find.byType(TextFormField).first, 'Unsaved title');
      await choose(tester, 'Category', 'Infrastructure');
      await tester.tap(find.text('Pin on map'));
      await tester.pumpAndSettle();
      await choose(tester, 'Service type', 'Municipal streetlight');
      await choose(tester, selector, sepang.name);
      await tester.tap(find.textContaining('Change pin'));
      await tester.pumpAndSettle();
      expect(
        find.text('No verified email-eligible organization matches.'),
        findsOneWidget,
      );
      expect(find.text('Municipal Council'), findsNothing);
      expect(find.text(sepang.name), findsNothing);
      expect(find.text('Unsaved title'), findsOneWidget);
      await tester.tap(find.textContaining('Change pin'));
      await tester.pumpAndSettle();
      await choose(tester, selector, sepang.name);
      expect(find.text(sepang.name), findsOneWidget);
    },
  );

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
    Issue? submitted;
    await openReport(
      tester,
      stubAi: true,
      onSubmit: (issue) async {
        submitted = issue;
      },
      pickLocation: (_) async => const LatLng(2.92, 101.65),
      lookupAddress: (_, _) async => [
        const Placemark(locality: 'Cyberjaya', administrativeArea: 'Selangor'),
      ],
    );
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
    await choose(tester, 'Sanitation', 'Infrastructure');
    await tester.tap(find.text('Pin on map'));
    await tester.pumpAndSettle();
    await choose(tester, 'Service type', 'Municipal streetlight');
    await choose(tester, selector, sepang.name);
    await tester.ensureVisible(find.text('Submit'));
    await tester.tap(find.text('Submit'));
    await tester.pumpAndSettle();
    expect(submitted?.aiAssisted, isTrue);
    expect(submitted?.council, 'sepang');
    expect(submitted?.routing?['serviceCode'], 'municipal_streetlight');
    expect(submitted?.pin, (latitude: 2.92, longitude: 101.65));
    expect(submitted?.area, 'Cyberjaya, Selangor');
  });

  testWidgets(
    'small assisted form sends and retains the entire draft on retry',
    (tester) async {
      final attempts = <Issue>[];
      await openReport(
        tester,
        assistedRouting: true,
        pickLocation: (_) async => const LatLng(2.93382, 101.63903),
        lookupAddress: (_, _) async => [
          const Placemark(
            street: 'Synthetic Street',
            locality: 'Cyberjaya',
            administrativeArea: 'Selangor',
          ),
        ],
        onSubmit: (issue) async {
          attempts.add(issue);
          if (issue.title.isEmpty) {
            throw FirebaseFunctionsException(
              code: 'invalid-argument',
              message: 'Enter a valid title.',
            );
          }
          throw FirebaseFunctionsException(
            code: 'unavailable',
            message: 'Synthetic network failure.',
          );
        },
      );
      await tester.enterText(find.byType(TextFormField).first, 'Broken light');
      await choose(tester, 'Category', 'Infrastructure');
      await tester.tap(find.text('Pin on map'));
      await tester.pumpAndSettle();
      await choose(tester, 'Service type', 'Municipal streetlight');
      await choose(tester, 'Confirm local authority area', sepang.name);
      await choose(tester, selector, sepang.name);
      await tester.tap(find.byType(CheckboxListTile));
      await tester.enterText(
        find.byType(TextFormField).last,
        'Streetlight rosak, tolong saya.',
      );
      FocusManager.instance.primaryFocus?.unfocus();
      tester.view.physicalSize = const Size(390, 700);
      await tester.pumpAndSettle();
      final scrollable = find.byType(Scrollable).first;

      Future<void> submit() async {
        await tester.scrollUntilVisible(
          find.text('Submit'),
          350,
          scrollable: scrollable,
        );
        await tester.tap(find.text('Submit'));
        await tester.pumpAndSettle();
      }

      await submit();
      await tester.scrollUntilVisible(
        find.text('Issue Title'),
        -350,
        scrollable: scrollable,
      );
      expect(
        (attempts.single.title, find.text('Infrastructure').evaluate().length),
        ('Broken light', 1),
      );
      expect(find.text('Broken light'), findsOneWidget);
      expect(
        find.text('Synthetic Street, Cyberjaya, Selangor'),
        findsOneWidget,
      );
      expect(find.textContaining('Change pin (2.93382, 101.63903)'), findsOne);
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      await submit();
      expect(attempts, hasLength(2));
      for (final attempt in attempts) {
        expect(attempt.title, 'Broken light');
        expect(attempt.category, 'infrastructure');
        expect(attempt.description, 'Streetlight rosak, tolong saya.');
        expect(attempt.area, 'Synthetic Street, Cyberjaya, Selangor');
        expect(attempt.pin, (latitude: 2.93382, longitude: 101.63903));
        expect(attempt.council, 'sepang');
        expect(attempt.routing?['serviceCode'], 'municipal_streetlight');
        expect(attempt.routing?['jurisdictionCode'], 'mps-sepang');
        expect(attempt.attachments, isEmpty);
      }
      expect(
        tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value,
        isTrue,
      );
    },
  );

  testWidgets('legacy title validation and retries retain the attached photo', (
    tester,
  ) async {
    final attempts = <Issue>[];
    await openReport(
      tester,
      legacy: true,
      stubAi: true,
      onSubmit: (issue) async {
        attempts.add(issue);
        throw FirebaseFunctionsException(
          code: 'unavailable',
          message: 'Synthetic network failure.',
        );
      },
    );
    await tester.tap(find.text('Draft with Gemini'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.text('Analyze photo'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.text('Use Draft'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.text('Use draft and attach'));
    await tester.pumpAndSettle();
    await choose(tester, 'Municipal Council', sepang.name);
    final fields = find.byType(TextFormField);
    await tester.enterText(fields.last, 'Synthetic location');
    await tester.enterText(fields.first, '💡' * 61);
    FocusManager.instance.primaryFocus?.unfocus();
    tester.view.physicalSize = const Size(390, 700);
    await tester.pumpAndSettle();

    Future<void> submit() async {
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Submit'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Submit'));
      await tester.pumpAndSettle();
    }

    await submit();
    expect(attempts, isEmpty);
    expect(
      find.text(
        'Use 120 characters or fewer for the title. '
        'Some emojis count as more than one.',
      ),
      findsOneWidget,
    );
    await tester.enterText(fields.first, ' ');
    FocusManager.instance.primaryFocus?.unfocus();
    await submit();
    expect(attempts, isEmpty);
    expect(find.text('Enter an issue title.'), findsOneWidget);
    const title = '路灯 rosak — விளக்கு 42! 💡';
    await tester.enterText(fields.first, '  $title  ');
    FocusManager.instance.primaryFocus?.unfocus();
    await submit();
    expect(attempts, hasLength(1));
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    await submit();
    expect(attempts, hasLength(2));
    for (final issue in attempts) {
      expect(issue.title, title);
      expect(issue.routing, isNull);
      expect(issue.council, 'sepang');
      expect(issue.category, 'sanitation');
      expect(issue.area, 'Synthetic location');
      expect(issue.description, 'Synthetic draft description');
      expect(issue.attachments.single.name, 'report-photo.png');
    }
    expect(
      attempts[1].attachments.single,
      same(attempts[0].attachments.single),
    );
  });

  testWidgets('report titles accept short and multilingual free text', (
    tester,
  ) async {
    await openReport(tester, legacy: true);
    final validate = tester
        .widget<TextFormField>(find.byType(TextFormField).first)
        .validator!;
    for (final title in [
      'Broken light',
      'Lampu jalan rosak',
      '路灯坏了',
      'தெருவிளக்கு பழுதடைந்தது',
      '路灯 rosak — விளக்கு 42! 💡',
      'x',
      '42?!',
      '💡',
      'x' * 120,
      '💡' * 60,
      '\uFEFFNaN\u3000',
    ]) {
      expect(validate(title), isNull, reason: title);
    }
    for (final blank in [null, '', ' \t', '\uFEFF\u3000']) {
      expect(validate(blank), 'Enter an issue title.');
    }
    expect(validate('x' * 121), contains('120 characters'));
    expect(validate('💡' * 61), contains('Some emojis count as more than one'));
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

  test('assisted readiness requires a reviewed projection and revision', () {
    final response = {
      ...androidReadiness(
        coverage: [
          {
            'stateCodes': ['selangor'],
            'jurisdictionCode': 'mps-sepang',
            'status': 'verified',
          },
        ],
      ),
      'mode': 'assisted',
      'revision': 'assisted-fixture-v1',
    };
    final result = FirebaseBackend.decodeRoutingReadiness(response);
    expect(result?.mode, RoutingMode.assisted);
    expect(result?.boundaries, isEmpty);
    expect(result?.revision, 'assisted-fixture-v1');
    expect(
      FirebaseBackend.decodeRoutingReadiness({...response, 'revision': null}),
      isNull,
    );
  });

  testWidgets(
    'assisted reporting requires confirmation and preserves the draft',
    (tester) async {
      var picks = 0;
      Issue? submitted;
      await openReport(
        tester,
        assistedRouting: true,
        pilotOnly: true,
        pickLocation: (_) async => switch (picks++) {
          0 => const LatLng(2.92, 101.65),
          1 => null,
          _ => const LatLng(2.93, 101.69),
        },
        lookupAddress: (lat, _) async => [
          if (lat == 2.92)
            const Placemark(
              locality: 'Cyberjaya',
              administrativeArea: 'Selangor',
            )
          else
            const Placemark(
              locality: 'Putrajaya',
              administrativeArea: 'Putrajaya',
            ),
        ],
        onSubmit: (issue) async {
          submitted = issue;
          throw StateError('Synthetic submission failure');
        },
      );
      await tester.enterText(
        find.byType(TextFormField).first,
        'Synthetic title',
      );
      await choose(tester, 'Category', 'Infrastructure');
      await tester.tap(find.text('Pin on map'));
      await tester.pumpAndSettle();
      expect(find.text('Cyberjaya, Selangor'), findsOneWidget);
      await choose(tester, 'Service type', 'Municipal streetlight');
      expect(
        find.text('Confirm the location or local authority area.'),
        findsOneWidget,
      );
      expect(find.byType(CheckboxListTile), findsNothing);
      await choose(tester, 'Confirm local authority area', sepang.name);
      await choose(tester, selector, sepang.name);
      await tester.enterText(
        find.byType(TextFormField).last,
        'Synthetic description',
      );
      await tester.ensureVisible(find.text('Submit'));
      await tester.tap(find.text('Submit'));
      await tester.pumpAndSettle();
      expect(submitted, isNull);
      await tester.ensureVisible(find.byType(CheckboxListTile));
      await tester.tap(find.byType(CheckboxListTile));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Submit'));
      await tester.tap(find.text('Submit'));
      await tester.pumpAndSettle();
      expect(submitted?.routing?['jurisdictionCode'], 'mps-sepang');
      expect(submitted?.routing?['districtCode'], isNull);
      await tester.ensureVisible(find.textContaining('Change pin'));
      await tester.tap(find.textContaining('Change pin'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value,
        isTrue,
      );
      await tester.tap(find.textContaining('Change pin'));
      await tester.pumpAndSettle();
      expect(
        find.text('No reviewed authority matches these selections.'),
        findsOneWidget,
      );
      expect(find.byType(CheckboxListTile), findsNothing);
      expect(find.text('Synthetic title'), findsOneWidget);
      expect(find.text('Synthetic description'), findsOneWidget);
      expect(find.text('Putrajaya'), findsOneWidget);
    },
  );
}
