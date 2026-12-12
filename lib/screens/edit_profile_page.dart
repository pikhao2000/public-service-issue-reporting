import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

class EditProfilePage extends StatefulWidget {
  const EditProfilePage({super.key, required this.user, required this.name});

  final User user;
  final String name;

  @override
  State<EditProfilePage> createState() => _EditProfilePageState();
}

class _EditProfilePageState extends State<EditProfilePage> {
  final _form = GlobalKey<FormState>();
  late final _name = TextEditingController(text: widget.name);
  final _phone = TextEditingController();
  final _city = TextEditingController();
  static const _states = [
    'Johor',
    'Kedah',
    'Kelantan',
    'Melaka',
    'Negeri Sembilan',
    'Pahang',
    'Penang',
    'Perak',
    'Perlis',
    'Sabah',
    'Sarawak',
    'Selangor',
    'Terengganu',
    'Kuala Lumpur',
    'Labuan',
    'Putrajaya',
  ];
  static final _mobile = RegExp(r'^1(?:1[0-9]{8}|[02346789][0-9]{7})$');
  String _state = '';
  bool _loading = true;
  bool _loaded = false;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final snapshot = await _profile.get();
      if (!mounted) return;
      final data = snapshot.data();
      if (data == null) {
        setState(
          () =>
              _error = 'Your profile is unavailable. Sign in again and retry.',
        );
        return;
      }
      _name.text = data['displayName'] as String? ?? widget.name;
      final phone = data['phoneNumber'] as String? ?? '';
      _phone.text = phone.startsWith('+60') ? phone.substring(3) : phone;
      _city.text = data['cityOrDistrict'] as String? ?? '';
      final state = data['state'];
      _state = _states.contains(state) ? state as String : '';
      _loaded = true;
    } on FirebaseException {
      if (mounted) setState(() => _error = 'Could not load your profile.');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  DocumentReference<Map<String, dynamic>> get _profile =>
      FirebaseFirestore.instance.collection('users').doc(widget.user.uid);

  String? _normalizedPhone(String input) {
    var number = input.replaceAll(RegExp(r'[\s()-]'), '');
    if (number.startsWith('+60')) {
      number = number.substring(3);
    } else if (number.startsWith('0060')) {
      number = number.substring(4);
    } else if (number.startsWith('60')) {
      number = number.substring(2);
    }
    if (number.startsWith('0')) number = number.substring(1);
    return _mobile.hasMatch(number) ? '+60$number' : null;
  }

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _city.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_loaded || _saving || !_form.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final phone = _normalizedPhone(_phone.text);
      final city = _city.text.trim();
      await _profile.update({
        'displayName': _name.text.trim(),
        'phoneNumber': phone ?? FieldValue.delete(),
        'state': _state.isEmpty ? FieldValue.delete() : _state,
        'cityOrDistrict': city.isEmpty ? FieldValue.delete() : city,
      });
      if (!mounted) return;
      setState(() => _saving = false);
      Navigator.of(context).pop(true);
    } on FirebaseException catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = error.code == 'not-found'
            ? 'Your profile is unavailable. Sign in again and retry.'
            : 'Could not save your profile. Please try again.';
      });
    }
  }

  Widget _card(Widget child) => Card(
    color: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(12),
      side: BorderSide(color: Theme.of(context).colorScheme.outlineVariant),
    ),
    margin: EdgeInsets.zero,
    child: Padding(padding: const EdgeInsets.all(14), child: child),
  );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final enabled = _loaded && !_saving;
    return PopScope(
      canPop: !_saving,
      child: Scaffold(
        backgroundColor: const Color(0xFFF1F2F7),
        appBar: AppBar(title: const Text('Edit Profile')),
        body: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 600),
            child: Form(
              key: _form,
              child: ListView(
                padding: const EdgeInsets.all(16),
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                children: [
                  _card(
                    Column(
                      children: [
                        CircleAvatar(
                          radius: 34,
                          backgroundColor: theme.colorScheme.primaryContainer,
                          foregroundColor: theme.colorScheme.primary,
                          child: const Icon(Icons.person_outline, size: 32),
                        ),
                        const SizedBox(height: 8),
                        OutlinedButton.icon(
                          onPressed: null,
                          icon: const Icon(Icons.camera_alt_outlined),
                          label: const Text('Change Photo'),
                        ),
                        Text(
                          'Not yet available',
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  _card(
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          'Personal Information',
                          style: theme.textTheme.titleMedium,
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _name,
                          enabled: enabled,
                          textCapitalization: TextCapitalization.words,
                          decoration: const InputDecoration(
                            labelText: 'Full Name *',
                          ),
                          validator: (value) {
                            final name = (value ?? '').trim();
                            if (name.isEmpty) return 'Enter your name.';
                            if (name.runes.length > 100) {
                              return 'Use 100 characters or fewer.';
                            }
                            return null;
                          },
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          initialValue:
                              widget.user.email ?? 'Email unavailable',
                          readOnly: true,
                          decoration: InputDecoration(
                            labelText: 'Email Address',
                            suffixIcon: const Icon(Icons.lock_outline),
                            filled: true,
                            fillColor: theme.colorScheme.primary.withValues(
                              alpha: .06,
                            ),
                            helperText:
                                'Email is linked to your registered account and cannot be changed here.',
                            helperMaxLines: 3,
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _phone,
                          enabled: enabled,
                          keyboardType: TextInputType.phone,
                          decoration: const InputDecoration(
                            labelText: 'Phone Number',
                            prefixText: '+60  ',
                            hintText: '12-345 6789',
                            helperText:
                                'Optional Malaysian mobile contact number.',
                          ),
                          validator: (value) {
                            final text = value?.trim() ?? '';
                            if (text.isNotEmpty &&
                                _normalizedPhone(text) == null) {
                              return 'Enter a valid Malaysian mobile number.';
                            }
                            return null;
                          },
                        ),
                        const SizedBox(height: 12),
                        if (_loaded)
                          DropdownButtonFormField<String>(
                            initialValue: _state,
                            isExpanded: true,
                            decoration: const InputDecoration(
                              labelText: 'State',
                            ),
                            items: [
                              const DropdownMenuItem(
                                value: '',
                                child: Text('Not specified'),
                              ),
                              for (final state in _states)
                                DropdownMenuItem(
                                  value: state,
                                  child: Text(state),
                                ),
                            ],
                            onChanged: enabled
                                ? (value) =>
                                      setState(() => _state = value ?? '')
                                : null,
                          ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _city,
                          enabled: enabled,
                          textCapitalization: TextCapitalization.words,
                          decoration: const InputDecoration(
                            labelText: 'City or District',
                          ),
                          validator: (value) =>
                              (value ?? '').trim().runes.length > 100
                              ? 'Use 100 characters or fewer.'
                              : null,
                        ),
                        const SizedBox(height: 10),
                        Text(
                          'Account role: Citizen',
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  if (_error case final error?)
                    Text(
                      error,
                      style: TextStyle(color: theme.colorScheme.error),
                    ),
                  if (_error != null && !_loaded && !_loading)
                    TextButton(onPressed: _load, child: const Text('Retry')),
                  if (_loading || _saving) const LinearProgressIndicator(),
                  FilledButton(
                    onPressed: enabled ? _save : null,
                    child: Text(_saving ? 'Saving…' : 'Save Changes'),
                  ),
                  OutlinedButton(
                    onPressed: _saving
                        ? null
                        : () => Navigator.of(context).pop(),
                    child: const Text('Cancel'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
