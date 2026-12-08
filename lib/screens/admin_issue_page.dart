import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

import '../services/firebase_backend.dart';
import 'admin_issue_activity.dart';

class AdminIssuePage extends StatefulWidget {
  const AdminIssuePage({
    super.key,
    required this.issue,
    required this.onUpdate,
    this.live = false,
  });

  final AdminIssue issue;
  final bool live;
  final Future<void> Function(String status, String? remarks, String? note)
  onUpdate;

  @override
  State<AdminIssuePage> createState() => _AdminIssuePageState();
}

class _AdminIssuePageState extends State<AdminIssuePage> {
  final _remarks = TextEditingController();
  final _note = TextEditingController();
  String? _status;
  bool _saving = false;

  @override
  void dispose() {
    _remarks.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final remarks = _remarks.text.trim();
    final note = _note.text.trim();
    setState(() => _saving = true);
    try {
      await widget.onUpdate(
        _status!,
        remarks.isEmpty ? null : remarks,
        note.isEmpty ? null : note,
      );
      if (!mounted) return;
      Navigator.of(context).pop();
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Issue status updated.')));
    } catch (error) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            error is FirebaseFunctionsException
                ? error.message ?? 'Could not update status.'
                : 'Could not update status. Try again.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final issue = widget.issue;
    final options = switch (issue.status) {
      'pending' => ['verified', 'rejected'],
      'verified' => ['in_progress', 'rejected'],
      'in_progress' => ['resolved', 'rejected'],
      _ => <String>[],
    };
    return Scaffold(
      backgroundColor: const Color(0xFFEFF1FF),
      appBar: AppBar(
        title: Text(
          'Issue #${issue.id}',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
      ),

      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Complaint Summary',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 12),
                      Text(
                        issue.title,
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          const Icon(Icons.location_on_outlined, size: 18),
                          const SizedBox(width: 6),
                          Expanded(child: Text(issue.address)),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          const Icon(Icons.account_balance_outlined, size: 18),
                          const SizedBox(width: 6),
                          Expanded(child: Text(issue.authority)),
                        ],
                      ),
                      const Divider(height: 22),
                      Text(issue.description),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Status & Routing',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Current status: ${AdminIssue.statusLabel(issue.status)}',
                      ),
                      if (options.isEmpty)
                        const Padding(
                          padding: EdgeInsets.only(top: 12),
                          child: Text(
                            'This report has reached its final status.',
                          ),
                        )
                      else ...[
                        const SizedBox(height: 16),
                        DropdownButtonFormField<String>(
                          decoration: const InputDecoration(
                            labelText: 'New status',
                          ),
                          items: [
                            for (final status in options)
                              DropdownMenuItem(
                                value: status,
                                child: Text(AdminIssue.statusLabel(status)),
                              ),
                          ],
                          onChanged: _saving
                              ? null
                              : (status) => setState(() => _status = status),
                        ),
                        const SizedBox(height: 16),
                      ],
                    ],
                  ),
                ),
              ),
              if (widget.live) AdminIssueActivity(issueId: issue.id),
              if (options.isNotEmpty)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          'Admin Notes',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _remarks,
                          enabled: !_saving,
                          maxLength: 2000,
                          decoration: const InputDecoration(
                            labelText: 'Public remarks',
                          ),
                        ),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _note,
                          enabled: !_saving,
                          maxLength: 5000,
                          decoration: const InputDecoration(
                            labelText: 'Private admin note',
                          ),
                        ),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: _status == null || _saving ? null : _save,
                          child: Text(_saving ? 'Saving…' : 'Update Status'),
                        ),
                      ],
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
