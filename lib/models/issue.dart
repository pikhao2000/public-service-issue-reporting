enum IssueStatus {
  pending('Pending'),
  verified('Verified'),
  inProgress('In Progress'),
  resolved('Resolved'),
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
    this.status = IssueStatus.pending,
    this.votes = 0,
    this.comments = 0,
  });

  final String title;
  final String area;
  final String category;
  final String description;
  final String? council;
  final IssueStatus status;
  final int votes;
  final int comments;
}
