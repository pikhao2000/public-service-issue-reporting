import 'dart:convert';
import 'dart:math' as math;

/// A reviewed Polygon with its exterior ring followed by any interior holes.
class RoutingBoundary {
  RoutingBoundary._(this._rings);

  factory RoutingBoundary.parse(String value) {
    if (value.length > 20000) {
      throw const FormatException('Routing boundary is too large.');
    }
    final geometry = jsonDecode(value);
    if (geometry is! Map ||
        geometry['type'] != 'Polygon' ||
        geometry['coordinates'] is! List ||
        (geometry['coordinates'] as List).isEmpty) {
      throw const FormatException('Routing boundary must be a Polygon.');
    }
    final rings = <List<(double, double)>>[];
    var count = 0;
    for (final rawRing in geometry['coordinates'] as List) {
      if (rawRing is! List || rawRing.length < 4) {
        throw const FormatException('Invalid routing boundary ring.');
      }
      count += rawRing.length;
      if (count > 512) throw const FormatException('Too many boundary points.');
      final ring = <(double, double)>[];
      for (final point in rawRing) {
        if (point is! List ||
            point.length != 2 ||
            point[0] is! num ||
            point[1] is! num) {
          throw const FormatException('Invalid routing boundary point.');
        }
        final x = (point[0] as num).toDouble();
        final y = (point[1] as num).toDouble();
        if (!x.isFinite || !y.isFinite || x.abs() > 180 || y.abs() > 90) {
          throw const FormatException('Invalid routing boundary coordinates.');
        }
        ring.add((x, y));
      }
      if (ring.first != ring.last ||
          ring.take(ring.length - 1).toSet().length < 3) {
        throw const FormatException(
          'Routing boundary ring is open or invalid.',
        );
      }
      rings.add(ring);
    }
    return RoutingBoundary._(rings);
  }

  final List<List<(double, double)>> _rings;

  bool contains({required double latitude, required double longitude}) =>
      _inRing(_rings.first, longitude, latitude) == true &&
      _rings
          .skip(1)
          .every((ring) => _inRing(ring, longitude, latitude) == false);

  bool? _inRing(List<(double, double)> ring, double x, double y) {
    var inside = false;
    for (var i = 1; i < ring.length; i++) {
      final (ax, ay) = ring[i - 1];
      final (bx, by) = ring[i];
      final cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
      if (cross.abs() <= 1e-12 &&
          x >= math.min(ax, bx) &&
          x <= math.max(ax, bx) &&
          y >= math.min(ay, by) &&
          y <= math.max(ay, by)) {
        return null;
      }
      if ((ay > y) != (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) {
        inside = !inside;
      }
    }
    return inside;
  }
}
