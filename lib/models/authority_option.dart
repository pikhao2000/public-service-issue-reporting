enum AuthorityRole { primary, escalation }

enum AuthorityCoverageStatus { verified, partial }

class AuthorityCoverage {
  const AuthorityCoverage({
    required this.stateCodes,
    this.districtCode,
    this.jurisdictionCode,
    this.status = AuthorityCoverageStatus.verified,
  });

  factory AuthorityCoverage.fromJson(Map<String, dynamic> json) =>
      AuthorityCoverage(
        stateCodes: Set<String>.from(json['stateCodes'] as List),
        districtCode: json['districtCode'] as String?,
        jurisdictionCode: json['jurisdictionCode'] as String?,
        status: AuthorityCoverageStatus.values.byName(json['status'] as String),
      );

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
            AuthorityCoverage.fromJson(entry as Map<String, dynamic>),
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
