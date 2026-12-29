import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:geocoding/geocoding.dart';
import 'package:image_picker/image_picker.dart';

import '../models/issue.dart';
import '../models/authority_option.dart';
import '../models/routing_boundary.dart';
import '../services/authority_matcher.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'location_picker.dart';

class ReportIssuePage extends StatefulWidget {
  const ReportIssuePage({
    super.key,
    this.loadOptions,
    this.loadRoutingAuthorities,
    this.routingBoundaries,
    this.assistedRouting = false,
    this.pickLocation,
    this.lookupAddress,
    this.analyzePhoto,
    this.captureDraftPhoto,
    this.onSubmit,
    this.checkDuplicates,
  });
  final Future<List<Map<String, String>>> Function()? loadOptions;
  final Future<List<AuthorityOption>> Function()? loadRoutingAuthorities;
  final Map<String, RoutingBoundary>? routingBoundaries;
  final bool assistedRouting;
  final Future<LatLng?> Function(LatLng?)? pickLocation;
  final Future<List<Placemark>> Function(double, double)? lookupAddress;
  final Future<Map<String, dynamic>> Function(Uint8List)? analyzePhoto;
  final Future<Uint8List?> Function()? captureDraftPhoto;
  final Future<void> Function(Issue)? onSubmit;
  final Future<List<String>> Function(Issue)? checkDuplicates;

  @override
  State<ReportIssuePage> createState() => _ReportIssuePageState();
}

class _ReportIssuePageState extends State<ReportIssuePage> {
  // Match the callable's ECMAScript trim before counting UTF-16 code units.
  static final _titleEdgeWhitespace = RegExp(r'^\s+|\s+$');
  final _formKey = GlobalKey<FormState>();
  String _title = '';
  String _category = '';
  String _council = '';
  String _description = '';
  String _location = '';
  LatLng? _pin;
  final _titleInput = TextEditingController();
  final _categoryField = GlobalKey<FormFieldState<String>>();
  final _notes = TextEditingController();
  final _address = TextEditingController();
  int _addressLookup = 0;
  int _addressEdits = 0;
  bool _lookingUpAddress = false;
  String? _addressFeedback;
  bool get _routingEnabled => widget.loadRoutingAuthorities != null;
  List<AuthorityOption> _authorities = [];
  RoutingLocation _routingLocation = const RoutingLocation();
  String? _service;
  String? _provider;
  bool _confirmedResponsibility = false;
  static const _pilotMappings = [
    LocalityJurisdiction(
      stateCode: 'selangor',
      districtCode: 'sepang',
      localityCode: 'cyberjaya',
      jurisdictionCode: 'mps-sepang',
    ),
  ];

  List<AuthorityOption> get _authoritiesAtPin {
    final boundaries = widget.routingBoundaries;
    if (boundaries == null) return _authorities;
    final pin = _pin;
    if (pin == null) return const [];
    return [
      for (final authority in _authorities)
        if (boundaries[authority.id]?.contains(
              latitude: pin.latitude,
              longitude: pin.longitude,
            ) ==
            true)
          authority,
    ];
  }

  RoutingLocation? _locationFromBoundaries() {
    if (widget.routingBoundaries == null) return null;
    final areas = _authoritiesAtPin.expand((authority) => authority.coverage);
    String? single(Iterable<String?> codes) {
      final unique = codes.whereType<String>().toSet();
      return unique.length == 1 ? unique.single : null;
    }

    final state = single(areas.expand((area) => area.stateCodes));
    if (state == null) return null;
    return RoutingLocation(
      stateCode: state,
      districtCode: single(areas.map((area) => area.districtCode)),
      jurisdictionCode: single(areas.map((area) => area.jurisdictionCode)),
    );
  }

  AuthorityMatch get _authorityMatch =>
      AuthorityMatcher(
        _authoritiesAtPin,
        localityMappings:
            widget.routingBoundaries == null && !widget.assistedRouting
            ? _pilotMappings
            : const [],
      ).match(
        location: _routingLocation,
        categoryId: _category,
        serviceCode: _service,
        selectedProviderCode: _provider,
      );

  void _refreshAuthority() {
    if (_routingEnabled) {
      _council = _authorityMatch.retainSelection(_council) ?? '';
    }
  }

  void _changeCategory(String value) {
    if (_category == value) return;
    _category = value;
    _confirmedResponsibility = false;
    if (!_services.containsKey(_service)) {
      _service = null;
      _provider = null;
    }
    _refreshAuthority();
  }

  Map<String, String> get _services {
    const labels = {
      'municipal_streetlight': 'Municipal streetlight',
      'tnb_streetlight': 'Confirmed TNB streetlight',
      'electricity_supply': 'Electricity supply',
      'municipal_road': 'Council road',
      'jkr_road': 'Confirmed JKR road',
      'road_unknown': 'Road owner unknown',
      'public_facility': 'Public facility',
      'internet': 'Internet service',
      'telecom_consumer_complaint': 'Telecom escalation',
      'water_supply': 'Water supply',
      'waste': 'Waste collection',
      'local_drainage': 'Local drainage',
      'jps_drainage': 'JPS drainage',
      'river_flooding': 'River flooding',
      'sewerage': 'Sewerage',
    };
    final codes = {
      for (final authority in _authorities)
        if (authority.isActive && authority.hasEligibleEmail)
          for (final code in authority.serviceCodes)
            if (authority.supports(_category, code)) code,
      if (_category == 'infrastructure') 'road_unknown',
    };
    return {
      for (final code in codes) code: labels[code] ?? code.replaceAll('_', ' '),
    };
  }

  String? _stateCode(String? value) {
    final normalized = value?.trim().toLowerCase().replaceAll(' ', '-');
    return switch (normalized) {
      'pulau-pinang' => 'penang',
      'malacca' => 'melaka',
      'wilayah-persekutuan-kuala-lumpur' => 'kuala-lumpur',
      'wilayah-persekutuan-putrajaya' => 'putrajaya',
      'wilayah-persekutuan-labuan' => 'labuan',
      _ => normalized,
    };
  }

  Future<void> _addressForPin(LatLng pin) async {
    final lookup = ++_addressLookup;
    final edits = _addressEdits;
    setState(() {
      if (_pin != pin) _address.clear();
      if (_routingEnabled && _pin != pin) {
        _routingLocation = const RoutingLocation();
        _confirmedResponsibility = false;
      }
      _pin = pin;
      _lookingUpAddress = true;
      _addressFeedback = null;
    });

    var address = '';
    final locationHints = <(String?, String?)>{};
    try {
      final results = await (widget.lookupAddress ?? placemarkFromCoordinates)(
        pin.latitude,
        pin.longitude,
      ).timeout(const Duration(seconds: 8));
      if (_routingEnabled) {
        for (final place in results) {
          final country = place.isoCountryCode?.trim().toUpperCase();
          final state = country != null && country.isNotEmpty && country != 'MY'
              ? 'outside-malaysia'
              : _stateCode(place.administrativeArea);
          final locality = place.locality?.trim().toLowerCase();
          if (state != null && state.isNotEmpty) {
            locationHints.add((state, locality));
          }
        }
      }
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
      if (_routingEnabled) {
        final hint = locationHints.length == 1 ? locationHints.single : null;
        final resolved =
            _locationFromBoundaries() ??
            RoutingLocation(
              stateCode: hint?.$1,
              localityCode: hint?.$2,
              isAmbiguous: locationHints.length > 1,
            );
        if (!widget.assistedRouting ||
            _routingLocation.stateCode != resolved.stateCode ||
            _routingLocation.localityCode != resolved.localityCode ||
            _routingLocation.isAmbiguous != resolved.isAmbiguous) {
          _routingLocation = resolved;
          _confirmedResponsibility = false;
        }
        _refreshAuthority();
      }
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
  static const _maxAttachments = 5;
  static const _attachmentLimitMessage =
      'Maximum of 5 attachments per report.\n'
      'Remove an existing attachment to add another.';
  final _media = <XFile>[];

  void _showAttachmentLimit() {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text(_attachmentLimitMessage)));
  }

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
      final authorities = await widget.loadRoutingAuthorities?.call();
      if (!mounted) return;
      _categories = options.first;
      _councils = options.last;
      if (authorities != null) {
        _authorities = authorities;
        _refreshAuthority();
      }
      final missing = [
        if (_categories!.isEmpty) 'categories',
        if (!_routingEnabled && _councils!.isEmpty) 'municipal councils',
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
    if (_media.length >= _maxAttachments) {
      _showAttachmentLimit();
      return;
    }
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
      if (!mounted || _saving) return;
      if (_media.length >= _maxAttachments) {
        _showAttachmentLimit();
        return;
      }
      setState(() => _media.add(file));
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
    _titleInput.dispose();
    _notes.dispose();
    _address.dispose();
    super.dispose();
  }

  Future<Map<String, dynamic>> _analyzePhoto(Uint8List bytes) async {
    final result = await FirebaseFunctions.instance
        .httpsCallable(
          'draftIssueFromImage',
          options: HttpsCallableOptions(timeout: const Duration(seconds: 50)),
        )
        .call<Map<String, dynamic>>({'image': base64Encode(bytes)});
    return result.data;
  }

  Future<Uint8List?> _captureDraftPhoto() async {
    final photo = await ImagePicker().pickImage(
      source: ImageSource.camera,
      maxWidth: 1000,
      maxHeight: 1000,
      imageQuality: 85,
      requestFullMetadata: false,
    );
    return photo == null ? null : _encodeDraftPhoto(photo);
  }

  Future<void> _generateDraft() async {
    if (_drafting || _saving) return;
    setState(() => _drafting = true);
    try {
      while (mounted) {
        final bytes = await (widget.captureDraftPhoto ?? _captureDraftPhoto)();
        if (!mounted || bytes == null) return;
        final send = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Send photo to Gemini?'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Image.memory(bytes, height: 200, fit: BoxFit.contain),
                  const SizedBox(height: 12),
                  const Text(
                    'Do not send photos containing personal, sensitive or '
                    'confidential information to the free AI service. Google '
                    'may review the photo and use it to improve its services.',
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Analyze photo'),
              ),
            ],
          ),
        );
        if (!mounted || send != true) return;
        final draft = await (widget.analyzePhoto ?? _analyzePhoto)(bytes);
        if (!mounted) return;
        final detected = draft['issueDetected'] == true;
        final categoryId = draft['categoryId'] as String;
        final categoryName = _categories?[categoryId];
        if (detected && categoryName == null) {
          throw const FormatException(
            'The suggested category is unavailable. Select a category manually.',
          );
        }
        final review = await showDialog<String>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(
              detected ? 'Review AI suggestion' : 'Photo needs clarification',
            ),
            content: SingleChildScrollView(
              child: Text(
                detected
                    ? "${draft['title']}\n\n$categoryName\n\n${draft['description']}"
                    : draft['clarificationMessage'] as String,
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text(detected ? 'Discard' : 'Continue manually'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(ctx, 'retake'),
                child: const Text('Retake'),
              ),
              if (detected)
                FilledButton(
                  onPressed: () => Navigator.pop(ctx, 'apply'),
                  child: const Text('Use Draft'),
                ),
            ],
          ),
        );
        if (!mounted) return;
        if (review == 'retake') continue;
        if (review != 'apply') return;

        final replace =
            _titleInput.text.trim().isNotEmpty ||
            _notes.text.trim().isNotEmpty ||
            _categoryField.currentState?.value != null;
        final canAttach = _media.length < _maxAttachments;
        final attach = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(
              replace
                  ? 'Replace existing entries?'
                  : canAttach
                  ? 'Attach this photo?'
                  : 'Apply this draft?',
            ),
            content: Text(
              !canAttach
                  ? replace
                        ? 'Applying this draft replaces the existing title, '
                              'category and description.\n\n$_attachmentLimitMessage'
                        : _attachmentLimitMessage
                  : replace
                  ? 'Applying this draft replaces the existing title, category '
                        'and description. You can also attach the photo.'
                  : 'You can remove the photo before submitting your report.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Cancel'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Use draft only'),
              ),
              if (canAttach)
                FilledButton(
                  onPressed: () => Navigator.pop(ctx, true),
                  child: const Text('Use draft and attach'),
                ),
            ],
          ),
        );
        if (!mounted || attach == null) return;
        setState(() {
          _titleInput.text = draft['title'] as String;
          _categoryField.currentState!.didChange(categoryId);
          if (_routingEnabled) _changeCategory(categoryId);
          _notes.text = draft['description'] as String;
          _aiAssisted = true;
          if (attach && _media.length < _maxAttachments) {
            _media.add(
              XFile.fromData(
                bytes,
                name: 'report-photo.png',
                path: 'report-photo.png',
                mimeType: 'image/png',
              ),
            );
          }
        });
        return;
      }
    } catch (error) {
      if (mounted) {
        final message = switch (error) {
          FormatException(:final message) => message,
          FirebaseFunctionsException(code: 'resource-exhausted') =>
            'Photo drafting is limited. Try later or continue manually.',
          _ =>
            'Could not generate a photo draft. Continue manually or retake the photo.',
        };
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(message)));
      }
    } finally {
      if (mounted) setState(() => _drafting = false);
    }
  }

  Future<Uint8List> _encodeDraftPhoto(XFile photo) async {
    const maxBytes = 2 * 1024 * 1024;
    if (await photo.length() > maxBytes) {
      throw const FormatException(
        'The photo exceeds 2 MiB. Retake it or continue manually.',
      );
    }
    // Encoding only decoded pixels removes source metadata from the upload.
    final codec = await ui.instantiateImageCodec(
      await photo.readAsBytes(),
      targetWidth: 800,
      allowUpscaling: false,
    );
    try {
      final frame = await codec.getNextFrame();
      try {
        final data = await frame.image.toByteData(
          format: ui.ImageByteFormat.png,
        );
        if (data == null || data.lengthInBytes > maxBytes) {
          throw const FormatException(
            'The photo exceeds 2 MiB. Retake it or continue manually.',
          );
        }
        return data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
      } finally {
        frame.image.dispose();
      }
    } finally {
      codec.dispose();
    }
  }

  bool _saving = false;
  Future<void> _submit() async {
    if (_saving) return;
    if (_media.length > _maxAttachments) {
      _showAttachmentLimit();
      return;
    }
    final form = _formKey.currentState!;
    final invalidFields = form.validateGranularly();
    if (invalidFields.isNotEmpty) {
      await Scrollable.ensureVisible(
        invalidFields.first.context,
        alignment: .1,
      );
      return;
    }
    Map<String, String?>? routing;
    if (_routingEnabled) {
      final match = _authorityMatch;
      if (_lookingUpAddress ||
          match.retainSelection(_council) == null ||
          widget.assistedRouting &&
              (_pin == null || !_confirmedResponsibility)) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              widget.assistedRouting
                  ? 'Select an authority and confirm its service responsibility.'
                  : 'Select a verified responsible authority.',
            ),
          ),
        );
        return;
      }
      final area = widget.assistedRouting
          ? match.primary
                .firstWhere((authority) => authority.id == _council)
                .coverage
                .firstWhere(
                  (coverage) =>
                      coverage.stateCodes.contains(
                        _routingLocation.stateCode,
                      ) &&
                      (coverage.districtCode == null ||
                          coverage.districtCode == match.districtCode) &&
                      (coverage.jurisdictionCode == null ||
                          coverage.jurisdictionCode == match.jurisdictionCode),
                )
          : widget.routingBoundaries == null
          ? null
          : match.primary
                .firstWhere((authority) => authority.id == _council)
                .coverage
                .first;
      routing = {
        'stateCode': widget.routingBoundaries != null
            ? area!.stateCodes.single
            : _routingLocation.stateCode,
        'districtCode': area == null ? match.districtCode : area.districtCode,
        'jurisdictionCode': area == null
            ? match.jurisdictionCode
            : area.jurisdictionCode,
        'serviceCode': _service,
        'providerCode': _provider,
        'role': match.primary.any((authority) => authority.id == _council)
            ? 'primary'
            : 'escalation',
      };
    }

    form.save();
    final issue = Issue(
      title: _title,
      area: _location,
      category: _category,
      description: _description,
      aiAssisted: _aiAssisted,
      attachments: List.unmodifiable(_media),
      council: _council,
      routing: routing == null ? null : Map.unmodifiable(routing),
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
    int? maxLength,
    String Function(String)? normalize,
    TextEditingController? controller,
    ValueChanged<String>? onChanged,
  }) {
    String normalized(String value) => normalize?.call(value) ?? value.trim();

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
      validator: (value) {
        final text = normalized(value ?? '');
        if (text.isEmpty) return error;
        if (maxLength != null && text.length > maxLength) {
          return 'Use $maxLength characters or fewer for the title. '
              'Some emojis count as more than one.';
        }
        return null;
      },
      onSaved: (value) => save(normalized(value!)),
    );
  }

  Widget _select(
    String label,
    Map<String, String> options,
    String error,
    ValueChanged<String> save, {
    GlobalKey<FormFieldState<String>>? fieldKey,
    ValueChanged<String?>? onChanged,
  }) {
    return DropdownButtonFormField<String>(
      key: fieldKey,
      decoration: InputDecoration(labelText: label),
      isExpanded: true,
      items: [
        for (final option in options.entries)
          DropdownMenuItem(value: option.key, child: Text(option.value)),
      ],
      onChanged: onChanged ?? (_) {},
      validator: (value) => value == null ? error : null,
      onSaved: (value) => save(value!),
    );
  }

  List<Widget> _locationFields({bool includePin = true}) => [
    _textField(
      'Location',
      'Enter a street, address, or nearby landmark.',
      'Enter the issue location.',
      (value) => _location = value,
      controller: _address,
      onChanged: (_) => setState(() {
        _addressEdits++;
        _addressFeedback = null;
        if (_routingEnabled &&
            widget.routingBoundaries == null &&
            !widget.assistedRouting) {
          _routingLocation = const RoutingLocation();
          _refreshAuthority();
        }
      }),
    ),
    if (_lookingUpAddress)
      const Padding(
        padding: EdgeInsets.only(top: 8),
        child: LinearProgressIndicator(semanticsLabel: 'Looking up address'),
      ),
    if (_addressFeedback case final feedback?)
      Padding(padding: const EdgeInsets.only(top: 8), child: Text(feedback)),

    if (includePin) _pinButton(),
  ];

  Widget _pinButton() {
    if (LocationPicker.available || widget.pickLocation != null) {
      return OutlinedButton.icon(
        icon: const Icon(Icons.pin_drop_outlined),
        label: Text(
          _pin == null
              ? 'Pin on map'
              : 'Change pin (${_pin!.latitude.toStringAsFixed(5)}, ${_pin!.longitude.toStringAsFixed(5)})',
        ),
        onPressed: () async {
          final picker = widget.pickLocation;
          final navigator = Navigator.of(context);
          final point = picker != null
              ? await picker(_pin)
              : await navigator.push<LatLng>(
                  MaterialPageRoute(
                    builder: (_) => LocationPicker(initial: _pin),
                  ),
                );
          if (mounted && point != null) {
            await _addressForPin(point);
          }
        },
      );
    }
    return const SizedBox.shrink();
  }

  Widget _routingSelect(
    String label,
    Map<String, String> choices,
    String? value,
    ValueChanged<String?> change,
  ) {
    final selected = choices.containsKey(value) ? value : null;
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: DropdownButtonFormField<String>(
        key: ValueKey((label, selected)),
        initialValue: selected,
        isExpanded: true,
        decoration: InputDecoration(labelText: label),
        items: [
          for (final choice in choices.entries)
            DropdownMenuItem(value: choice.key, child: Text(choice.value)),
        ],
        onChanged: _saving || choices.isEmpty ? null : change,
      ),
    );
  }

  List<Widget> _routingFields() {
    if (_lookingUpAddress) return [];
    if (widget.assistedRouting && _pin == null) {
      return const [Text('Confirm a map pin to see suggested authorities.')];
    }
    final result = _authorityMatch;
    final authorities = _authoritiesAtPin;
    final outsideBoundary =
        widget.routingBoundaries != null && _pin != null && authorities.isEmpty;
    final state = _routingLocation.stateCode;
    final jurisdictionOptions = <String, String>{
      for (final authority in authorities)
        for (final coverage in authority.coverage)
          if (authority.isActive &&
              authority.hasEligibleEmail &&
              (!widget.assistedRouting ||
                  (_service != null &&
                      authority.supports(_category, _service!))) &&
              coverage.status == AuthorityCoverageStatus.verified &&
              coverage.stateCodes.contains(state) &&
              coverage.jurisdictionCode != null)
            coverage.jurisdictionCode!: authority.name,
    };
    final districtOptions = <String, String>{
      for (final authority in authorities)
        if (authority.isActive &&
            authority.hasEligibleEmail &&
            _service != null &&
            authority.supports(_category, _service!))
          for (final coverage in authority.coverage)
            if (coverage.status == AuthorityCoverageStatus.verified &&
                coverage.stateCodes.contains(state) &&
                coverage.districtCode != null &&
                (coverage.jurisdictionCode == null ||
                    _routingLocation.jurisdictionCode == null ||
                    _routingLocation.jurisdictionCode ==
                        coverage.jurisdictionCode))
              coverage.districtCode!: coverage.districtCode!.replaceAll(
                '-',
                ' ',
              ),
    };
    final providers = <String, String>{
      for (final authority in authorities)
        if (authority.isActive &&
            authority.hasEligibleEmail &&
            authority.supports(_category, 'internet') &&
            authority.providerCode != null &&
            authority.coverage.any(
              (coverage) =>
                  coverage.status == AuthorityCoverageStatus.verified &&
                  coverage.stateCodes.contains(state),
            ))
          authority.providerCode!: authority.name,
    };
    final options = {
      for (final authority in result.primary) authority.id: authority.name,
      for (final authority in result.escalation)
        authority.id: '${authority.name} (escalation)',
    };
    return [
      if (widget.assistedRouting) ...[
        const Text(
          'Suggested authorities are based on your selected location and confirmed service responsibility. Admin will review your selection.',
        ),
        if (_routingLocation.localityCode case final locality?)
          Text('Map locality suggestion • $locality'),
      ],
      if (widget.routingBoundaries != null && _pin == null)
        const Text('Confirm a map pin to find a responsible authority.')
      else if (!outsideBoundary &&
          (state == null || _routingLocation.isAmbiguous))
        _routingSelect(
          'Confirm state',
          {
            for (final code in AuthorityMatcher.supportedStates)
              code: code
                  .split('-')
                  .map((part) => '${part[0].toUpperCase()}${part.substring(1)}')
                  .join(' '),
          },
          null,
          (value) => setState(() {
            _routingLocation = RoutingLocation(stateCode: value);
            _confirmedResponsibility = false;
            _refreshAuthority();
          }),
        )
      else if (state != null &&
          !outsideBoundary &&
          AuthorityMatcher.supportedStates.contains(state))
        TextButton(
          onPressed: _saving
              ? null
              : () => setState(() {
                  _routingLocation = const RoutingLocation();
                  _confirmedResponsibility = false;
                  _refreshAuthority();
                }),
          child: Text('Change state (${state.replaceAll('-', ' ')})'),
        ),
      if (_category.isNotEmpty)
        _routingSelect('Service type', _services, _service, (value) {
          setState(() {
            if (_service != value) _provider = null;
            _service = value;
            _confirmedResponsibility = false;
            _refreshAuthority();
          });
        }),
      if (_service == 'internet' && providers.isNotEmpty)
        _routingSelect('Subscribed provider', providers, _provider, (value) {
          setState(() {
            _provider = value;
            _confirmedResponsibility = false;
            _refreshAuthority();
          });
        }),
      if ((result.fallback == RoutingFallback.confirmLocation ||
              _routingLocation.jurisdictionCode != null) &&
          jurisdictionOptions.isNotEmpty)
        _routingSelect(
          'Confirm local authority area',
          jurisdictionOptions,
          _routingLocation.jurisdictionCode,
          (value) => setState(() {
            _routingLocation = RoutingLocation(
              stateCode: state,
              localityCode: _routingLocation.localityCode,
              jurisdictionCode: value,
            );
            _confirmedResponsibility = false;
            _refreshAuthority();
          }),
        ),
      if ((result.fallback == RoutingFallback.confirmLocation ||
              _routingLocation.districtCode != null) &&
          districtOptions.isNotEmpty)
        _routingSelect(
          'Confirm administrative district',
          districtOptions,
          _routingLocation.districtCode,
          (value) => setState(() {
            _routingLocation = RoutingLocation(
              stateCode: state,
              localityCode: _routingLocation.localityCode,
              districtCode: value,
              jurisdictionCode: _routingLocation.jurisdictionCode,
            );
            _confirmedResponsibility = false;
            _refreshAuthority();
          }),
        ),
      _routingSelect(
        'Responsible Authority / Service Provider',
        options,
        _council,
        (value) => setState(() {
          _council = value ?? '';
          _confirmedResponsibility = false;
        }),
      ),
      if (widget.assistedRouting && options.containsKey(_council))
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          value: _confirmedResponsibility,
          onChanged: _saving
              ? null
              : (value) =>
                    setState(() => _confirmedResponsibility = value ?? false),
          title: Text(switch (_service) {
            'tnb_streetlight' => 'I confirm TNB maintains this streetlight.',
            'internet' => 'I confirm this is my subscribed provider.',
            'electricity_supply' || 'water_supply' =>
              'I confirm this provider serves the reported location.',
            _ =>
              'I confirm this council covers the location and is responsible for the selected service.',
          }),
        ),
      if (result.fallback != RoutingFallback.none)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Text(
            outsideBoundary
                ? 'No verified authority covers this map pin.'
                : switch (result.fallback) {
                    RoutingFallback.outsideSupportedArea =>
                      'Routing is available in Peninsular Malaysia only.',
                    RoutingFallback.confirmLocation =>
                      'Confirm the location or local authority area.',
                    RoutingFallback.confirmService =>
                      'Select a category and service type.',
                    RoutingFallback.confirmProvider =>
                      providers.isEmpty
                          ? 'No verified email-eligible provider matches this location.'
                          : 'Confirm your subscribed provider.',
                    RoutingFallback.confirmRoadOwnership =>
                      'Confirm who maintains this road before selecting an authority.',
                    RoutingFallback.confirmCoverage =>
                      'Service coverage could not be verified for this location.',
                    RoutingFallback.escalationOnly =>
                      'Only an escalation recipient matches.',
                    _ =>
                      widget.assistedRouting
                          ? 'No reviewed authority matches these selections.'
                          : 'No verified email-eligible organization matches.',
                  },
          ),
        ),
    ];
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
            // Keep offscreen fields registered for validation and saving.
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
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
                    controller: _titleInput,
                    maxLength: 120,
                    normalize: (value) =>
                        value.replaceAll(_titleEdgeWhitespace, ''),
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
                    fieldKey: _categoryField,
                    onChanged: _routingEnabled
                        ? (value) =>
                              setState(() => _changeCategory(value ?? ''))
                        : null,
                  ),
                  const SizedBox(height: 16),
                  if (_routingEnabled) ...[
                    ..._locationFields(),
                    ..._routingFields(),
                  ] else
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
                  if (!_routingEnabled) ..._locationFields(includePin: false),
                  if (widget.onSubmit != null)
                    TextButton.icon(
                      onPressed: _drafting || _saving ? null : _generateDraft,
                      icon: const Icon(Icons.auto_awesome),
                      label: Text(
                        _drafting ? 'Drafting…' : 'Draft with Gemini',
                      ),
                    ),
                  if (_drafting)
                    const LinearProgressIndicator(
                      semanticsLabel: 'Preparing AI photo draft',
                    ),
                  if (!_routingEnabled) _pinButton(),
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
      ),
    );
  }
}
