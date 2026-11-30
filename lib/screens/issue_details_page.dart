import 'package:flutter/material.dart';

import '../models/issue.dart';

class IssueDetailsPage extends StatelessWidget {
  const IssueDetailsPage({super.key, required this.issue});

  final Issue issue;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    const stages = ['Submitted', 'Verified', 'In Progress', 'Resolved'];
    final currentStage = switch (issue.status) {
      IssueStatus.pending || IssueStatus.urgent => 0,
      IssueStatus.verified => 1,
      IssueStatus.inProgress => 2,
      IssueStatus.resolved => 3,
    };

    return Scaffold(
      appBar: AppBar(title: const Text('Issue Details'), centerTitle: true),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text(
                'Tracking: ${issue.title}',
                style: theme.textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 20),
              Text('Issue Overview', style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              Card(
                margin: EdgeInsets.zero,
                color: Colors.white,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(issue.title, style: theme.textTheme.titleSmall),
                          Chip(
                            label: Text(issue.status.label),
                            backgroundColor: colors.primaryContainer,
                            visualDensity: VisualDensity.compact,
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Icon(
                            Icons.location_on_outlined,
                            size: 18,
                            color: colors.primary,
                          ),
                          const SizedBox(width: 6),
                          Expanded(child: Text(issue.area)),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(issue.category, style: theme.textTheme.bodySmall),
                      if (issue.council case final council?)
                        Text(council, style: theme.textTheme.bodySmall),
                      const SizedBox(height: 8),
                      Text(issue.description),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 20),
              Text('Status Timeline', style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              for (var index = 0; index < stages.length; index++)
                ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(
                    index < currentStage
                        ? Icons.check_circle
                        : index == currentStage
                        ? Icons.radio_button_checked
                        : Icons.radio_button_unchecked,
                    color: index < currentStage
                        ? Colors.green.shade700
                        : index == currentStage
                        ? colors.primary
                        : colors.outline,
                  ),
                  title: Text(stages[index]),
                  subtitle: index == currentStage
                      ? const Text('Current stage')
                      : null,
                ),
              const SizedBox(height: 16),
              Text('Attached Media', style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              const Text('No attachments for this report.'),
            ],
          ),
        ),
      ),
    );
  }
}
