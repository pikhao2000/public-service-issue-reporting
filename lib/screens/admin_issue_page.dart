import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../services/firebase_backend.dart';
import 'admin_authority_forwarding.dart';
import 'admin_issue_activity.dart';
import 'issue_details_page.dart';
import 'location_picker.dart';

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
    final theme = Theme.of(context);
    final blue = theme.colorScheme.primary;
    final date = issue.createdAt;
    final statuses = {
      'pending',
      if (issue.status == 'verified' || options.contains('verified'))
        'verified',
      'in_progress',
      'resolved',
      'rejected',
      issue.status,
      ...options,
    };
    final selected = _status ?? issue.status;
    return Scaffold(
      appBar: AppBar(title: const Text('Update Issue'), centerTitle: true),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text(
                issue.title,
                style: theme.textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 8),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    children: [
                      _summaryRow('Location', issue.address),
                      if (issue.assistedConfirmation case final basis?) ...[
                        _summaryRow('Routing', 'Assisted authority selection'),
                        _summaryRow('Citizen confirmation', basis),
                        const Text(
                          'Review the declared service responsibility before forwarding.',
                        ),
                      ],
                      if (LocationPicker.available && issue.location != null)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton.icon(
                            icon: const Icon(Icons.map_outlined),
                            label: const Text('View on map'),
                            onPressed: () {
                              final point = issue.location!;
                              Navigator.of(context).push<void>(
                                MaterialPageRoute(
                                  builder: (_) => LocationPicker.readOnly(
                                    location: LatLng(
                                      point.latitude,
                                      point.longitude,
                                    ),
                                  ),
                                ),
                              );
                            },
                          ),
                        ),
                      const Divider(height: 1),
                      _summaryRow('Category', issue.category ?? 'Unavailable'),
                      const Divider(height: 1),
                      _summaryRow(
                        'Date',
                        date == null
                            ? 'Unavailable'
                            : MaterialLocalizations.of(
                                context,
                              ).formatCompactDate(date.toLocal()),
                      ),
                      const Divider(height: 1),
                      _summaryRow('Description', issue.description),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 18),
              Text(
                'Select New Status',
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 8),
              for (final status in statuses)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: OutlinedButton.icon(
                    onPressed: _saving || !options.contains(status)
                        ? null
                        : () => setState(() => _status = status),
                    style: OutlinedButton.styleFrom(
                      alignment: Alignment.centerLeft,
                      minimumSize: const Size(0, 46),
                      foregroundColor: selected == status
                          ? Colors.white
                          : theme.colorScheme.onSurface,
                      backgroundColor: selected == status ? blue : null,
                      disabledBackgroundColor: selected == status ? blue : null,
                      disabledForegroundColor: selected == status
                          ? Colors.white
                          : theme.disabledColor,
                      side: BorderSide(
                        color: selected == status
                            ? blue
                            : const Color(0xFFD0D5DD),
                      ),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(9),
                      ),
                    ),
                    icon: Icon(
                      selected == status
                          ? Icons.radio_button_checked
                          : Icons.radio_button_unchecked,
                      size: 18,
                    ),
                    label: Text(AdminIssue.statusLabel(status)),
                  ),
                ),
              if (options.isEmpty)
                const Text('This report has reached its final status.'),
              if (widget.live) ...[
                const SizedBox(height: 18),
                AdminAuthorityForwarding(
                  issueId: issue.id,
                  authority: issue.authority,
                ),
                const SizedBox(height: 18),
                Text(
                  'Attached Evidence',
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                IssueAttachments(issueId: issue.id, showCount: true),
              ],
              if (widget.live)
                ExpansionTile(
                  tilePadding: EdgeInsets.zero,
                  title: const Text('Admin tools'),
                  children: [
                    if (options.isNotEmpty) ...[
                      TextField(
                        controller: _remarks,
                        enabled: !_saving,
                        maxLength: 2000,
                        decoration: const InputDecoration(
                          labelText: 'Public remarks',
                        ),
                      ),
                      TextField(
                        controller: _note,
                        enabled: !_saving,
                        maxLength: 5000,
                        decoration: const InputDecoration(
                          labelText: 'Private admin note',
                        ),
                      ),
                    ],
                    AdminIssueActivity(issueId: issue.id),
                  ],
                ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: SafeArea(
        minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
        child: Align(
          alignment: Alignment.center,
          heightFactor: 1,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 528),
            child: FilledButton(
              onPressed: _status == null || _saving ? null : _save,
              child: Text(_saving ? 'Saving…' : 'Update Status'),
            ),
          ),
        ),
      ),
    );
  }

  Widget _summaryRow(String label, String value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 9),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 88,
          child: Text(label, style: const TextStyle(color: Color(0xFF52647A))),
        ),
        Expanded(child: Text(value)),
      ],
    ),
  );
}
