import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/issue.dart';
import 'issue_activity.dart';

class IssueDetailsPage extends StatelessWidget {
  const IssueDetailsPage({super.key, required this.issue});

  final Issue issue;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final stages = issue.status == IssueStatus.rejected
        ? ['Submitted', 'Rejected']
        : ['Submitted', 'Verified', 'In Progress', 'Resolved'];
    final currentStage = switch (issue.status) {
      IssueStatus.pending || IssueStatus.urgent => 0,
      IssueStatus.verified => 1,
      IssueStatus.inProgress => 2,
      IssueStatus.resolved => 3,
      IssueStatus.rejected => 1,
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
                      if (issue.pin case final point?)
                        SelectableText(
                          'Map pin: ${point.latitude.toStringAsFixed(5)}, ${point.longitude.toStringAsFixed(5)}',
                        ),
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
              if (issue.id != null)
                IssueActivity(issueId: issue.id!)
              else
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
              if (issue.id == null) ...[
                if (issue.attachments.isEmpty)
                  const Text('No attachments for this report.'),
                for (final file in issue.attachments)
                  ListTile(title: Text(file.name)),
              ] else
                StreamBuilder(
                  stream: FirebaseFirestore.instance
                      .collection('issues')
                      .doc(issue.id)
                      .collection('attachments')
                      .snapshots(),
                  builder: (context, snapshot) {
                    if (snapshot.hasError)
                      return const Text('Could not load attachments.');
                    if (!snapshot.hasData)
                      return const LinearProgressIndicator();
                    if (snapshot.data!.docs.isEmpty)
                      return const Text('No attachments for this report.');
                    return Column(
                      children: [
                        for (final doc in snapshot.data!.docs)
                          ListTile(
                            title: Text(doc.get('displayName')),
                            leading: const Icon(Icons.attachment),
                            onTap: () async {
                              try {
                                final url = await FirebaseStorage.instance
                                    .ref(doc.get('storagePath'))
                                    .getDownloadURL();
                                if (!await launchUrl(
                                  Uri.parse(url),
                                  mode: LaunchMode.externalApplication,
                                ))
                                  throw StateError('Could not open file');
                              } catch (_) {
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text(
                                        'Could not open attachment.',
                                      ),
                                    ),
                                  );
                                }
                              }
                            },
                          ),
                      ],
                    );
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }
}
