import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

import '../models/issue.dart';
import '../models/issue_comment.dart';
import '../services/firebase_backend.dart';

void openIssueComments(
  BuildContext context,
  FirebaseBackend backend,
  String id,
) {
  Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => CommentsPage(issueId: id, backend: backend),
    ),
  );
}

class IssueCommentsLink extends StatefulWidget {
  const IssueCommentsLink({
    super.key,
    required this.backend,
    required this.issueId,
  });
  final FirebaseBackend backend;
  final String issueId;

  @override
  State<IssueCommentsLink> createState() => _IssueCommentsLinkState();
}

class _IssueCommentsLinkState extends State<IssueCommentsLink> {
  late final _report = widget.backend.watchCommentIssue(widget.issueId);

  @override
  Widget build(BuildContext context) => StreamBuilder<Issue?>(
    stream: _report,
    builder: (context, snapshot) {
      final issue = snapshot.data;
      if (snapshot.hasError || issue == null) return const SizedBox.shrink();
      return ListTile(
        contentPadding: EdgeInsets.zero,
        leading: const Icon(Icons.chat_bubble_outline),
        title: Text('Comments (${issue.comments})'),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => openIssueComments(context, widget.backend, widget.issueId),
      );
    },
  );
}

class CommentsPage extends StatefulWidget {
  const CommentsPage({super.key, required this.issueId, required this.backend});
  final String issueId;
  final FirebaseBackend backend;

  @override
  State<CommentsPage> createState() => _CommentsPageState();
}

class _CommentsPageState extends State<CommentsPage> {
  static const _maxLength = 2000;
  final _input = TextEditingController();
  final _edgeWhitespace = RegExp(r'^[\s\u0085]+|[\s\u0085]+$');
  late final String? _uid = widget.backend.commentUserId;
  late Stream<bool> _access;
  late Stream<Issue?> _issue;
  late Stream<List<IssueComment>> _publicComments;
  late Stream<List<IssueComment>> _pendingComments;
  int _connection = 0;
  String? _submissionId;
  String? _postMessage;
  bool _postFailed = false;
  bool _posting = false;
  bool _deleting = false;

  String get _content => _input.text.replaceAll(_edgeWhitespace, '');

  @override
  void initState() {
    super.initState();
    _connect();
  }

  void _connect() {
    final uid = _uid;
    if (uid == null) return;
    _access = widget.backend.watchCommentAccess(uid);
    _issue = widget.backend.watchCommentIssue(widget.issueId);
    _publicComments = widget.backend.watchComments(widget.issueId);
    _pendingComments = widget.backend.watchComments(
      widget.issueId,
      pendingBy: uid,
    );
  }

  void _notify(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _post() async {
    final content = _content;
    if (_posting ||
        content.isEmpty ||
        content.length > _maxLength ||
        widget.backend.commentUserId != _uid) {
      return;
    }
    final id = _submissionId ?? widget.backend.newCommentId(widget.issueId);
    setState(() {
      _posting = true;
      _submissionId = id;
      _postMessage = null;
    });
    try {
      await widget.backend.addComment(widget.issueId, id, content);
      if (!mounted) return;
      _input.clear();
      _submissionId = null;
      _postMessage = 'Comment submitted for review.';
      _postFailed = false;
    } on FirebaseFunctionsException catch (error) {
      if (!mounted) return;
      if (error.code == 'invalid-argument') _submissionId = null;
      _postFailed = true;
      _postMessage = switch (error.code) {
        'invalid-argument' =>
          error.message ?? 'Check your comment and try again.',
        'not-found' =>
          'The report or commenting service is unavailable. Your comment is still here.',
        'permission-denied' || 'unauthenticated' =>
          'This account cannot post a comment right now. Your text is still here.',
        _ => 'Could not confirm submission. Retry to send the same comment.',
      };
    } catch (_) {
      if (mounted) {
        _postFailed = true;
        _postMessage =
            'Could not confirm submission. Retry to send the same comment.';
      }
    } finally {
      if (mounted) setState(() => _posting = false);
    }
  }

  Future<void> _delete(IssueComment comment) async {
    if (_deleting ||
        comment.authorId != _uid ||
        widget.backend.commentUserId != _uid) {
      return;
    }
    _deleting = true;
    try {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Delete Comment?'),
          content: const Text(
            'Are you sure you want to delete this comment? This action cannot be undone.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: Theme.of(context).colorScheme.error,
                foregroundColor: Theme.of(context).colorScheme.onError,
              ),
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Delete'),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
      await widget.backend.deleteComment(widget.issueId, comment.id);
      if (mounted) _notify('Comment deleted.');
    } catch (_) {
      if (mounted) {
        _notify(
          'Could not confirm deletion. Check the connection and try again.',
        );
      }
    } finally {
      _deleting = false;
    }
  }

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Comments')),
    body: _uid == null
        ? _notice('Sign in to view comments.')
        : StreamBuilder<bool>(
            key: ValueKey(_connection),
            stream: _access,
            builder: (context, access) {
              if (access.hasError) return _loadError(access.error);
              if (!access.hasData) return _loading();
              if (access.data != true) {
                return _notice('An active citizen account is required.');
              }
              return StreamBuilder<Issue?>(
                stream: _issue,
                builder: (context, issue) {
                  if (issue.hasError) return _loadError(issue.error);
                  if (issue.connectionState == ConnectionState.waiting) {
                    return _loading();
                  }
                  final report = issue.data;
                  if (report == null) {
                    return _notice(
                      'This report is no longer available for comments.',
                    );
                  }
                  return _thread(report);
                },
              );
            },
          ),
  );

  Widget _loading() => const Center(child: CircularProgressIndicator());

  Widget _loadError(Object? error) {
    if (error is FirebaseException && error.code == 'permission-denied') {
      return _notice(
        'This report is unavailable or you no longer have access.',
      );
    }
    return _notice(
      'Could not load comments. Check your connection.',
      retry: true,
    );
  }

  Widget _notice(String message, {bool retry = false}) => Center(
    child: Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(message, textAlign: TextAlign.center),
          if (retry)
            TextButton(
              onPressed: () => setState(() {
                _connection++;
                _connect();
              }),
              child: const Text('Retry'),
            ),
        ],
      ),
    ),
  );

  Widget _thread(Issue issue) => StreamBuilder<List<IssueComment>>(
    stream: _publicComments,
    builder: (context, public) {
      if (public.hasError) return _loadError(public.error);
      if (!public.hasData) return _loading();
      return StreamBuilder<List<IssueComment>>(
        stream: _pendingComments,
        builder: (context, own) {
          if (own.hasError) return _loadError(own.error);
          if (!own.hasData) return _loading();
          final commentsById = {
            for (final comment in own.data!) comment.id: comment,
            for (final comment in public.data!) comment.id: comment,
          };
          final comments = commentsById.values.toList()
            ..sort((first, second) {
              final order = (first.createdAt?.millisecondsSinceEpoch ?? 0)
                  .compareTo(second.createdAt?.millisecondsSinceEpoch ?? 0);
              return order == 0 ? first.id.compareTo(second.id) : order;
            });
          return Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 600),
              child: Column(
                children: [
                  Expanded(
                    child: ListView.builder(
                      padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
                      itemCount: comments.isEmpty ? 2 : comments.length + 1,
                      itemBuilder: (context, index) {
                        if (index == 0) return _summary(issue);
                        if (comments.isEmpty) {
                          return const Padding(
                            padding: EdgeInsets.all(20),
                            child: Center(child: Text('No comments yet.')),
                          );
                        }
                        return _commentCard(comments[index - 1]);
                      },
                    ),
                  ),
                  _composer(),
                ],
              ),
            ),
          );
        },
      );
    },
  );

  Widget _summary(Issue issue) {
    final theme = Theme.of(context);
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Text(issue.title, style: theme.textTheme.titleSmall),
                ),
                const SizedBox(width: 8),
                _badge(issue.status.label),
              ],
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                _badge(issue.category),
                Text(issue.area, style: theme.textTheme.bodySmall),
              ],
            ),
            const Divider(),
            Row(
              children: [
                const Icon(Icons.chat_bubble_outline, size: 16),
                const SizedBox(width: 6),
                Text(
                  '${issue.comments} ${issue.comments == 1 ? 'comment' : 'comments'}',
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _badge(String text) {
    final colors = Theme.of(context).colorScheme;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: colors.primaryContainer,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        child: Text(
          text,
          style: TextStyle(fontSize: 12, color: colors.onPrimaryContainer),
        ),
      ),
    );
  }

  Widget _commentCard(IssueComment comment) {
    final theme = Theme.of(context);
    final mine = comment.authorId == _uid;
    final local = comment.createdAt?.toLocal();
    final dates = MaterialLocalizations.of(context);
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const CircleAvatar(
                  radius: 16,
                  child: Icon(Icons.person_outline, size: 18),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 6,
                        runSpacing: 3,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            comment.authorName,
                            style: theme.textTheme.titleSmall,
                          ),
                          if (mine) _badge('You'),
                        ],
                      ),
                      Text(
                        [
                          if (local != null)
                            '${dates.formatCompactDate(local)} · ${dates.formatTimeOfDay(TimeOfDay.fromDateTime(local))}',
                          if (comment.pending) 'Awaiting review',
                        ].join(' · '),
                        style: theme.textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                if (mine)
                  PopupMenuButton<String>(
                    tooltip: 'Comment options',
                    onSelected: (_) => _delete(comment),
                    itemBuilder: (_) => const [
                      PopupMenuItem(value: 'delete', child: Text('Delete')),
                    ],
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Text(comment.content),
          ],
        ),
      ),
    );
  }

  Widget _composer() {
    final colors = Theme.of(context).colorScheme;
    return SafeArea(
      top: false,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: colors.surface,
          border: Border(top: BorderSide(color: colors.outlineVariant)),
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (_content.length > _maxLength)
                Text(
                  'Use 2,000 characters or fewer.',
                  style: TextStyle(color: colors.error),
                )
              else if (_postMessage != null)
                Semantics(
                  liveRegion: true,
                  child: Text(
                    _postMessage!,
                    style: TextStyle(
                      color: _postFailed
                          ? colors.error
                          : colors.onSurfaceVariant,
                    ),
                  ),
                ),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _input,
                      readOnly: _submissionId != null,
                      minLines: 1,
                      maxLines: 3,
                      onChanged: (_) => setState(() => _postMessage = null),
                      decoration: const InputDecoration(
                        hintText: 'Write a comment…',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: _submissionId == null
                        ? 'Send comment'
                        : 'Retry comment',
                    onPressed:
                        _posting ||
                            _content.isEmpty ||
                            _content.length > _maxLength
                        ? null
                        : _post,
                    icon: _posting
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Icon(
                            _submissionId == null
                                ? Icons.send_outlined
                                : Icons.refresh,
                          ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
