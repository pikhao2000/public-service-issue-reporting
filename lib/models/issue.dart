import 'package:image_picker/image_picker.dart';

enum IssueStatus {
  pending('Pending'),
  verified('Verified'),
  inProgress('In Progress'),
  resolved('Resolved'),
  rejected('Rejected'),
  urgent('Urgent');

  const IssueStatus(this.label);

  final String label;
}

class Issue {
  const Issue({
    required this.title,
    required this.area,
    required this.category,
    required this.description,
    this.council,
    this.pin,
    this.routing,
    this.id,
    this.createdAt,
    this.aiAssisted = false,
    this.attachments = const [],
    this.status = IssueStatus.pending,
    this.votes = 0,
    this.comments = 0,
  });

  final String title;
  final String? id;
  final DateTime? createdAt;
  final bool aiAssisted;
  final List<XFile> attachments;
  final String area;
  final String category;
  final String description;
  final String? council;
  final ({double latitude, double longitude})? pin;
  final Map<String, String?>? routing;
  final IssueStatus status;
  final int votes;
  final int comments;
}
