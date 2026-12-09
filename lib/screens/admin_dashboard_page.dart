import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

import '../services/firebase_backend.dart';
import 'admin_issue_page.dart';
import 'authority_directory_page.dart';
import 'admin_management_page.dart';

class AdminDashboardPage extends StatefulWidget {
  const AdminDashboardPage({super.key, this.backend, this.onSignOut});

  final FirebaseBackend? backend;
  final Future<void> Function()? onSignOut;

  @override
  State<AdminDashboardPage> createState() => _AdminDashboardPageState();
}

class _AdminDashboardPageState extends State<AdminDashboardPage> {
  late final _issues = widget.backend?.watchIssues();
  var _tab = 0;
  final _previewIssues = <AdminIssue>[
    const AdminIssue(
      id: 'PSR-2048',
      title: 'Broken streetlight near Tamarind Square',
      description: 'The streetlight is out near the pedestrian crossing.',
      address: 'Tamarind Square, Cyberjaya',
      authority: 'Majlis Perbandaran Sepang',
      status: 'pending',
    ),
  ];

  Future<void> _openIssue(AdminIssue issue) async {
    await Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (_) => AdminIssuePage(
          issue: issue,
          live: widget.backend != null,
          onUpdate: (status, remarks, note) async {
            final backend = widget.backend;
            if (backend != null) {
              await backend.updateStatus(
                issue,
                status,
                publicRemarks: remarks,
                internalNote: note,
              );
              return;
            }
            if (!mounted) return;
            setState(() {
              _previewIssues[_previewIssues.indexOf(issue)] = AdminIssue(
                id: issue.id,
                title: issue.title,
                description: issue.description,
                address: issue.address,
                authority: issue.authority,
                category: issue.category,
                createdAt: issue.createdAt,
                status: status,
              );
            });
          },
        ),
      ),
    );
  }

  static const _background = Color(0xFFEFF1FF);
  static const _blue = Color(0xFF0074CE);
  static const _border = Color(0xFFCDD3E3);
  static const _titles = [
    'Public Service Admin',
    'Manage Issues',
    'Manage Local Authorities',
    'Email Delivery Logs',
    'Admin Profile',
  ];
  String _filter = 'all';
  String _search = '';
  bool _failedOnly = false;
  late final _emails = widget.backend == null
      ? null
      : FirebaseFirestore.instance.collectionGroup('emailLogs').snapshots();

  void _showIssues({String filter = 'all'}) => setState(() {
    _tab = 1;
    _filter = filter;
    _search = '';
  });

  Widget _panel(Widget child) => Card(
    margin: EdgeInsets.zero,
    elevation: 0,
    color: Colors.white,
    shape: RoundedRectangleBorder(
      side: const BorderSide(color: _border),
      borderRadius: BorderRadius.circular(12),
    ),
    child: child,
  );

  Widget _badge(String label, Color color) => Container(
    decoration: BoxDecoration(
      color: color.withValues(alpha: .15),
      borderRadius: BorderRadius.circular(20),
    ),
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
    child: Text(
      label,
      style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w700),
    ),
  );

  Widget _stat(String label, String count, Color color, String badge) => _panel(
    Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 6,
            runSpacing: 5,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(
                label,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
              _badge(badge, color),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            count,
            style: const TextStyle(fontSize: 25, fontWeight: FontWeight.w800),
          ),
        ],
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        titleSpacing: 0,
        leading: const Icon(Icons.admin_panel_settings_outlined, color: _blue),
        title: Text(
          _titles[_tab],
          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
        ),
      ),
      body: _tab == 2
          ? widget.backend == null
                ? const Center(
                    child: Text('Sign in to manage local authorities.'),
                  )
                : const AuthorityDirectoryPage(embedded: true)
          : _tab == 4
          ? _profile()
          : _issues == null
          ? _content(_previewIssues)
          : StreamBuilder<List<AdminIssue>>(
              stream: _issues,
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return const Center(child: Text('Could not load issues.'));
                }
                if (!snapshot.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                return _content(snapshot.data!);
              },
            ),
      bottomNavigationBar: NavigationBarTheme(
        data: const NavigationBarThemeData(
          labelTextStyle: WidgetStatePropertyAll(
            TextStyle(fontSize: 10, fontWeight: FontWeight.w600),
          ),
        ),
        child: NavigationBar(
          backgroundColor: Colors.white,
          indicatorColor: const Color(0xFFD5E2FF),
          height: 66,
          selectedIndex: _tab,
          onDestinationSelected: (index) => setState(() {
            _tab = index;
            _failedOnly = false;
          }),
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.dashboard_outlined),
              label: 'Dashboard',
            ),
            NavigationDestination(
              icon: Icon(Icons.assignment_outlined),
              label: 'Issues',
            ),
            NavigationDestination(
              icon: Icon(Icons.account_balance_outlined),
              label: 'Authorities',
            ),
            NavigationDestination(
              icon: Icon(Icons.receipt_long_outlined),
              label: 'Logs',
            ),
            NavigationDestination(
              icon: Icon(Icons.person_outline),
              label: 'Profile',
            ),
          ],
        ),
      ),
    );
  }

  Widget _profile() {
    final user = widget.backend?.auth.currentUser;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _panel(
          ListTile(
            leading: const CircleAvatar(child: Icon(Icons.person_outline)),
            title: Text(user?.email ?? 'Admin preview'),
            subtitle: const Text('System Administrator'),
          ),
        ),
        const SizedBox(height: 24),
        const Text(
          'Settings & Management',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 8),
        _panel(
          Column(
            children: [
              if (widget.backend != null)
                for (final audit in [false, true])
                  ListTile(
                    leading: Icon(audit ? Icons.history : Icons.group_outlined),
                    trailing: const Icon(Icons.chevron_right),
                    title: Text(audit ? 'System Audit Logs' : 'Manage Users'),
                    onTap: () => Navigator.of(context).push<void>(
                      MaterialPageRoute(
                        builder: (_) => AdminManagementPage(audit: audit),
                      ),
                    ),
                  ),
              ListTile(
                leading: const Icon(Icons.fact_check_outlined),
                trailing: const Icon(Icons.chevron_right),
                title: const Text('Content Moderation'),
                onTap: () => _showIssues(filter: 'pending_review'),
              ),
            ],
          ),
        ),
        if (widget.onSignOut != null) ...[
          const SizedBox(height: 24),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: Colors.red.shade700,
            ),
            icon: const Icon(Icons.logout),
            label: const Text('Sign Out'),
            onPressed: () async {
              try {
                await widget.onSignOut!();
              } catch (_) {
                if (!mounted) return;
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('Could not sign out. Try again.'),
                  ),
                );
              }
            },
          ),
        ],
      ],
    );
  }

  bool _needsReview(AdminIssue issue) =>
      issue.moderationStatus == 'pending_review' ||
      (issue.moderationStatus == null && issue.status == 'pending');

  Widget _content(List<AdminIssue> issues) {
    if (_tab == 1) return _issueList(issues);
    if (_emails == null) return _overview(issues, {}, loading: false);
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: _emails,
      builder: (context, snapshot) {
        final latest = <String, QueryDocumentSnapshot<Map<String, dynamic>>>{};
        for (final attempt in snapshot.data?.docs ?? []) {
          final issueId = attempt.reference.parent.parent?.id;
          if (issueId == null) continue;
          final prior = latest[issueId];
          if (prior == null ||
              (attempt.data()['attemptNo'] as num? ?? 0) >
                  (prior.data()['attemptNo'] as num? ?? 0)) {
            latest[issueId] = attempt;
          }
        }
        return _overview(
          issues,
          latest,
          loading: !snapshot.hasData && !snapshot.hasError,
          logsUnavailable: snapshot.hasError,
        );
      },
    );
  }

  Widget _overview(
    List<AdminIssue> issues,
    Map<String, QueryDocumentSnapshot<Map<String, dynamic>>> latest, {
    required bool loading,
    bool logsUnavailable = false,
  }) {
    final failed = latest.values
        .where((doc) => doc.data()['deliveryStatus'] == 'failed')
        .length;
    final failedCount = loading || logsUnavailable ? '—' : '$failed';
    final displayed = _failedOnly
        ? latest.values.where((doc) => doc.data()['deliveryStatus'] == 'failed')
        : latest.values;
    final attempts = displayed.toList()
      ..sort(
        (a, b) => (b.data()['queuedAt'] as Timestamp? ?? Timestamp(0, 0))
            .compareTo(a.data()['queuedAt'] as Timestamp? ?? Timestamp(0, 0)),
      );
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 720),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_tab == 3) ...[
              _stat(
                'Email Failed',
                failedCount,
                const Color(0xFFBA2525),
                'Alert',
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                children: [
                  ChoiceChip(
                    label: const Text('All'),
                    selected: !_failedOnly,
                    onSelected: (_) => setState(() => _failedOnly = false),
                  ),
                  ChoiceChip(
                    label: const Text('Email Failed'),
                    selected: _failedOnly,
                    onSelected: (_) => setState(() => _failedOnly = true),
                  ),
                ],
              ),
              if (loading) const LinearProgressIndicator(),
              if (logsUnavailable)
                const Text('Could not load email delivery logs.'),
              if (!loading && !logsUnavailable && attempts.isEmpty)
                const Text('No matching email attempts.'),
              for (final doc in attempts)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: _panel(
                    ListTile(
                      title: Text(
                        doc.data()['recipientEmail'] as String? ??
                            'Email attempt',
                      ),
                      subtitle: Text(
                        'Attempt ${doc.data()['attemptNo']} · ${doc.data()['deliveryStatus']}',
                      ),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () {
                        final id = doc.reference.parent.parent?.id;
                        for (final issue in issues) {
                          if (issue.id == id) {
                            _openIssue(issue);
                            break;
                          }
                        }
                      },
                    ),
                  ),
                ),
            ] else ...[
              Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Admin Dashboard',
                      style: TextStyle(
                        fontSize: 25,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  _badge(
                    widget.backend == null ? 'Preview' : 'Live',
                    const Color(0xFF08784E),
                  ),
                ],
              ),
              const Text(
                'Municipal Operations & Triage Overview',
                style: TextStyle(color: Color(0xFF4A5365), fontSize: 12),
              ),
              const SizedBox(height: 18),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: _stat(
                      'Total Issues',
                      '${issues.length}',
                      _blue,
                      'Reports',
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _stat(
                      'Pending Review',
                      '${issues.where(_needsReview).length}',
                      const Color(0xFF8B510B),
                      'Action',
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: _stat(
                      'In Progress',
                      '${issues.where((issue) => issue.status == 'in_progress').length}',
                      _blue,
                      'Active',
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _stat(
                      'Email Failed',
                      failedCount,
                      const Color(0xFFBA2525),
                      'Alert',
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 18),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: _blue),
                onPressed: () => _showIssues(filter: 'pending_review'),
                icon: const Icon(Icons.rate_review_outlined),
                label: const Text('Review Pending Issues'),
              ),
              const SizedBox(height: 8),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: _blue),
                onPressed: () => setState(() {
                  _tab = 3;
                  _failedOnly = true;
                }),
                icon: const Icon(Icons.mark_email_unread_outlined),
                label: const Text('Retry Failed Emails'),
              ),
              const SizedBox(height: 18),
              _panel(
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Expanded(
                            child: Text(
                              'Recent Activity',
                              style: TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                          TextButton(
                            onPressed: () => _showIssues(),
                            child: const Text('View All'),
                          ),
                        ],
                      ),
                      if (issues.isEmpty)
                        const Padding(
                          padding: EdgeInsets.only(bottom: 16),
                          child: Text('No reports yet.'),
                        ),
                      for (final issue in issues.take(3)) ...[
                        const Divider(height: 1),
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: Text(
                            issue.title,
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          subtitle: Text(issue.authority),
                          trailing: _badge(
                            AdminIssue.statusLabel(issue.status),
                            _blue,
                          ),
                          onTap: () => _openIssue(issue),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _issueList(List<AdminIssue> issues) {
    final visible = issues.where((issue) {
      final matchesFilter =
          _filter == 'all' ||
          (_filter == 'pending_review'
              ? _needsReview(issue)
              : issue.status == _filter);
      return matchesFilter &&
          '${issue.id} ${issue.title} ${issue.authority}'
              .toLowerCase()
              .contains(_search);
    }).toList();
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 720),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextField(
              key: ValueKey(_filter == 'pending_review'),
              onChanged: (value) =>
                  setState(() => _search = value.trim().toLowerCase()),
              decoration: const InputDecoration(
                filled: true,
                fillColor: Colors.white,
                prefixIcon: Icon(Icons.search),
                hintText: 'Search by issue ID, title, or PBT',
              ),
            ),
            const SizedBox(height: 10),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final filter in [
                    'all',
                    'pending_review',
                    'pending',
                    'verified',
                    'in_progress',
                    'resolved',
                    'rejected',
                  ])
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(switch (filter) {
                          'all' => 'All',
                          'pending_review' => 'Pending Review',
                          _ => AdminIssue.statusLabel(filter),
                        }),
                        selected: _filter == filter,
                        onSelected: (_) => setState(() => _filter = filter),
                      ),
                    ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Text('Showing ${visible.length} citizen reports'),
            ),
            if (visible.isEmpty) const Center(child: Text('No reports yet.')),
            for (final issue in visible)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _panel(
                  ListTile(
                    title: Text(issue.title),
                    subtitle: Text(
                      '${issue.authority} · ${AdminIssue.statusLabel(issue.status)}',
                    ),
                    trailing:
                        issue.moderationStatus == 'pending_review' &&
                            widget.backend != null
                        ? TextButton(
                            onPressed: () async {
                              try {
                                await widget.backend!.approveReport(issue);
                              } catch (_) {
                                if (mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text(
                                        'Approval failed. Refresh and try again.',
                                      ),
                                    ),
                                  );
                                }
                              }
                            },
                            child: const Text('Approve for feed'),
                          )
                        : const Icon(Icons.chevron_right),
                    onTap: () => _openIssue(issue),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
