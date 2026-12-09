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
                      if (issue.createdAt case final date?) ...[
                        const SizedBox(height: 10),
                        Text(
                          'Submitted: ${MaterialLocalizations.of(context).formatCompactDate(date.toLocal())}',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: colors.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 20),
              Text('Status Timeline', style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              if (issue.id == null)
                _timeline(context, const [])
              else
                StreamBuilder(
                  stream: FirebaseFirestore.instance
                      .collection('issues')
                      .doc(issue.id)
                      .collection('statusLogs')
                      .orderBy('updatedAt')
                      .snapshots(),
                  builder: (context, snapshot) => _timeline(
                    context,
                    snapshot.data?.docs.map((doc) => doc.data()).toList() ?? [],
                  ),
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
                          Card(
                            child: ListTile(
                              title: Text(doc.get('displayName')),
                              leading: const Icon(Icons.attachment),
                              trailing: const Icon(Icons.download_outlined),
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
                          ),
                      ],
                    );
                  },
                ),
              if (issue.id != null)
                ExpansionTile(
                  tilePadding: EdgeInsets.zero,
                  title: const Text('Comments'),
                  children: [IssueActivity(issueId: issue.id!)],
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _timeline(BuildContext context, List<Map<String, dynamic>> logs) {
    final colors = Theme.of(context).colorScheme;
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

    final keys = issue.status == IssueStatus.rejected
        ? ['pending', 'rejected']
        : ['pending', 'verified', 'in_progress', 'resolved'];
    final history = {for (final log in logs) log['newStatus']: log};
    return Column(
      children: [
        for (var index = 0; index < stages.length; index++)
          Builder(
            builder: (context) {
              final entry = history[keys[index]];
              final timestamp = entry?['updatedAt'] as Timestamp?;
              final date =
                  timestamp?.toDate() ?? (index == 0 ? issue.createdAt : null);
              final color = index < currentStage
                  ? Colors.green.shade700
                  : index == currentStage
                  ? colors.primary
                  : colors.outline;
              final details = [
                if (date != null)
                  MaterialLocalizations.of(
                    context,
                  ).formatCompactDate(date.toLocal()),
                if (entry?['remarks'] case final String remarks
                    when remarks.isNotEmpty)
                  remarks,
              ];
              return IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SizedBox(
                      width: 26,
                      child: Column(
                        children: [
                          Icon(
                            index < currentStage
                                ? Icons.check_circle
                                : index == currentStage
                                ? Icons.radio_button_checked
                                : Icons.radio_button_unchecked,
                            size: 21,
                            color: color,
                          ),
                          if (index < stages.length - 1)
                            Expanded(
                              child: Container(
                                width: 2,
                                color: color.withValues(alpha: .35),
                              ),
                            ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(bottom: 14, left: 6),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              stages[index],
                              style: TextStyle(
                                color: color,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            if (details.isNotEmpty)
                              Text(
                                details.join('\n'),
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
      ],
    );
  }
}
