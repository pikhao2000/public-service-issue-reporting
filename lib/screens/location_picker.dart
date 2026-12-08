import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

class LocationPicker extends StatefulWidget {
  const LocationPicker({super.key, this.initial});
  final LatLng? initial;

  static bool get available =>
      !kIsWeb &&
      defaultTargetPlatform == TargetPlatform.android &&
      const String.fromEnvironment('GOOGLE_MAPS_ANDROID_API_KEY').isNotEmpty;

  @override
  State<LocationPicker> createState() => _LocationPickerState();
}

class _LocationPickerState extends State<LocationPicker> {
  late LatLng? _pin = widget.initial;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Pin issue location')),
    body: GoogleMap(
      initialCameraPosition: CameraPosition(
        target: widget.initial ?? const LatLng(2.922, 101.654),
        zoom: 14,
      ),
      onTap: (point) => setState(() => _pin = point),
      markers: {
        if (_pin != null)
          Marker(markerId: const MarkerId('issue'), position: _pin!),
      },
    ),
    bottomNavigationBar: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: FilledButton(
          onPressed: _pin == null ? null : () => Navigator.pop(context, _pin),
          child: Text(
            _pin == null ? 'Tap the map to place a pin' : 'Use this location',
          ),
        ),
      ),
    ),
  );
}
