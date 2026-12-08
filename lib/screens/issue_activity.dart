import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

class IssueActivity extends StatefulWidget {
  const IssueActivity({super.key, required this.issueId});
  final String issueId;

  @override
  State<IssueActivity> createState() => _IssueActivityState();
}

class _IssueActivityState extends State<IssueActivity> {
  late final _report = FirebaseFirestore.instance
      .collection('issues')
      .doc(widget.issueId);
  late final _history = _report
      .collection('statusLogs')
      .orderBy('updatedAt')
      .snapshots();
  late final _comments = _report
      .collection('comments')
      .where('moderationStatus', whereIn: ['visible', 'approved'])
      .snapshots();
  final _input = TextEditingController();
  String? _draftId;
  bool _busy = false;

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _post() async {
    final content = _input.text.trim();
    if (content.isEmpty || _busy) return;
    _draftId ??= _report.collection('comments').doc().id;
    setState(() => _busy = true);
    try {
      await FirebaseFunctions.instance.httpsCallable('addIssueComment').call({
        'issueId': widget.issueId,
        'commentId': _draftId,
        'content': content,
      });
      if (!mounted) return;
      _input.clear();
      _draftId = null;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Comment submitted for review.')),
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Could not submit comment.')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      StreamBuilder(
        stream: _history,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const Text('Could not load status history.');
          }
          if (!snapshot.hasData) return const LinearProgressIndicator();
          return Column(
            children: [
              for (final doc in snapshot.data!.docs)
                ListTile(
                  title: Text(
                    (doc.data()['newStatus'] as String).replaceAll('_', ' '),
                  ),
                  subtitle: Text(
                    [
                      if (doc.data()['updatedAt'] case final Timestamp time)
                        MaterialLocalizations.of(
                          context,
                        ).formatMediumDate(time.toDate().toLocal()),
                      if (doc.data()['remarks'] case final String remarks
                          when remarks.isNotEmpty)
                        remarks,
                    ].join('\n'),
                  ),
                ),
            ],
          );
        },
      ),
      Text('Comments', style: Theme.of(context).textTheme.titleMedium),
      StreamBuilder(
        stream: _comments,
        builder: (context, snapshot) {
          if (snapshot.hasError) return const Text('Could not load comments.');
          if (!snapshot.hasData) return const LinearProgressIndicator();
          return Column(
            children: [
              for (final doc in snapshot.data!.docs)
                ListTile(title: Text(doc.data()['content'] as String)),
            ],
          );
        },
      ),
      TextField(
        controller: _input,
        enabled: !_busy,
        maxLength: 2000,
        onChanged: (_) => _draftId = null,
        decoration: const InputDecoration(labelText: 'Add a comment'),
      ),
      OutlinedButton(
        onPressed: _busy ? null : _post,
        child: const Text('Submit comment'),
      ),
    ],
  );
}
