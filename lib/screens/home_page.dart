import 'dart:async';
import 'dart:math';

import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import '../services/firebase_backend.dart';

import '../models/issue.dart';
import 'issue_details_page.dart';
import 'issue_activity.dart';
import 'my_issues_page.dart';
import 'profile_page.dart';
import 'report_issue_page.dart';

class HomePage extends StatefulWidget {
  const HomePage({super.key, this.onSignOut, this.backend});
  final FirebaseBackend? backend;

  final Future<void> Function()? onSignOut;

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
  String? _categoryFilter;
  String? _areaFilter;
  late final _feed = widget.backend?.citizenIssues(mine: false);
  DialogRoute<void>? _routingDialog;
  Future<RoutingReadiness?>? _routingRequest;
  FirebaseBackend? _routingBackend;

  Future<RoutingReadiness?> _checkRouting(FirebaseBackend backend) {
    if (_routingBackend == backend && _routingRequest != null) {
      return _routingRequest!;
    }
    _routingBackend = backend;
    final request = backend.productionRoutingPilot();
    _routingRequest = request;
    return request.whenComplete(() {
      if (identical(_routingRequest, request)) _routingRequest = null;
    });
  }

  Future<void> _reportIssue() async {
    if (_routingDialog != null || ModalRoute.of(context)?.isCurrent != true) {
      return;
    }
    final navigator = Navigator.of(context);
    final backend = widget.backend;
    RoutingReadiness? readiness;
    if (backend != null) {
      final loading = DialogRoute<void>(
        context: context,
        builder: (context) => AlertDialog(
          content: const Row(
            children: [
              CircularProgressIndicator(),
              SizedBox(width: 16),
              Expanded(child: Text('Checking available authorities…')),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Cancel'),
            ),
          ],
        ),
      );
      _routingDialog = loading;
      unawaited(
        navigator.push(loading).then((_) {
          if (identical(_routingDialog, loading)) _routingDialog = null;
        }),
      );
      readiness = await _checkRouting(backend);
      if (!mounted || !identical(_routingDialog, loading)) return;
      _routingDialog = null;
      final canOpen = loading.isCurrent && identical(widget.backend, backend);
      if (loading.isActive) navigator.removeRoute(loading);
      if (!canOpen) return;
    }
    if (readiness?.mode == RoutingMode.unavailable) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Could not check available authorities. Try opening the report form again.',
          ),
        ),
      );
      return;
    }
    final routing = switch (readiness?.mode) {
      RoutingMode.pilot ||
      RoutingMode.general ||
      RoutingMode.assisted => readiness,
      _ => null,
    };
    final localRouting =
        readiness == null && FirebaseBackend.localAuthorityRouting;
    final random = Random.secure();
    final requestId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replaceAllMapped(
      RegExp('[xy]'),
      (m) => (m[0] == 'x' ? random.nextInt(16) : random.nextInt(4) + 8)
          .toRadixString(16),
    );
    final issue = await navigator.push<Issue>(
      MaterialPageRoute(
        builder: (context) => ReportIssuePage(
          assistedRouting: routing?.mode == RoutingMode.assisted,
          routingBoundaries: routing?.mode == RoutingMode.general
              ? routing!.boundaries
              : null,
          loadRoutingAuthorities: routing != null
              ? () async => routing.authorities
              : localRouting
              ? backend?.routingAuthorities
              : null,
          loadOptions: backend == null
              ? null
              : () => Future.wait([
                  if (routing != null)
                    Future.value(routing.categories)
                  else
                    backend.activeOptions('categories', 'categoryName'),
                  if (routing != null || localRouting)
                    Future.value(<String, String>{})
                  else
                    backend.activeOptions('publicAuthorities', 'authorityName'),
                ]),
          checkDuplicates: backend?.potentialDuplicates,
          onSubmit: backend == null
              ? null
              : (issue) => backend.submitReport(
                  requestId,
                  issue,
                  generalRoutingRevision: routing?.mode == RoutingMode.general
                      ? routing?.revision
                      : null,
                  assistedRoutingRevision: routing?.mode == RoutingMode.assisted
                      ? routing?.revision
                      : null,
                ),
        ),
      ),
    );
    if (!mounted || issue == null) return;

    if (backend != null) {
      await _openMyIssues();
      return;
    }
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
        builder: (context) => widget.backend == null
            ? MyIssuesPage(issues: _submittedIssues)
            : StreamBuilder<List<Issue>>(
                stream: widget.backend!.citizenIssues(mine: true),
                builder: (context, snapshot) => snapshot.hasData
                    ? MyIssuesPage(
                        issues: snapshot.data!,
                        backend: widget.backend,
                      )
                    : Scaffold(
                        appBar: AppBar(title: const Text('My Issues')),
                        body: Center(
                          child: snapshot.hasError
                              ? const Text('Could not load your reports.')
                              : const CircularProgressIndicator(),
                        ),
                      ),
              ),
      ),
    );
    if (!mounted || startReport != true) return;
    await _reportIssue();
  }

  void _openDetails(Issue issue) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (context) =>
            IssueDetailsPage(issue: issue, backend: widget.backend),
      ),
    );
  }

  bool _showProfile = false;
  bool _profileOpened = false;

  AppBar _tabAppBar(AppBar home) => _showProfile
      ? AppBar(title: const Text('My Profile'), centerTitle: true)
      : home;

  Widget _tabBody(Widget home) => IndexedStack(
    index: _showProfile ? 1 : 0,
    children: [
      home,
      if (_profileOpened)
        ProfilePage(
          backend: widget.backend,
          onMyIssues: _openMyIssues,
          onSignOut: widget.onSignOut,
        ),
    ],
  );

  @override
  Widget build(BuildContext context) {
    if (_feed == null) {
      return _buildHome(context, [..._issues, ..._submittedIssues]);
    }
    return StreamBuilder<List<Issue>>(
      stream: _feed,
      builder: (context, snapshot) => _buildHome(
        context,
        snapshot.data ?? [],
        message: snapshot.hasError
            ? 'Could not load the community feed (${snapshot.error is FirebaseException ? (snapshot.error as FirebaseException).code : 'invalid report data'}).'
            : !snapshot.hasData
            ? 'Loading reports…'
            : snapshot.data!.isEmpty
            ? 'No public reports yet.'
            : null,
      ),
    );
  }

  Widget _buildHome(
    BuildContext context,
    List<Issue> reports, {
    String? message,
  }) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final issues = reports.where((issue) {
      if (widget.backend != null &&
          (issue.status == IssueStatus.pending ||
              issue.status == IssueStatus.rejected)) {
        return false;
      }
      final keywords = '${issue.title} ${issue.area} ${issue.category}';
      return keywords.toLowerCase().contains(_query) &&
          (_categoryFilter == null || issue.category == _categoryFilter) &&
          (_areaFilter == null || issue.area == _areaFilter);
    }).toList()..sort((a, b) => b.votes.compareTo(a.votes));
    final hasVotes = issues.any((issue) => issue.votes > 0);

    return Scaffold(
      backgroundColor: const Color(0xFFF1F2F7),
      appBar: _tabAppBar(
        AppBar(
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
            PopupMenuButton<String>(
              tooltip: 'Filter reports',
              icon: const Icon(Icons.filter_list),
              onSelected: (value) => setState(() {
                if (value == 'clear') {
                  _categoryFilter = null;
                  _areaFilter = null;
                } else if (value.startsWith('category/')) {
                  _categoryFilter = value.substring(9);
                } else {
                  _areaFilter = value.substring(5);
                }
              }),
              itemBuilder: (_) => [
                const PopupMenuItem(
                  value: 'clear',
                  child: Text('Clear filters'),
                ),
                for (final category
                    in reports.map((issue) => issue.category).toSet())
                  CheckedPopupMenuItem(
                    value: 'category/$category',
                    checked: category == _categoryFilter,
                    child: Text('Category · $category'),
                  ),
                for (final area in reports.map((issue) => issue.area).toSet())
                  CheckedPopupMenuItem(
                    value: 'area/$area',
                    checked: area == _areaFilter,
                    child: Text('Location · $area'),
                  ),
              ],
            ),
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
      ),
      body: _tabBody(
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 600),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
              children: [
                Row(
                  children: [
                    Icon(hasVotes ? Icons.star : Icons.list_alt, size: 20),
                    const SizedBox(width: 6),
                    Text(
                      hasVotes ? 'Most Upvoted Issues' : 'Reported Issues',
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (issues.isEmpty)
                  Text(message ?? 'No issues match your search.'),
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
                                    IssueStatus.urgent => const Color(
                                      0xFFFFE1DE,
                                    ),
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
                              if (issue.id != null)
                                StreamBuilder<bool>(
                                  stream: widget.backend!.watchVote(issue.id!),
                                  builder: (context, snapshot) => TextButton.icon(
                                    icon: Icon(
                                      snapshot.data == true
                                          ? Icons.thumb_up
                                          : Icons.thumb_up_outlined,
                                    ),
                                    label: Text('${issue.votes}'),
                                    onPressed: !snapshot.hasData
                                        ? null
                                        : () async {
                                            try {
                                              await widget.backend!.vote(
                                                issue.id!,
                                                !snapshot.data!,
                                              );
                                            } catch (_) {
                                              if (context.mounted) {
                                                ScaffoldMessenger.of(
                                                  context,
                                                ).showSnackBar(
                                                  const SnackBar(
                                                    content: Text(
                                                      'Could not update your vote.',
                                                    ),
                                                  ),
                                                );
                                              }
                                            }
                                          },
                                  ),
                                )
                              else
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
                              if (widget.backend != null && issue.id != null)
                                TextButton.icon(
                                  style: TextButton.styleFrom(
                                    padding: EdgeInsets.zero,
                                  ),
                                  onPressed: () => openIssueComments(
                                    context,
                                    widget.backend!,
                                    issue.id!,
                                  ),
                                  icon: const Icon(
                                    Icons.chat_bubble_outline,
                                    size: 16,
                                  ),
                                  label: Text(
                                    '${issue.comments}',
                                    semanticsLabel:
                                        '${issue.comments} comments',
                                  ),
                                )
                              else ...[
                                Icon(
                                  Icons.chat_bubble_outline,
                                  size: 16,
                                  color: colors.onSurfaceVariant,
                                ),
                                Text('${issue.comments}'),
                              ],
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
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _showProfile ? 3 : 0,
        height: 64,
        backgroundColor: const Color(0xFFF1F2F7),
        onDestinationSelected: (index) {
          if (index == 0) {
            if (_showProfile) setState(() => _showProfile = false);
            return;
          }
          if (index == 1) {
            _reportIssue();
            return;
          }
          if (index == 2) {
            _openMyIssues();
            return;
          }
          if (!_showProfile) {
            setState(() {
              _profileOpened = true;
              _showProfile = true;
            });
          }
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
