import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/issue.dart';
import '../services/firebase_backend.dart';
import 'edit_profile_page.dart';

class ProfilePage extends StatefulWidget {
  const ProfilePage({
    super.key,
    required this.backend,
    required this.onMyIssues,
    required this.onSignOut,
  });

  final FirebaseBackend? backend;
  final VoidCallback onMyIssues;
  final Future<void> Function()? onSignOut;

  @override
  State<ProfilePage> createState() => _ProfilePageState();
}

class _ProfilePageState extends State<ProfilePage> {
  static const _releaseChannel = MethodChannel(
    'com.example.issue_report/release',
  );
  late final _installedRelease = _readInstalledRelease();
  late final _user = widget.backend?.auth.currentUser;
  late final _profileRef = _user == null
      ? null
      : FirebaseFirestore.instance.collection('users').doc(_user.uid);
  late final _profile = _profileRef?.snapshots();
  late final _reports = _user == null
      ? null
      : widget.backend?.citizenIssues(mine: true);
  bool _signingOut = false;

  bool _openingEditor = false;
  bool _checkingUpdate = false;

  Future<({String label, bool testerUpdates})?> _readInstalledRelease() async {
    try {
      final release = await _releaseChannel.invokeMapMethod<String, Object?>(
        'installedRelease',
      );
      final version = _nonEmpty(release?['version']);
      final build = release?['build'];
      if (version == null || build is! int) return null;
      return (
        label: 'Version $version ($build)',
        testerUpdates:
            release?['testerUpdates'] == true &&
            !const bool.fromEnvironment('LOCAL_FIREBASE'),
      );
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }

  Future<void> _checkForTesterUpdate() async {
    if (_checkingUpdate) return;
    setState(() => _checkingUpdate = true);
    String? message;
    try {
      final status = await _releaseChannel
          .invokeMethod<String>('checkForTesterUpdate')
          .timeout(const Duration(seconds: 30));
      message = switch (status) {
        'finished' || 'cancelled' => null,
        'busy' => 'An update check is already in progress.',
        _ => 'Could not check for updates. Try again when connected.',
      };
    } on TimeoutException {
      message = 'The update check is taking longer than expected.';
    } on PlatformException {
      message = 'Could not check for updates. Try again when connected.';
    } on MissingPluginException {
      message = 'Update checks are unavailable in this build.';
    } finally {
      if (mounted) setState(() => _checkingUpdate = false);
    }
    if (mounted && message != null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    }
  }

  Future<void> _editProfile() async {
    if (_user == null || _openingEditor) return;
    setState(() => _openingEditor = true);
    try {
      final profile = await _profileRef!.get();
      if (!mounted) return;
      if (!profile.exists) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Your profile is unavailable. Sign in again and retry.',
            ),
          ),
        );
        return;
      }
      final saved = await Navigator.of(context).push<bool>(
        MaterialPageRoute(
          builder: (_) => EditProfilePage(
            user: _user,
            name: _nonEmpty(profile.data()?['displayName']) ?? '',
          ),
        ),
      );
      if (mounted && saved == true) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('Profile updated.')));
      }
    } on FirebaseException {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not open your profile. Please try again.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _openingEditor = false);
    }
  }

  Future<void> _logout() async {
    final signOut = widget.onSignOut;
    if (signOut == null || _signingOut) return;
    setState(() => _signingOut = true);
    try {
      await signOut();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Sign out failed. Try again.')),
        );
      }
    } finally {
      if (mounted) setState(() => _signingOut = false);
    }
  }

  String? _nonEmpty(Object? value) =>
      value is String && value.trim().isNotEmpty ? value.trim() : null;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 600),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            StreamBuilder(
              stream: _profile,
              builder: (context, snapshot) {
                final profile = snapshot.data?.data();
                final name =
                    _nonEmpty(profile?['displayName']) ??
                    _nonEmpty(_user?.displayName);
                final email =
                    _nonEmpty(_user?.email) ?? _nonEmpty(profile?['email']);
                final photo = _nonEmpty(_user?.photoURL);
                return Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      children: [
                        Row(
                          children: [
                            CircleAvatar(
                              radius: 28,
                              foregroundColor: theme.colorScheme.primary,
                              backgroundColor:
                                  theme.colorScheme.primaryContainer,
                              foregroundImage: photo == null
                                  ? null
                                  : NetworkImage(photo),
                              child: const Icon(Icons.person_outline, size: 28),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 4,
                                    crossAxisAlignment:
                                        WrapCrossAlignment.center,
                                    children: [
                                      Text(
                                        name ??
                                            (snapshot.connectionState ==
                                                    ConnectionState.waiting
                                                ? 'Loading profile…'
                                                : 'Name not provided'),
                                        style: theme.textTheme.titleMedium,
                                      ),
                                      DecoratedBox(
                                        decoration: BoxDecoration(
                                          color: theme
                                              .colorScheme
                                              .primaryContainer,
                                          borderRadius: BorderRadius.circular(
                                            20,
                                          ),
                                        ),
                                        child: Padding(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 8,
                                            vertical: 2,
                                          ),
                                          child: Text(
                                            'Citizen',
                                            style: theme.textTheme.labelSmall
                                                ?.copyWith(
                                                  color: theme
                                                      .colorScheme
                                                      .onPrimaryContainer,
                                                ),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  Text(
                                    email ?? 'Email unavailable',
                                    style: theme.textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        if (snapshot.hasError)
                          const Text(
                            'Could not load additional profile information.',
                          ),
                        const Divider(height: 24),
                        SizedBox(
                          width: double.infinity,
                          child: OutlinedButton.icon(
                            onPressed: _user == null || _openingEditor
                                ? null
                                : _editProfile,
                            icon: const Icon(Icons.edit_outlined),
                            label: const Text('Edit Profile'),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
            _heading('Reporting Statistics'),
            StreamBuilder<List<Issue>>(
              stream: _reports,
              builder: (context, snapshot) {
                final reports = snapshot.hasError ? null : snapshot.data;
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    IntrinsicHeight(
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          _count(
                            'Total Reports',
                            reports?.length,
                            Icons.description_outlined,
                            Colors.blue.shade700,
                          ),
                          _count(
                            'Pending Reports',
                            reports
                                ?.where((r) => r.status == IssueStatus.pending)
                                .length,
                            Icons.schedule,
                            Colors.deepOrange.shade700,
                          ),
                          _count(
                            'Resolved Reports',
                            reports
                                ?.where((r) => r.status == IssueStatus.resolved)
                                .length,
                            Icons.check_circle_outline,
                            Colors.green.shade700,
                          ),
                        ],
                      ),
                    ),
                    if (snapshot.hasError)
                      const Text('Could not load your report statistics.')
                    else if (_reports == null)
                      const Text('Statistics are available when signed in.')
                    else if (!snapshot.hasData)
                      const LinearProgressIndicator(),
                  ],
                );
              },
            ),
            _heading('Account Settings'),
            _menu([
              ListTile(
                dense: true,
                leading: const Icon(Icons.edit_outlined),
                title: const Text('Edit Personal Information'),
                trailing: const Icon(Icons.chevron_right),
                onTap: _user == null || _openingEditor ? null : _editProfile,
              ),
              _unavailable(Icons.lock_outline, 'Change Password'),
              ListTile(
                dense: true,
                leading: const Icon(Icons.assignment_outlined),
                title: const Text('My Issues'),
                trailing: const Icon(Icons.chevron_right),
                onTap: widget.onMyIssues,
              ),
              _unavailable(
                Icons.notifications_outlined,
                'Notification Settings',
              ),
            ]),
            _heading('Application Information'),
            _menu([
              _unavailable(Icons.info_outline, 'About the Application'),
              _unavailable(Icons.privacy_tip_outlined, 'Privacy Policy'),
              _unavailable(Icons.help_outline, 'Help and Support'),
            ]),
            const SizedBox(height: 16),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: theme.colorScheme.error,
                side: BorderSide(color: theme.colorScheme.error),
              ),
              onPressed: _signingOut || widget.onSignOut == null
                  ? null
                  : _logout,
              icon: const Icon(Icons.logout),
              label: Text(_signingOut ? 'Signing out…' : 'Logout'),
            ),
            FutureBuilder(
              future: _installedRelease,
              builder: (context, snapshot) {
                final release = snapshot.data;
                if (release == null) return const SizedBox.shrink();
                return Column(
                  children: [
                    const SizedBox(height: 8),
                    Text(
                      release.label,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                    if (release.testerUpdates)
                      TextButton(
                        onPressed: _checkingUpdate
                            ? null
                            : _checkForTesterUpdate,
                        child: Text(
                          _checkingUpdate
                              ? 'Checking for updates…'
                              : 'Check for tester updates',
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _heading(String title) => Padding(
    padding: const EdgeInsets.only(top: 16, bottom: 6),
    child: Text(title, style: Theme.of(context).textTheme.titleMedium),
  );

  Widget _menu(List<Widget> items) => Card(
    child: Column(
      children: [
        for (var index = 0; index < items.length; index++) ...[
          if (index > 0) const Divider(height: 1),
          items[index],
        ],
      ],
    ),
  );

  Widget _count(String label, int? count, IconData icon, Color color) =>
      Expanded(
        child: Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 12),
            child: Column(
              children: [
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: color.withValues(alpha: .12),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(6),
                    child: Icon(icon, color: color, size: 18),
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  count?.toString() ?? '—',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                Text(label, textAlign: TextAlign.center),
              ],
            ),
          ),
        ),
      );

  Widget _unavailable(IconData icon, String title) => ListTile(
    dense: true,
    leading: Icon(icon),
    title: Text(title),
    subtitle: const Text('Not yet available'),
    enabled: false,
  );
}
