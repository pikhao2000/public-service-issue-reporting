import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';
import '../services/firebase_backend.dart';
import '../services/authority_matcher.dart';

class AuthorityDirectoryPage extends StatelessWidget {
  const AuthorityDirectoryPage({super.key, this.embedded = false});

  final bool embedded;

  Future<void> _edit(
    BuildContext context,
    DocumentReference ref,
    Map<String, dynamic> data,
  ) async {
    await Navigator.push<void>(
      context,
      MaterialPageRoute(
        builder: (_) => AuthorityEditor(
          id: ref.id,
          initial: data,
          routingEnabled: FirebaseBackend.localAuthorityRouting,
          loadCategories: () =>
              FirebaseBackend().activeOptions('categories', 'categoryName'),
          saveAuthority: (payload) async {
            await FirebaseFunctions.instance
                .httpsCallable('saveAuthority')
                .call(payload);
          },
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final directory = FirebaseFirestore.instance.collection('authorities');
    return Scaffold(
      backgroundColor: embedded ? Colors.transparent : null,
      appBar: embedded
          ? null
          : AppBar(title: const Text('Manage Local Authorities')),
      floatingActionButton: FloatingActionButton(
        tooltip: 'Add authority',
        onPressed: () => _edit(context, directory.doc(), {}),
        child: const Icon(Icons.add),
      ),
      body: StreamBuilder(
        stream: directory.orderBy('authorityName').snapshots(),
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const Center(child: Text('Could not load authorities.'));
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          return ListView(
            padding: const EdgeInsets.only(bottom: 80),
            children: [
              if (snapshot.data!.docs.isEmpty)
                const ListTile(title: Text('Add the first local authority.')),
              for (final doc in snapshot.data!.docs)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Card(
                    child: ListTile(
                      leading: const Icon(Icons.account_balance_outlined),
                      trailing: const Icon(Icons.edit_outlined),
                      title: Text(doc.get('authorityName')),
                      subtitle: Text(
                        '${doc.data()["shortName"] ?? doc.id} · ${doc.get("isActive") ? "Active" : "Inactive"}',
                      ),
                      onTap: () => _edit(context, doc.reference, doc.data()),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

class AuthorityEditor extends StatefulWidget {
  const AuthorityEditor({
    super.key,
    required this.id,
    required this.initial,
    required this.routingEnabled,
    required this.loadCategories,
    required this.saveAuthority,
  });
  final bool routingEnabled;
  final Future<Map<String, String>> Function() loadCategories;
  final Future<void> Function(Map<String, dynamic>) saveAuthority;
  final String id;
  final Map<String, dynamic> initial;
  @override
  State<AuthorityEditor> createState() => _AuthorityFormState();
}

class _AuthorityFormState extends State<AuthorityEditor> {
  final form = GlobalKey<FormState>();
  late final values = Map<String, dynamic>.of(widget.initial);
  late bool active = values['isActive'] ?? true;
  late final routing = Map<String, dynamic>.from(
    values['routing'] as Map? ?? {},
  );
  late bool editRouting = routing.isNotEmpty || widget.initial.isEmpty;
  late bool verified = routing['emailVerificationStatus'] == 'verified';
  late String role = routing['role'] as String? ?? 'primary';
  bool saving = false;
  static const fields = {
    'authorityName': 'Authority name',
    'shortName': 'Abbreviation',
    'state': 'State',
    'jurisdiction': 'Jurisdiction',
    'complaintEmail': 'Complaint email',
    'contactPhone': 'Contact phone',
  };
  static const routingFields = {
    'hotline': 'Complaint hotline',
    'website': 'Official website',
    'complaintPortalUrl': 'Complaint portal',
    'verificationSource': 'Verification source URL',
    'lastVerified': 'Verified date (YYYY-MM-DD)',
  };

  bool get routingEnabled => widget.routingEnabled;
  late final categories = widget.loadCategories();
  late String? organizationType = routing['organizationType'] as String?;
  late final services = Map<String, String>.from(
    routing['serviceCategoryIds'] as Map? ?? {},
  );
  late final coverage = [
    for (final area in routing['coverage'] as List? ?? [])
      Map<String, dynamic>.from(area as Map),
  ];

  static const organizationTypes = {
    'municipal_council',
    'city_council',
    'district_council',
    'government_department',
    'electricity_provider',
    'water_provider',
    'sewerage_provider',
    'isp',
    'waste_provider',
    'regulator',
    'consumer_forum',
  };
  static const serviceTypes = {
    'municipal_streetlight',
    'tnb_streetlight',
    'electricity_supply',
    'municipal_road',
    'jkr_road',
    'public_facility',
    'internet',
    'telecom_consumer_complaint',
    'water_supply',
    'waste',
    'local_drainage',
    'jps_drainage',
    'river_flooding',
    'sewerage',
  };

  String _label(String code) => code
      .replaceAll(RegExp('[-_]'), ' ')
      .split(' ')
      .map(
        (word) => word.isEmpty
            ? word
            : '${word[0].toUpperCase()}${word.substring(1)}',
      )
      .join(' ');

  Map<String, dynamic> _routingPayload() => {
    for (final field in routingFields.keys) field: routing[field],
    'organizationType': organizationType,
    'serviceCategoryIds': services,
    'coverage': coverage,
    'providerCode': routing['providerCode'],
    'role': role,
    'emailVerificationStatus': verified ? 'verified' : 'pending',
  };
  Future<void> save() async {
    if (saving || !form.currentState!.validate()) return;
    form.currentState!.save();
    setState(() => saving = true);
    try {
      await widget.saveAuthority({
        for (final field in fields.keys) field: values[field],
        'authorityId': widget.id,
        'isActive': active,
        if (routingEnabled && editRouting) 'routing': _routingPayload(),
      });
      if (mounted) Navigator.pop(context);
    } catch (error) {
      if (!mounted) return;
      setState(() => saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not save authority: $error')),
      );
    }
  }

  Widget _routingField(String key, String label, {bool required = false}) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextFormField(
          enabled: !saving,
          initialValue: routing[key] as String?,
          decoration: InputDecoration(labelText: label),
          validator: (value) =>
              required && (value ?? '').trim().isEmpty ? 'Required.' : null,
          onSaved: (value) => routing[key] = value!.trim(),
        ),
      );

  Widget _pick(
    String label,
    Map<String, String> choices,
    String? value,
    ValueChanged<String?> change, {
    bool required = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: DropdownButtonFormField<String>(
        key: ValueKey(label),
        isExpanded: true,
        initialValue: value,
        decoration: InputDecoration(labelText: label),
        items: [
          for (final choice in choices.entries)
            DropdownMenuItem(value: choice.key, child: Text(choice.value)),
        ],
        onChanged: saving ? null : change,
        validator: (value) => required && value == null ? 'Required.' : null,
      ),
    );
  }

  Widget _servicePicker() => FutureBuilder<Map<String, String>>(
    future: categories,
    builder: (context, snapshot) {
      final choices = {
        ...?snapshot.data,
        for (final category in services.values)
          if (category.isNotEmpty &&
              !(snapshot.data?.containsKey(category) ?? false))
            category: category,
      };
      return FormField<bool>(
        validator: (_) =>
            services.isEmpty || services.values.any((id) => id.isEmpty)
            ? 'Select at least one service and assign its category.'
            : null,
        builder: (field) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Supported services and categories',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (snapshot.connectionState != ConnectionState.done)
              const LinearProgressIndicator()
            else if (snapshot.hasError)
              const Text(
                'Could not load active categories. Existing selections are retained.',
              ),
            for (final service in {...serviceTypes, ...services.keys}) ...[
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(_label(service)),
                value: services.containsKey(service),
                onChanged:
                    saving ||
                        (choices.isEmpty && !services.containsKey(service))
                    ? null
                    : (checked) => setState(() {
                        if (checked == true) {
                          services[service] = choices.length == 1
                              ? choices.keys.single
                              : '';
                        } else {
                          services.remove(service);
                        }
                        field.didChange(services.isNotEmpty);
                      }),
              ),
              if (services.containsKey(service))
                _pick(
                  '${_label(service)} category',
                  choices,
                  services[service]!.isEmpty ? null : services[service],
                  (id) => setState(() => services[service] = id ?? ''),
                  required: true,
                ),
            ],
            if (field.errorText case final error?)
              Text(
                error,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
          ],
        ),
      );
    },
  );

  Widget _coverageEditor() => FormField<bool>(
    validator: (_) =>
        coverage.isEmpty ? 'Add at least one coverage area.' : null,
    builder: (field) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Geographical coverage',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        for (final (index, area) in coverage.indexed)
          Card(
            key: ObjectKey(area),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text('Coverage area ${index + 1}'),
                    trailing: IconButton(
                      tooltip: 'Remove coverage area ${index + 1}',
                      onPressed: saving
                          ? null
                          : () => setState(() {
                              coverage.removeAt(index);
                              field.didChange(coverage.isNotEmpty);
                            }),
                      icon: const Icon(Icons.delete_outline),
                    ),
                  ),
                  FormField<bool>(
                    validator: (_) => (area['stateCodes'] as List).isEmpty
                        ? 'Choose at least one state or territory.'
                        : null,
                    builder: (states) => Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 6,
                          children: [
                            for (final state
                                in AuthorityMatcher.supportedStates)
                              FilterChip(
                                label: Text(_label(state)),
                                selected: (area['stateCodes'] as List).contains(
                                  state,
                                ),
                                onSelected: saving
                                    ? null
                                    : (selected) => setState(() {
                                        final codes = Set<String>.from(
                                          area['stateCodes'] as List,
                                        );
                                        selected
                                            ? codes.add(state)
                                            : codes.remove(state);
                                        area['stateCodes'] = codes.toList();
                                        states.didChange(codes.isNotEmpty);
                                      }),
                              ),
                          ],
                        ),
                        if (states.errorText case final error?)
                          Text(
                            error,
                            style: TextStyle(
                              color: Theme.of(context).colorScheme.error,
                            ),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                  for (final entry in const {
                    'districtCode': 'Administrative district code',
                    'jurisdictionCode': 'Local authority jurisdiction code',
                  }.entries)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: TextFormField(
                        enabled: !saving,
                        initialValue: area[entry.key] as String?,
                        decoration: InputDecoration(labelText: entry.value),
                        validator: (input) {
                          final code = input?.trim() ?? '';
                          return code.isEmpty ||
                                  RegExp(
                                    r'^[A-Za-z0-9_-]{1,128}$',
                                  ).hasMatch(code)
                              ? null
                              : 'Use a valid directory code.';
                        },
                        onSaved: (input) {
                          final code = input!.trim();
                          area[entry.key] = code.isEmpty ? null : code;
                        },
                      ),
                    ),
                  _pick(
                    'Coverage confidence',
                    const {
                      'partial': 'Partial — manual confirmation',
                      'verified': 'Verified',
                    },
                    area['status'] as String?,
                    (status) => setState(() => area['status'] = status),
                    required: true,
                  ),
                ],
              ),
            ),
          ),
        if (field.errorText case final error?)
          Text(
            error,
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
        OutlinedButton.icon(
          onPressed: saving
              ? null
              : () => setState(() {
                  coverage.add({'stateCodes': <String>[], 'status': 'partial'});
                  field.didChange(true);
                }),
          icon: const Icon(Icons.add),
          label: const Text('Add coverage area'),
        ),
      ],
    ),
  );
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Add / Edit Local Authority')),
    body: Form(
      key: form,
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final field in fields.entries)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: TextFormField(
                  enabled: !saving,
                  initialValue: values[field.key] as String?,
                  decoration: InputDecoration(labelText: field.value),
                  validator: (v) {
                    final value = v?.trim() ?? '';
                    if (field.key == 'contactPhone' && routingEnabled) {
                      return value.length > 40
                          ? 'Use up to 40 characters.'
                          : null;
                    }
                    if (value.isEmpty) {
                      return 'Enter ${field.value.toLowerCase()}.';
                    }
                    if (field.key == 'complaintEmail' &&
                        !RegExp(
                          r'^[^\s@]+@[^\s@]+\.[^\s@]+$',
                        ).hasMatch(value)) {
                      return 'Enter a valid complaint email.';
                    }
                    return null;
                  },
                  onChanged: field.key == 'complaintEmail' && routingEnabled
                      ? (_) => setState(() => verified = false)
                      : null,
                  onSaved: (v) => values[field.key] = v!.trim(),
                ),
              ),
            if (routingEnabled) ...[
              SwitchListTile(
                title: const Text('Edit routing details'),
                value: editRouting,
                onChanged: saving
                    ? null
                    : (value) => setState(() => editRouting = value),
              ),
              if (editRouting) ...[
                _pick(
                  'Organization type',
                  {
                    for (final code in {
                      ...organizationTypes,
                      if (organizationType != null) organizationType!,
                    })
                      code: _label(code),
                  },
                  organizationType,
                  (value) => setState(() => organizationType = value),
                  required: true,
                ),
                _servicePicker(),
                _coverageEditor(),
                if (services.containsKey('internet') ||
                    (routing['providerCode'] as String? ?? '').isNotEmpty)
                  _routingField(
                    'providerCode',
                    'Service provider code',
                    required: services.containsKey('internet'),
                  ),
                for (final field in routingFields.entries)
                  _routingField(
                    field.key,
                    field.value,
                    required:
                        verified &&
                        const {
                          'verificationSource',
                          'lastVerified',
                        }.contains(field.key),
                  ),
                DropdownButtonFormField<String>(
                  initialValue: role,
                  decoration: const InputDecoration(
                    labelText: 'Recipient role',
                  ),
                  items: const [
                    DropdownMenuItem(value: 'primary', child: Text('Primary')),
                    DropdownMenuItem(
                      value: 'escalation',
                      child: Text('Escalation'),
                    ),
                  ],
                  onChanged: saving
                      ? null
                      : (value) => setState(() => role = value!),
                ),
                SwitchListTile(
                  title: const Text('Official complaint email verified'),
                  value: verified,
                  onChanged: saving
                      ? null
                      : (value) => setState(() => verified = value),
                ),
              ],
            ],
            SwitchListTile(
              title: const Text('Active'),
              value: active,
              onChanged: saving
                  ? null
                  : (value) => setState(() => active = value),
            ),
            FilledButton(
              onPressed: saving ? null : save,
              child: const Text('Save local authority'),
            ),
          ],
        ),
      ),
    ),
  );
}
