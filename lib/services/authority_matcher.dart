import '../models/authority_option.dart';

enum RoutingFallback {
  none,
  outsideSupportedArea,
  confirmLocation,
  confirmService,
  confirmProvider,
  confirmRoadOwnership,
  confirmCoverage,
  escalationOnly,
  noVerifiedMatch,
}

class RoutingLocation {
  const RoutingLocation({
    this.stateCode,
    this.districtCode,
    this.localityCode,
    this.jurisdictionCode,
    this.isAmbiguous = false,
  });

  final String? stateCode;
  final String? districtCode;
  final String? localityCode;
  final String? jurisdictionCode;
  final bool isAmbiguous;
}

class LocalityJurisdiction {
  const LocalityJurisdiction({
    required this.stateCode,
    required this.districtCode,
    required this.localityCode,
    required this.jurisdictionCode,
  });

  final String stateCode;
  final String districtCode;
  final String localityCode;
  final String jurisdictionCode;
}

class AuthorityMatch {
  const AuthorityMatch({
    this.primary = const [],
    this.escalation = const [],
    this.fallback = RoutingFallback.none,
    this.districtCode,
    this.jurisdictionCode,
  });

  final List<AuthorityOption> primary;
  final List<AuthorityOption> escalation;
  final RoutingFallback fallback;
  final String? districtCode;
  final String? jurisdictionCode;

  String? retainSelection(String? id) =>
      [...primary, ...escalation].any((authority) => authority.id == id)
      ? id
      : null;
}

class AuthorityMatcher {
  const AuthorityMatcher(this.authorities, {this.localityMappings = const []});

  static const supportedStates = {
    'perlis',
    'kedah',
    'penang',
    'perak',
    'selangor',
    'negeri-sembilan',
    'melaka',
    'johor',
    'pahang',
    'terengganu',
    'kelantan',
    'kuala-lumpur',
    'putrajaya',
  };

  final List<AuthorityOption> authorities;
  final List<LocalityJurisdiction> localityMappings;

  AuthorityMatch match({
    required RoutingLocation location,
    required String categoryId,
    String? serviceCode,
    String? selectedProviderCode,
    bool roadOwnershipUnknown = false,
  }) {
    final state = location.stateCode;
    if (state != null && !supportedStates.contains(state)) {
      return const AuthorityMatch(
        fallback: RoutingFallback.outsideSupportedArea,
      );
    }
    if (state == null || location.isAmbiguous) {
      return const AuthorityMatch(fallback: RoutingFallback.confirmLocation);
    }

    final knownLocality = localityMappings.where(
      (mapping) =>
          mapping.stateCode == state &&
          mapping.localityCode == location.localityCode,
    );
    final compatibleMappings = knownLocality
        .where(
          (mapping) =>
              (location.districtCode == null ||
                  mapping.districtCode == location.districtCode) &&
              (location.jurisdictionCode == null ||
                  mapping.jurisdictionCode == location.jurisdictionCode),
        )
        .toList();
    if (knownLocality.isNotEmpty && compatibleMappings.isEmpty) {
      return const AuthorityMatch(fallback: RoutingFallback.confirmLocation);
    }
    final jurisdictionCodes = compatibleMappings
        .map((mapping) => mapping.jurisdictionCode)
        .toSet();
    final districtCodes = compatibleMappings
        .map((mapping) => mapping.districtCode)
        .toSet();
    if (jurisdictionCodes.length > 1) {
      return const AuthorityMatch(fallback: RoutingFallback.confirmLocation);
    }

    if (serviceCode == null || serviceCode.isEmpty) {
      return const AuthorityMatch(fallback: RoutingFallback.confirmService);
    }
    if (roadOwnershipUnknown || serviceCode == 'road_unknown') {
      return const AuthorityMatch(
        fallback: RoutingFallback.confirmRoadOwnership,
      );
    }
    if (serviceCode == 'internet' &&
        (selectedProviderCode == null || selectedProviderCode.isEmpty)) {
      return const AuthorityMatch(fallback: RoutingFallback.confirmProvider);
    }

    final district =
        location.districtCode ??
        (districtCodes.length == 1 ? districtCodes.single : null);
    final jurisdiction =
        location.jurisdictionCode ??
        (jurisdictionCodes.length == 1 ? jurisdictionCodes.single : null);
    final primary = <AuthorityOption>[];
    final escalation = <AuthorityOption>[];
    var needsLocation = false;
    var needsCoverage = false;

    for (final authority in authorities) {
      if (!authority.isActive ||
          !authority.hasEligibleEmail ||
          !authority.supports(categoryId, serviceCode) ||
          ((serviceCode == 'internet' || authority.providerCode != null) &&
              authority.providerCode != selectedProviderCode)) {
        continue;
      }

      for (final coverage in authority.coverage) {
        if (!coverage.stateCodes.contains(state) ||
            (coverage.districtCode != null &&
                district != null &&
                coverage.districtCode != district) ||
            (coverage.jurisdictionCode != null &&
                jurisdiction != null &&
                coverage.jurisdictionCode != jurisdiction)) {
          continue;
        }
        if (coverage.status != AuthorityCoverageStatus.verified) {
          needsCoverage = true;
          continue;
        }
        if ((coverage.districtCode != null && district == null) ||
            (coverage.jurisdictionCode != null && jurisdiction == null)) {
          needsLocation = true;
          continue;
        }
        (authority.role == AuthorityRole.primary ? primary : escalation).add(
          authority,
        );
        break;
      }
    }

    primary.sort((a, b) => a.id.compareTo(b.id));
    escalation.sort((a, b) => a.id.compareTo(b.id));
    return AuthorityMatch(
      primary: List.unmodifiable(primary),
      escalation: List.unmodifiable(escalation),
      districtCode: district,
      jurisdictionCode: jurisdiction,
      fallback: primary.isNotEmpty
          ? RoutingFallback.none
          : escalation.isNotEmpty
          ? RoutingFallback.escalationOnly
          : needsLocation
          ? RoutingFallback.confirmLocation
          : needsCoverage
          ? RoutingFallback.confirmCoverage
          : RoutingFallback.noVerifiedMatch,
    );
  }
}
