import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:issue_report/models/authority_option.dart';
import 'package:issue_report/services/authority_matcher.dart';

void main() {
  final directory =
      jsonDecode(
            File(
              'doc/phase9/authority_directory_draft.json',
            ).readAsStringSync(),
          )
          as Map<String, dynamic>;
  final rows = (directory['authorities'] as List).cast<Map<String, dynamic>>();
  final options = rows.map(AuthorityOption.fromJson).toList();
  final proposedRows = rows.where((row) => row['coverageLimitations'] != null);
  final mappings = [
    for (final mapping in directory['localityMappings'] as List)
      LocalityJurisdiction(
        stateCode: mapping['stateCode'] as String,
        districtCode: mapping['districtCode'] as String,
        localityCode: mapping['localityCode'] as String,
        jurisdictionCode: mapping['jurisdictionCode'] as String,
      ),
  ];

  AuthorityOption councilFixture(String id, String state) => AuthorityOption(
    id: id,
    name: id,
    categoryIds: const {'infrastructure'},
    serviceCodes: const {'municipal_streetlight'},
    coverage: [
      AuthorityCoverage(stateCodes: {state}, jurisdictionCode: id),
    ],
    complaintEmail: 'complaints@fixture.test',
    emailVerified: true,
    isActive: true,
  );

  final matcher = AuthorityMatcher([
    ...options,
    councilFixture('kulim', 'kedah'),
    councilFixture('dbkl-fixture', 'kuala-lumpur'),
    councilFixture('johor-bahru', 'johor'),
    councilFixture('ppj-fixture', 'putrajaya'),
  ], localityMappings: mappings);
  const cyberjaya = RoutingLocation(
    stateCode: 'selangor',
    localityCode: 'cyberjaya',
  );
  AuthorityMatch route(
    String? service, {
    RoutingLocation location = cyberjaya,
    String category = 'infrastructure',
    String? provider,
  }) => matcher.match(
    location: location,
    categoryId: category,
    serviceCode: service,
    selectedProviderCode: provider,
  );
  List<String> ids(List<AuthorityOption> entries) =>
      entries.map((entry) => entry.id).toList();

  test('directory validates source metadata, routing scope and uniqueness', () {
    expect(directory['schemaVersion'], 1);
    expect(
      (directory['scopeStateCodes'] as List).toSet(),
      AuthorityMatcher.supportedStates,
    );
    expect(options, isNotEmpty);
    expect(ids(options).toSet(), hasLength(options.length));
    expect(
      options.map((entry) => entry.name.toLowerCase()).toSet(),
      hasLength(options.length),
    );
    expect(options.every((entry) => entry.hasEligibleEmail), isTrue);
    for (final (index, row) in rows.indexed) {
      final entry = options[index];
      expect(entry.id, matches(r'^[a-z0-9]+(?:-[a-z0-9]+)*$'));
      for (final field in ['authorityName', 'shortName', 'organizationType']) {
        expect(
          row[field],
          isA<String>().having((s) => s.trim(), field, isNotEmpty),
        );
      }
      expect(DateTime.tryParse(row['lastVerified'] as String), isNotNull);
      expect(entry.categoryIds, isNotEmpty);
      expect(
        entry.categoryIds.difference({'infrastructure', 'sanitation'}),
        isEmpty,
      );
      expect(entry.serviceCodes, isNotEmpty);
      expect(entry.serviceCategoryIds.keys.toSet(), entry.serviceCodes);
      expect(entry.serviceCategoryIds.values.toSet(), entry.categoryIds);
      expect(entry.coverage, isNotEmpty);
      for (final key in ['website', 'sourceUrl', 'complaintPortalUrl']) {
        final value = row[key] as String?;
        if (value == null && key == 'complaintPortalUrl') continue;
        final uri = Uri.parse(value!);
        expect(uri.scheme, 'https');
        expect(uri.host, isNotEmpty);
      }
      for (final coverage in entry.coverage) {
        expect(coverage.stateCodes, isNotEmpty);
        expect(
          coverage.stateCodes.difference(AuthorityMatcher.supportedStates),
          isEmpty,
        );
      }
      for (final coverage in row['coverage'] as List) {
        expect(Uri.parse(coverage['sourceUrl'] as String).host, isNotEmpty);
      }
    }
    final excluded = (directory['excluded'] as List).map((row) => row['name']);
    expect(
      options.map((entry) => entry.name).toSet().intersection(excluded.toSet()),
      isEmpty,
    );
  });

  test('new council proposals stay inactive and partial in each state', () {
    expect(proposedRows, isNotEmpty);
    for (final row in proposedRows) {
      final proposal = AuthorityOption.fromJson(row);
      expect(proposal.isActive, isFalse, reason: proposal.id);
      expect(row['routingRequired'], isNull);
      expect(row['routingAvailable'], isNull);
      final location = RoutingLocation(
        stateCode: row['state'] as String,
        jurisdictionCode: row['jurisdiction'] as String,
      );
      final activeFixture = AuthorityOption.fromJson({
        ...row,
        'isActive': true,
      });
      for (final service in proposal.serviceCodes) {
        AuthorityMatch match(AuthorityOption authority) =>
            AuthorityMatcher([authority]).match(
              location: location,
              categoryId: proposal.serviceCategoryIds[service]!,
              serviceCode: service,
            );
        expect(match(proposal).fallback, RoutingFallback.noVerifiedMatch);
        expect(match(activeFixture).fallback, RoutingFallback.confirmCoverage);
        expect(match(activeFixture).primary, isEmpty);
      }
    }
  });

  test('multiple primary recipients stay selectable only in their scope', () {
    final fixture = AuthorityMatcher([
      councilFixture('mps-sepang', 'selangor'),
      AuthorityOption(
        id: 'another-primary',
        name: 'Another primary',
        categoryIds: const {'infrastructure'},
        serviceCodes: const {'municipal_streetlight'},
        coverage: const [
          AuthorityCoverage(
            stateCodes: {'selangor'},
            districtCode: 'sepang',
            jurisdictionCode: 'mps-sepang',
          ),
        ],
        complaintEmail: 'complaints@fixture.test',
        emailVerified: true,
        isActive: true,
      ),
    ]);
    AuthorityMatch match(String districtCode) => fixture.match(
      location: RoutingLocation(
        stateCode: 'selangor',
        districtCode: districtCode,
        jurisdictionCode: 'mps-sepang',
      ),
      categoryId: 'infrastructure',
      serviceCode: 'municipal_streetlight',
    );
    final eligible = match('sepang');
    expect(
      ids(eligible.primary),
      unorderedEquals(['mps-sepang', 'another-primary']),
    );
    expect(eligible.escalation, isEmpty);
    expect(eligible.retainSelection('another-primary'), 'another-primary');
    expect(ids(match('gombak').primary), ['mps-sepang']);
    expect(match('gombak').retainSelection('another-primary'), isNull);
  });

  test(
    'Cyberjaya streetlight selects Sepang and excludes unrelated councils',
    () {
      expect(ids(route('municipal_streetlight').primary), ['sepang']);
    },
  );

  test('confirmed TNB streetlight and electricity select TNB only', () {
    expect(ids(route('tnb_streetlight').primary), ['tnb']);
    expect(ids(route('electricity_supply').primary), ['tnb']);
  });

  test('confirmed jurisdiction change selects a different council fixture', () {
    final result = route(
      'municipal_streetlight',
      location: const RoutingLocation(
        stateCode: 'putrajaya',
        jurisdictionCode: 'ppj-fixture',
      ),
    );
    expect(ids(result.primary), ['ppj-fixture']);
    expect(result.retainSelection('sepang'), isNull);
  });

  test(
    'internet requires subscription; unsupported provider returns no match',
    () {
      expect(route('internet').fallback, RoutingFallback.confirmProvider);
      expect(ids(route('internet', provider: 'unifi').primary), ['unifi']);
      expect(
        route('internet', provider: 'other').fallback,
        RoutingFallback.noVerifiedMatch,
      );
    },
  );

  test(
    'water matches verified operator region without guessing in Selangor',
    () {
      expect(
        ids(
          route(
            'water_supply',
            location: const RoutingLocation(stateCode: 'johor'),
          ).primary,
        ),
        ['ranhill-saj'],
      );
      expect(route('water_supply').fallback, RoutingFallback.noVerifiedMatch);
    },
  );

  test('unknown roads ask for ownership before matching JKR', () {
    expect(
      route('road_unknown').fallback,
      RoutingFallback.confirmRoadOwnership,
    );
    expect(ids(route('jkr_road').primary), ['jkr']);
  });

  test('ambiguous and contradictory locations require confirmation', () {
    for (final location in [
      const RoutingLocation(stateCode: 'selangor', isAmbiguous: true),
      const RoutingLocation(
        stateCode: 'selangor',
        localityCode: 'cyberjaya',
        districtCode: 'gombak',
      ),
      const RoutingLocation(stateCode: 'selangor'),
      const RoutingLocation(),
    ]) {
      final result = route('municipal_streetlight', location: location);
      expect(result.primary, isEmpty);
      expect(result.fallback, RoutingFallback.confirmLocation);
    }
  });

  test('district and council jurisdiction are independently required', () {
    final districtMatcher = AuthorityMatcher([
      AuthorityOption(
        id: 'district-fixture',
        name: 'District Fixture',
        categoryIds: const {'infrastructure'},
        serviceCodes: const {'test'},
        coverage: const [
          AuthorityCoverage(
            stateCodes: {'selangor'},
            districtCode: 'sepang',
            jurisdictionCode: 'mps-sepang',
          ),
        ],
        complaintEmail: 'complaints@fixture.test',
        emailVerified: true,
        isActive: true,
      ),
    ]);
    final result = districtMatcher.match(
      location: const RoutingLocation(
        stateCode: 'selangor',
        districtCode: 'sepang',
      ),
      categoryId: 'infrastructure',
      serviceCode: 'test',
    );
    expect(result.fallback, RoutingFallback.confirmLocation);
    expect(result.primary, isEmpty);
  });

  test('Sabah, Sarawak and Labuan remain outside scope', () {
    for (final state in ['sabah', 'sarawak', 'labuan']) {
      final result = route(
        'electricity_supply',
        location: RoutingLocation(stateCode: state),
      );
      expect(result.fallback, RoutingFallback.outsideSupportedArea);
      expect(result.primary, isEmpty);
    }
  });

  test(
    'inactive, unverified, hotline-only and portal-only rows are excluded',
    () {
      final eligibilityMatcher = AuthorityMatcher([
        for (final (id, active, verified, email) in [
          ('inactive', false, true, 'contact@fixture.test'),
          ('unverified', true, false, 'contact@fixture.test'),
          ('hotline-only', true, true, null),
          ('portal-only', true, false, null),
          ('placeholder', true, true, 'contact@example.invalid'),
        ])
          AuthorityOption.fromJson({
            'id': id,
            'authorityName': id,
            'isActive': active,
            'emailVerificationStatus': verified ? 'verified' : 'unverified',
            'complaintEmail': email,
            'categoryIds': ['infrastructure'],
            'serviceCodes': ['electricity_supply'],
            if (id == 'hotline-only') 'hotline': '100',
            if (id == 'portal-only')
              'complaintPortalUrl': 'https://fixture.test/',
            'coverage': [
              {
                'stateCodes': ['selangor'],
                'status': 'verified',
              },
            ],
          }),
      ]);
      final result = eligibilityMatcher.match(
        location: cyberjaya,
        categoryId: 'infrastructure',
        serviceCode: 'electricity_supply',
      );
      expect(result.primary, isEmpty);
      expect(result.escalation, isEmpty);
      expect(result.fallback, RoutingFallback.noVerifiedMatch);
    },
  );

  test('partial geographic coverage yields confirmation, never a match', () {
    final result = route('sewerage', category: 'sanitation');
    expect(result.primary, isEmpty);
    expect(result.fallback, RoutingFallback.confirmCoverage);
  });

  test(
    'escalation is separate, and an unmatched service shows no directory',
    () {
      final result = route('telecom_consumer_complaint');
      expect(result.primary, isEmpty);
      expect(ids(result.escalation), ['cfm']);
      expect(result.fallback, RoutingFallback.escalationOnly);
      expect(route('unknown').fallback, RoutingFallback.noVerifiedMatch);
      expect(route(null).fallback, RoutingFallback.confirmService);
    },
  );

  test('category changes recompute and retain only currently eligible IDs', () {
    const penangIsland = RoutingLocation(
      stateCode: 'penang',
      jurisdictionCode: 'mbpp',
    );
    expect(
      ids(route('municipal_streetlight', location: penangIsland).primary),
      ['mbpp'],
    );
    expect(
      ids(
        route('waste', location: penangIsland, category: 'sanitation').primary,
      ),
      ['mbpp'],
    );
    expect(route('waste', location: penangIsland).primary, isEmpty);
    expect(route('municipal_streetlight').retainSelection('sepang'), 'sepang');
    expect(
      route(
        'municipal_streetlight',
        category: 'sanitation',
      ).retainSelection('sepang'),
      isNull,
    );
    expect(route('electricity_supply').retainSelection('sepang'), isNull);
  });

  test('SADA water service matches Kedah and is excluded outside Kedah', () {
    const kedah = RoutingLocation(stateCode: 'kedah');
    const penang = RoutingLocation(stateCode: 'penang');
    expect(ids(route('water_supply', location: kedah).primary), ['sada']);
    expect(ids(route('water_supply', location: penang).primary), ['pbapp']);
  });

  test(
    'legacy IDs survive parsing, with missing routing coverage excluded',
    () {
      final legacy = AuthorityOption.fromJson({
        'id': 'old-record_42',
        'authorityName': 'Legacy Council',
        'isActive': true,
      });
      expect(legacy.id, 'old-record_42');
      expect(legacy.coverage, isEmpty);
      expect(legacy.hasEligibleEmail, isFalse);
      expect(
        AuthorityMatcher([legacy])
            .match(
              location: cyberjaya,
              categoryId: 'infrastructure',
              serviceCode: 'municipal_streetlight',
            )
            .primary,
        isEmpty,
      );
    },
  );
}
