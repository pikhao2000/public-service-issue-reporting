import 'package:flutter/material.dart';

import '../models/issue.dart';
import 'issue_details_page.dart';
import 'my_issues_page.dart';
import 'report_issue_page.dart';

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  static const _issues = [
    Issue(
      title: 'Large Pothole on Main Street',
      area: 'Oak District',
      category: 'Road Maintenance',
      description: 'A deep pothole is affecting local traffic.',
      status: IssueStatus.pending,
      votes: 128,
      comments: 16,
    ),
    Issue(
      title: 'Broken Streetlight at Elm & 3rd',
      area: 'Downtown',
      category: 'Public Safety',
      description:
          'The streetlight has been out for three days, leaving the intersection dark for pedestrians.',
      status: IssueStatus.resolved,
      votes: 97,
      comments: 21,
    ),
    Issue(
      title: 'Fallen Power Line on Juniper Ave',
      area: 'North Park',
      category: 'Utilities',
      description: 'A fallen power line is blocking traffic on Juniper Avenue.',
      status: IssueStatus.urgent,
      votes: 256,
      comments: 45,
    ),
  ];

  final _submittedIssues = <Issue>[];
  final _upvoted = <Issue>{};
  bool _searching = false;
  String _query = '';

  Future<void> _reportIssue() async {
    final issue = await Navigator.of(context).push<Issue>(
      MaterialPageRoute(builder: (context) => const ReportIssuePage()),
    );
    if (!mounted || issue == null) return;

    setState(() => _submittedIssues.add(issue));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: const Text('Report added to this preview session.'),
        action: SnackBarAction(
          label: 'View Details',
          onPressed: () => _openDetails(issue),
        ),
      ),
    );
  }

  Future<void> _openMyIssues() async {
    final startReport = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (context) => MyIssuesPage(issues: _submittedIssues),
      ),
    );
    if (!mounted || startReport != true) return;
    await _reportIssue();
  }

  void _openDetails(Issue issue) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (context) => IssueDetailsPage(issue: issue),
      ),
    );
  }

  void _showPreviewMessage(String screen) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(content: Text('$screen is coming in a later screen.')),
      );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final issues = [..._issues, ..._submittedIssues].where((issue) {
      final keywords = '${issue.title} ${issue.area} ${issue.category}';
      return keywords.toLowerCase().contains(_query);
    }).toList()..sort((a, b) => b.votes.compareTo(a.votes));

    return Scaffold(
      backgroundColor: const Color(0xFFF1F2F7),
      appBar: AppBar(
        backgroundColor: const Color(0xFFF1F2F7),
        surfaceTintColor: Colors.transparent,
        automaticallyImplyLeading: false,
        leading: Icon(_searching ? Icons.search : Icons.home_outlined),
        centerTitle: true,
        title: _searching
            ? TextField(
                autofocus: true,
                decoration: const InputDecoration(
                  hintText: 'Search issues',
                  border: InputBorder.none,
                  enabledBorder: InputBorder.none,
                  focusedBorder: InputBorder.none,
                ),
                onChanged: (value) =>
                    setState(() => _query = value.trim().toLowerCase()),
              )
            : const Text('Home'),
        actions: [
          IconButton(
            tooltip: _searching ? 'Close search' : 'Search issues',
            icon: Icon(_searching ? Icons.close : Icons.search),
            onPressed: () => setState(() {
              _searching = !_searching;
              _query = '';
            }),
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            children: [
              Row(
                children: [
                  const Icon(Icons.star, size: 20),
                  const SizedBox(width: 6),
                  Text(
                    'Most Upvoted Issues',
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              if (issues.isEmpty) const Text('No issues match your search.'),
              for (final issue in issues)
                Card(
                  margin: const EdgeInsets.only(bottom: 12),
                  color: Colors.white,
                  surfaceTintColor: Colors.transparent,
                  elevation: 0,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(14, 12, 14, 4),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                '${issue.area} · ${issue.category}',
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: const Color(0xFF667085),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            DecoratedBox(
                              decoration: BoxDecoration(
                                color: switch (issue.status) {
                                  IssueStatus.pending => const Color(
                                    0xFFFFEACD,
                                  ),
                                  IssueStatus.resolved => const Color(
                                    0xFFD9F5E4,
                                  ),
                                  IssueStatus.urgent => const Color(0xFFFFE1DE),
                                  _ => colors.primaryContainer,
                                },
                                borderRadius: BorderRadius.circular(16),
                              ),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 9,
                                  vertical: 4,
                                ),
                                child: Text(
                                  issue.status.label,
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    color: colors.onSurface,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 5),
                        Text(
                          issue.title,
                          style: theme.textTheme.titleSmall?.copyWith(
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 5),
                        Text(
                          issue.description,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: const Color(0xFF667085),
                          ),
                        ),
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            TextButton.icon(
                              style: TextButton.styleFrom(
                                padding: EdgeInsets.zero,
                              ),
                              onPressed: () => setState(() {
                                if (!_upvoted.remove(issue)) {
                                  _upvoted.add(issue);
                                }
                              }),
                              icon: Icon(
                                _upvoted.contains(issue)
                                    ? Icons.thumb_up
                                    : Icons.thumb_up_outlined,
                                size: 16,
                              ),
                              label: Text(
                                '${issue.votes + (_upvoted.contains(issue) ? 1 : 0)}',
                              ),
                            ),
                            Icon(
                              Icons.chat_bubble_outline,
                              size: 16,
                              color: colors.onSurfaceVariant,
                            ),
                            Text('${issue.comments}'),
                            TextButton(
                              onPressed: () => _openDetails(issue),
                              child: const Text('View Details'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: 0,
        height: 64,
        backgroundColor: const Color(0xFFF1F2F7),
        onDestinationSelected: (index) {
          if (index == 0) return;
          if (index == 1) {
            _reportIssue();
            return;
          }
          if (index == 2) {
            _openMyIssues();
            return;
          }
          _showPreviewMessage('Profile');
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.add_circle_outline),
            label: 'Report',
          ),
          NavigationDestination(
            icon: Icon(Icons.assignment_outlined),
            label: 'My Issues',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}
