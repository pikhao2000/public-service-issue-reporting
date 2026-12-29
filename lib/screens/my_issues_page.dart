import 'package:flutter/material.dart';

import '../models/issue.dart';
import '../services/firebase_backend.dart';
import 'issue_details_page.dart';

class MyIssuesPage extends StatelessWidget {
  const MyIssuesPage({super.key, required this.issues, this.backend});

  final List<Issue> issues;
  final FirebaseBackend? backend;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('My Issues'), centerTitle: true),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: issues.isEmpty
              ? SingleChildScrollView(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.assignment_outlined, size: 40),
                      const SizedBox(height: 12),
                      Text(
                        'No reports yet',
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                      const SizedBox(height: 16),
                      FilledButton(
                        onPressed: () => Navigator.of(context).pop(true),
                        child: const Text('Report an Issue'),
                      ),
                    ],
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    for (final issue in issues.reversed)
                      Card(
                        color: Colors.white,
                        margin: const EdgeInsets.only(bottom: 12),
                        child: ListTile(
                          title: Text(issue.title),
                          subtitle: Text(
                            '${issue.area} · ${issue.status.label}',
                          ),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (context) => IssueDetailsPage(
                                issue: issue,
                                backend: backend,
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
        ),
      ),
    );
  }
}
