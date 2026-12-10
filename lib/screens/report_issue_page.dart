import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:geocoding/geocoding.dart';
import 'package:image_picker/image_picker.dart';

import '../models/issue.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'location_picker.dart';

class ReportIssuePage extends StatefulWidget {
  const ReportIssuePage({
    super.key,
    this.loadOptions,
    this.onSubmit,
    this.checkDuplicates,
  });
  final Future<List<Map<String, String>>> Function()? loadOptions;
  final Future<void> Function(Issue)? onSubmit;
  final Future<List<String>> Function(Issue)? checkDuplicates;

  @override
  State<ReportIssuePage> createState() => _ReportIssuePageState();
}

class _ReportIssuePageState extends State<ReportIssuePage> {
  final _formKey = GlobalKey<FormState>();
  String _title = '';
  String _category = '';
  String _council = '';
  String _description = '';
  String _location = '';
  LatLng? _pin;
  final _notes = TextEditingController();
  final _address = TextEditingController();
  int _addressLookup = 0;
  int _addressEdits = 0;
  bool _lookingUpAddress = false;
  String? _addressFeedback;

  Future<void> _addressForPin(LatLng pin) async {
    final lookup = ++_addressLookup;
    final edits = _addressEdits;
    setState(() {
      if (_pin != pin) _address.clear();
      _pin = pin;
      _lookingUpAddress = true;
      _addressFeedback = null;
    });

    var address = '';
    try {
      final results = await placemarkFromCoordinates(
        pin.latitude,
        pin.longitude,
      ).timeout(const Duration(seconds: 8));
      for (final place in results) {
        final parts = <String, String>{};
        for (final component in [
          place.street,
          place.locality,
          place.administrativeArea,
          place.postalCode,
        ]) {
          final part = component?.trim();
          if (part != null && part.isNotEmpty) {
            parts.putIfAbsent(part.toLowerCase(), () => part);
          }
        }
        address = parts.values.join(', ');
        if (address.isNotEmpty && address.length <= 500) break;
        address = '';
      }
    } on Exception {
      // The confirmed pin stays usable when native geocoding fails.
    }

    if (!mounted || lookup != _addressLookup) return;
    setState(() {
      _lookingUpAddress = false;
      if (edits != _addressEdits) return;
      if (address.isEmpty) {
        _addressFeedback = 'Address unavailable. Enter it manually.';
      } else {
        _address.text = address;
        _addressFeedback = 'Address retrieved automatically';
      }
    });
  }
  bool _drafting = false;
  bool _aiAssisted = false;
  final _media = <XFile>[];

  Map<String, String>? _categories;
  Map<String, String>? _councils;
  String? _directoryMessage;
  bool _loadingOptions = false;

  @override
  void initState() {
    super.initState();
    if (widget.loadOptions != null) _loadOptions();
  }

  Future<void> _loadOptions() async {
    setState(() => _loadingOptions = true);
    try {
      final options = await widget.loadOptions!();
      if (!mounted) return;
      _categories = options.first;
      _councils = options.last;
      final missing = [
        if (_categories!.isEmpty) 'categories',
        if (_councils!.isEmpty) 'municipal councils',
      ];
      _directoryMessage = missing.isEmpty
          ? null
          : 'No active ${missing.join(' or ')} available. You can draft your report while the directory is being set up.';
    } catch (_) {
      _directoryMessage =
          'Could not load the reporting directory. Check your connection and retry.';
    } finally {
      if (mounted) setState(() => _loadingOptions = false);
    }
  }

  Future<void> _pick(ImageSource source, {bool video = false}) async {
    try {
      final picker = ImagePicker();
      final file = video
          ? await picker.pickVideo(source: source)
          : await picker.pickImage(source: source);
      if (file == null) return;
      if (await file.length() > 20 * 1024 * 1024 ||
          !RegExp(
            r'\.(jpe?g|png|webp|mp4)$',
            caseSensitive: false,
          ).hasMatch(file.name)) {
        throw const FormatException(
          'Choose a JPEG, PNG, WebP or MP4 under 20 MB.',
        );
      }
      if (mounted) setState(() => _media.add(file));
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not attach media: $error')),
        );
      }
    }
  }

  @override
  void dispose() {
    _notes.dispose();
    _address.dispose();
    super.dispose();
  }

  Future<void> _generateDraft() async {
    if (_notes.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Enter incident notes in Description first.'),
        ),
      );
      return;
    }
    setState(() => _drafting = true);
    try {
      final result = await FirebaseFunctions.instance
          .httpsCallable('draftIssueDescription')
          .call({'notes': _notes.text.trim(), 'address': _address.text.trim()});
      if (!mounted) return;
      final draft = result.data['description'] as String;
      final accepted = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Review AI suggestion'),
          content: SingleChildScrollView(child: Text(draft)),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Keep my notes'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Use draft'),
            ),
          ],
        ),
      );
      if (mounted && accepted == true) {
        _notes.text = draft;
        _aiAssisted = true;
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Could not generate a draft. Your notes are saved in the form.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _drafting = false);
    }
  }

  bool _saving = false;
  Future<void> _submit() async {
    if (_saving) return;
    final form = _formKey.currentState!;
    if (!form.validate()) return;

    form.save();
    final issue = Issue(
      title: _title,
      area: _location,
      category: _category,
      description: _description,
      aiAssisted: _aiAssisted,
      attachments: List.unmodifiable(_media),
      council: _council,
      pin: _pin == null
          ? null
          : (latitude: _pin!.latitude, longitude: _pin!.longitude),
    );
    if (widget.onSubmit != null) {
      setState(() => _saving = true);
      try {
        final matches = await widget.checkDuplicates?.call(issue) ?? [];
        if (!mounted) return;
        if (matches.isNotEmpty) {
          final proceed = await showDialog<bool>(
            context: context,
            builder: (context) => AlertDialog(
              title: const Text('Possible duplicate reports'),
              content: Text(matches.join('\n')),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(context, false),
                  child: const Text('Review my report'),
                ),
                TextButton(
                  onPressed: () => Navigator.pop(context, true),
                  child: const Text('Submit anyway'),
                ),
              ],
            ),
          );
          if (!mounted) return;
          if (proceed != true) {
            setState(() => _saving = false);
            return;
          }
        }
        await widget.onSubmit!(issue);
      } catch (error) {
        if (!mounted) return;
        setState(() => _saving = false);
        final message = switch (error) {
          FirebaseFunctionsException(code: 'not-found') =>
            'The reporting service is unavailable.',
          FirebaseFunctionsException(:final message) =>
            message ?? 'Could not submit the report.',
          _ => 'Could not submit the report.',
        };
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('$message Your draft is still in the form.')),
        );
        return;
      }
    }
    if (mounted) Navigator.of(context).pop(issue);
  }

  Widget _textField(
    String label,
    String hint,
    String error,
    ValueChanged<String> save, {
    int lines = 1,
    TextEditingController? controller,
    ValueChanged<String>? onChanged,
  }) {
    return TextFormField(
      controller: controller,
      onChanged: onChanged,
      enabled: !_saving && !_drafting,
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        alignLabelWithHint: lines > 1,
      ),
      textCapitalization: TextCapitalization.sentences,
      maxLines: lines,
      textInputAction: lines == 1
          ? TextInputAction.next
          : TextInputAction.newline,
      validator: (value) => (value ?? '').trim().isEmpty ? error : null,
      onSaved: (value) => save(value!.trim()),
    );
  }

  Widget _select(
    String label,
    Map<String, String> options,
    String error,
    ValueChanged<String> save,
  ) {
    return DropdownButtonFormField<String>(
      decoration: InputDecoration(labelText: label),
      isExpanded: true,
      items: [
        for (final option in options.entries)
          DropdownMenuItem(value: option.key, child: Text(option.value)),
      ],
      onChanged: (_) {},
      validator: (value) => value == null ? error : null,
      onSaved: (value) => save(value!),
    );
  }

  Widget _mediaTile(IconData icon, String label, VoidCallback pick) {
    final colors = Theme.of(context).colorScheme;
    return Expanded(
      child: Material(
        color: colors.primary.withValues(alpha: .06),
        borderRadius: BorderRadius.circular(8),
        child: InkWell(
          borderRadius: BorderRadius.circular(8),
          onTap: _saving ? null : pick,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
            child: Column(
              children: [
                Icon(icon, color: colors.primary),
                const SizedBox(height: 6),
                Text(
                  label,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Report an Issue'), centerTitle: true),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: Form(
            key: _formKey,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              children: [
                if (_loadingOptions) const LinearProgressIndicator(),
                if (!_loadingOptions && _directoryMessage != null)
                  ListTile(
                    title: Text(_directoryMessage!),
                    trailing: TextButton(
                      onPressed: _loadOptions,
                      child: const Text('Retry'),
                    ),
                  ),
                _textField(
                  'Issue Title',
                  'E.g. Broken streetlight',
                  'Enter an issue title.',
                  (value) => _title = value,
                ),
                const SizedBox(height: 16),
                _select(
                  'Category',
                  _categories ??
                      (widget.loadOptions != null
                          ? <String, String>{}
                          : {
                              for (final name in const [
                                'Infrastructure',
                                'Road Maintenance',
                                'Public Safety',
                                'Sanitation',
                                'Utilities',
                                'Other',
                              ])
                                name: name,
                            }),
                  'Select a category.',
                  (value) => _category = value,
                ),
                const SizedBox(height: 16),
                _select(
                  'Municipal Council',
                  _councils ??
                      (widget.loadOptions != null
                          ? <String, String>{}
                          : const {
                              'Majlis Perbandaran Sepang':
                                  'Majlis Perbandaran Sepang',
                              'Other council': 'Other council',
                            }),
                  'Select a council.',
                  (value) => _council = value,
                ),
                const SizedBox(height: 16),
                _textField(
                  'Description',
                  'Describe the issue and how it affects the area.',
                  'Enter a description.',
                  (value) => _description = value,
                  lines: 4,
                  controller: _notes,
                ),
                const SizedBox(height: 16),
                Text(
                  'Attach Media',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 4),
                const Text('Add photos or a video to show what happened.'),
                const SizedBox(height: 10),
                Row(
                  children: [
                    _mediaTile(
                      Icons.upload_file,
                      'Upload image',
                      () => _pick(ImageSource.gallery),
                    ),
                    const SizedBox(width: 8),
                    _mediaTile(
                      Icons.photo_camera_outlined,
                      'Capture photo',
                      () => _pick(ImageSource.camera),
                    ),
                    const SizedBox(width: 8),
                    _mediaTile(
                      Icons.videocam_outlined,
                      'Capture video',
                      () => _pick(ImageSource.camera, video: true),
                    ),
                  ],
                ),
                for (final file in _media)
                  ListTile(
                    title: Text(file.name),
                    trailing: IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: _saving
                          ? null
                          : () => setState(() => _media.remove(file)),
                    ),
                  ),
                const SizedBox(height: 16),
                _textField(
                  'Location',
                  'Enter a street, address, or nearby landmark.',
                  'Enter the issue location.',
                  (value) => _location = value,
                  controller: _address,
                  onChanged: (_) => setState(() {
                    _addressEdits++;
                    _addressFeedback = null;
                  }),
                ),
                if (_lookingUpAddress)
                  const Padding(
                    padding: EdgeInsets.only(top: 8),
                    child: LinearProgressIndicator(
                      semanticsLabel: 'Looking up address',
                    ),
                  ),
                if (_addressFeedback case final feedback?)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(feedback),
                  ),
                if (widget.onSubmit != null)
                  TextButton.icon(
                    onPressed: _drafting || _saving ? null : _generateDraft,
                    icon: const Icon(Icons.auto_awesome),
                    label: Text(_drafting ? 'Drafting…' : 'Draft with Gemini'),
                  ),
                if (LocationPicker.available)
                  OutlinedButton.icon(
                    icon: const Icon(Icons.pin_drop_outlined),
                    label: Text(
                      _pin == null
                          ? 'Pin on map'
                          : 'Change pin (${_pin!.latitude.toStringAsFixed(5)}, ${_pin!.longitude.toStringAsFixed(5)})',
                    ),
                    onPressed: () async {
                      final point = await Navigator.push<LatLng>(
                        context,
                        MaterialPageRoute(
                          builder: (_) => LocationPicker(initial: _pin),
                        ),
                      );
                      if (mounted && point != null) {
                        await _addressForPin(point);
                      }
                    },
                  ),
                const SizedBox(height: 20),
                FilledButton(
                  onPressed:
                      _saving ||
                          _drafting ||
                          _loadingOptions ||
                          _directoryMessage != null
                      ? null
                      : _submit,
                  child: Text(_saving ? 'Submitting…' : 'Submit'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
