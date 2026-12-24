enum AuthorityRole { primary, escalation }

enum AuthorityCoverageStatus { verified, partial }

class AuthorityCoverage {
  const AuthorityCoverage({
    required this.stateCodes,
    this.districtCode,
    this.jurisdictionCode,
    this.status = AuthorityCoverageStatus.verified,
  });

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

  static final _areaCode = RegExp(r'^[a-zA-Z0-9_-]{1,128}$');

  factory AuthorityCoverage.fromJson(Map<Object?, Object?> json) {
    final states = json['stateCodes'];
    if (states is! List ||
        states.isEmpty ||
        states.any((state) => !supportedStates.contains(state))) {
      throw const FormatException('Invalid authority coverage states.');
    }
    String? areaCode(String field) {
      final value = json[field];
      if (value == null) return null;
      if (value is! String || !_areaCode.hasMatch(value)) {
        throw FormatException('Invalid authority coverage $field.');
      }
      return value;
    }

    return AuthorityCoverage(
      stateCodes: Set<String>.from(states),
      districtCode: areaCode('districtCode'),
      jurisdictionCode: areaCode('jurisdictionCode'),
      status: switch (json['status']) {
        'verified' => AuthorityCoverageStatus.verified,
        'partial' => AuthorityCoverageStatus.partial,
        _ => throw const FormatException('Invalid authority coverage status.'),
      },
    );
  }

  final Set<String> stateCodes;
  final String? districtCode;
  final String? jurisdictionCode;
  final AuthorityCoverageStatus status;
}

class AuthorityOption {
  const AuthorityOption({
    required this.id,
    required this.name,
    required this.categoryIds,
    required this.serviceCodes,
    required this.coverage,
    this.serviceCategoryIds = const {},
    this.complaintEmail,
    this.emailVerified = false,
    this.publicEmailEligible = false,
    this.isActive = false,
    this.role = AuthorityRole.primary,
    this.providerCode,
  });

  factory AuthorityOption.fromJson(Map<String, dynamic> json) =>
      AuthorityOption(
        id: json['id'] as String,
        name: json['authorityName'] as String,
        categoryIds: Set<String>.from(json['categoryIds'] as List? ?? []),
        serviceCodes: Set<String>.from(json['serviceCodes'] as List? ?? []),
        serviceCategoryIds: Map<String, String>.from(
          json['serviceCategoryIds'] as Map? ?? {},
        ),
        coverage: [
          for (final entry in json['coverage'] as List? ?? [])
            AuthorityCoverage.fromJson(entry as Map<Object?, Object?>),
        ],
        complaintEmail: json['complaintEmail'] as String?,
        emailVerified: json['emailVerificationStatus'] == 'verified',
        isActive: json['isActive'] == true,
        role: AuthorityRole.values.byName(json['role'] as String? ?? 'primary'),
        providerCode: json['providerCode'] as String?,
      );

  final String id;
  final String name;
  final Set<String> categoryIds;
  final Set<String> serviceCodes;
  final Map<String, String> serviceCategoryIds;
  final List<AuthorityCoverage> coverage;
  final String? complaintEmail;
  final bool emailVerified;
  final bool publicEmailEligible;
  final bool isActive;
  final AuthorityRole role;
  final String? providerCode;

  bool supports(String categoryId, String serviceCode) =>
      categoryIds.contains(categoryId) &&
      serviceCodes.contains(serviceCode) &&
      (serviceCategoryIds[serviceCode] == categoryId ||
          (serviceCategoryIds.isEmpty && categoryIds.length == 1));

  bool get hasEligibleEmail {
    if (publicEmailEligible) return true;
    final email = complaintEmail;
    if (!emailVerified || email == null) return false;
    return RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email) &&
        !email.toLowerCase().endsWith('.invalid');
  }

  factory AuthorityOption.fromPublicDirectory(
    String id,
    Map<String, dynamic> data,
  ) {
    final routing = Map<String, dynamic>.from(data['routing'] as Map? ?? {});
    final option = AuthorityOption.fromJson({
      ...routing,
      'id': id,
      'authorityName': data['authorityName'],
      'isActive': data['isActive'],
      'complaintEmail': null,
      'emailVerificationStatus': null,
    });
    return AuthorityOption(
      id: option.id,
      name: option.name,
      categoryIds: option.categoryIds,
      serviceCodes: option.serviceCodes,
      serviceCategoryIds: option.serviceCategoryIds,
      coverage: option.coverage,
      isActive: option.isActive,
      role: option.role,
      providerCode: option.providerCode,
      publicEmailEligible: routing['emailEligible'] == true,
    );
  }
}
