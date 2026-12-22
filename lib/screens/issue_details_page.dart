import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:path_provider/path_provider.dart';
import 'package:video_player/video_player.dart';

import '../models/issue.dart';
import 'issue_activity.dart';

class _AttachmentDialog extends StatefulWidget {
  const _AttachmentDialog({
    required this.title,
    required this.storagePath,
    required this.mediaType,
  });

  final String title;
  final String storagePath;
  final String mediaType;

  @override
  State<_AttachmentDialog> createState() => _AttachmentDialogState();
}

class _AttachmentDialogState extends State<_AttachmentDialog> {
  static const _maximumBytes = 20 * 1024 * 1024;
  final _auth = FirebaseAuth.instance;
  StreamSubscription<User?>? _authChanges;
  ImageProvider? _image;
  VideoPlayerController? _video;
  Directory? _videoDirectory;
  String? _error;
  bool _sessionEnded = false;

  @override
  void initState() {
    super.initState();
    final uid = _auth.currentUser?.uid;
    if (uid == null) {
      _error = 'Sign in to view this attachment.';
      return;
    }
    _authChanges = _auth.authStateChanges().listen((user) {
      if (user?.uid != uid) _endSession();
    }, onError: (Object _) => _endSession());
    _load(uid);
  }

  void _endSession() {
    if (!mounted || _sessionEnded) return;
    _releaseMedia();
    setState(() {
      _sessionEnded = true;
      _error = 'Your sign-in session changed. Reopen the attachment.';
    });
  }

  bool _hasSession(String uid) {
    if (!mounted || _sessionEnded) return false;
    if (_auth.currentUser?.uid == uid) return true;
    _endSession();
    return false;
  }

  void _releaseMedia() {
    _image?.evict().ignore();
    _image = null;
    _disposeVideo(_video, _videoDirectory).ignore();
    _video = null;
    _videoDirectory = null;
  }

  Future<void> _disposeVideo(
    VideoPlayerController? player,
    Directory? directory,
  ) async {
    try {
      await player?.dispose();
    } finally {
      if (directory != null) await directory.delete(recursive: true);
    }
  }

  Future<void> _load(String uid) async {
    VideoPlayerController? player;
    Directory? directory;
    try {
      final isVideo = widget.mediaType == 'video';
      if (!isVideo && widget.mediaType != 'image') {
        setState(() => _error = 'This attachment type is unsupported.');
        return;
      }
      if (isVideo &&
          !kIsWeb &&
          defaultTargetPlatform != TargetPlatform.android &&
          defaultTargetPlatform != TargetPlatform.iOS &&
          defaultTargetPlatform != TargetPlatform.macOS) {
        setState(
          () =>
              _error = 'Private video playback is unavailable on this device.',
        );
        return;
      }
      final bytes = await FirebaseStorage.instance
          .ref(widget.storagePath)
          .getData(_maximumBytes)
          .timeout(const Duration(seconds: 30));
      if (!_hasSession(uid)) return;
      if (bytes == null || bytes.isEmpty) {
        setState(() => _error = 'This attachment is unavailable.');
        return;
      }
      if (isVideo) {
        if (kIsWeb) {
          player = VideoPlayerController.networkUrl(
            Uri.dataFromBytes(bytes, mimeType: 'video/mp4'),
          );
        } else {
          final cache = await getTemporaryDirectory();
          directory = await cache.createTemp('issue-attachment-');
          if (!_hasSession(uid)) return;
          final file = await File(
            '${directory.path}${Platform.pathSeparator}attachment.mp4',
          ).writeAsBytes(bytes);
          if (!_hasSession(uid)) return;
          player = VideoPlayerController.file(file);
        }
        await player.initialize().timeout(const Duration(seconds: 15));
        if (!_hasSession(uid)) return;
        setState(() {
          _video = player;
          _videoDirectory = directory;
        });
        player = null;
        directory = null;
        return;
      }
      setState(() {
        _image = ResizeImage(
          MemoryImage(bytes),
          width: 1600,
          height: 1600,
          policy: ResizeImagePolicy.fit,
          allowUpscaling: false,
        );
      });
    } catch (error) {
      if (!_hasSession(uid)) return;
      final message = switch (error) {
        FirebaseException(code: 'unauthenticated') =>
          'Sign in again to view this attachment.',
        FirebaseException(code: 'unauthorized') =>
          'You do not have access to this attachment.',
        FirebaseException(code: 'object-not-found') =>
          'This attachment is no longer available.',
        _ => 'Could not load this attachment. Close the viewer and try again.',
      };
      setState(() => _error = message);
    } finally {
      _disposeVideo(player, directory).ignore();
    }
  }

  @override
  void dispose() {
    _authChanges?.cancel().ignore();
    _releaseMedia();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final image = _image;
    final video = _video;
    final error = _error;
    return AlertDialog(
      title: Text(widget.title),
      content: SizedBox(
        width: 460,
        height: 320,
        child: Center(
          child: error != null
              ? Text(error)
              : video != null
              ? ValueListenableBuilder<VideoPlayerValue>(
                  valueListenable: video,
                  builder: (context, value, _) {
                    if (value.hasError) {
                      return const Text('This video could not be played.');
                    }
                    return Column(
                      children: [
                        Expanded(
                          child: Center(
                            child: AspectRatio(
                              aspectRatio: value.aspectRatio,
                              child: VideoPlayer(video),
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: value.isPlaying
                              ? 'Pause video'
                              : 'Play video',
                          icon: Icon(
                            value.isPlaying ? Icons.pause : Icons.play_arrow,
                          ),
                          onPressed: () async {
                            try {
                              if (value.isPlaying) {
                                await video.pause();
                              } else {
                                if (value.isCompleted) {
                                  await video.seekTo(Duration.zero);
                                }
                                await video.play();
                              }
                            } catch (_) {
                              if (mounted && !_sessionEnded) {
                                _releaseMedia();
                                setState(
                                  () => _error =
                                      'This video could not be played.',
                                );
                              }
                            }
                          },
                        ),
                      ],
                    );
                  },
                )
              : image == null
              ? const CircularProgressIndicator()
              : Image(
                  image: image,
                  fit: BoxFit.contain,
                  errorBuilder: (context, error, stackTrace) => const Text(
                    'This file could not be displayed as an image.',
                  ),
                ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
      ],
    );
  }
}

class IssueAttachments extends StatelessWidget {
  const IssueAttachments({
    super.key,
    required this.issueId,
    this.showCount = false,
  });

  final String issueId;
  final bool showCount;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance
          .collection('issues')
          .doc(issueId)
          .collection('attachments')
          .snapshots(),
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return const Text('Could not load attachments.');
        }
        if (!snapshot.hasData) {
          return const LinearProgressIndicator();
        }
        final attachments = snapshot.data!.docs;
        if (attachments.isEmpty) {
          return Text(
            showCount
                ? 'No attachments for this report (0).'
                : 'No attachments for this report.',
          );
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (showCount) Text('${attachments.length} attachments'),
            for (final attachment in attachments) _tile(context, attachment),
          ],
        );
      },
    );
  }

  Widget _tile(
    BuildContext context,
    QueryDocumentSnapshot<Map<String, dynamic>> attachment,
  ) {
    final data = attachment.data();
    final name = data['displayName'];
    final title = name is String && name.isNotEmpty ? name : 'Attachment';
    final mediaType = data['mediaType'];
    final path = 'issueMedia/$issueId/${attachment.id}';
    final available =
        data['storagePath'] == path &&
        (mediaType == 'image' || mediaType == 'video');
    final isVideo = mediaType == 'video';
    return Card(
      child: ListTile(
        title: Text(title),
        subtitle: !available
            ? const Text('Attachment unavailable.')
            : showCount
            ? Text(isVideo ? 'Play video' : 'View image')
            : null,
        leading: Icon(
          showCount && available
              ? (isVideo ? Icons.videocam_outlined : Icons.image_outlined)
              : Icons.attachment,
        ),
        trailing: available ? const Icon(Icons.visibility_outlined) : null,
        onTap: available
            ? () => showDialog<void>(
                context: context,
                builder: (_) => _AttachmentDialog(
                  title: title,
                  storagePath: path,
                  mediaType: isVideo ? 'video' : 'image',
                ),
              )
            : null,
      ),
    );
  }
}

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
                IssueAttachments(issueId: issue.id!),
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
