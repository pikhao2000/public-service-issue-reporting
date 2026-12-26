import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

class AdminIssueActivity extends StatefulWidget {
  const AdminIssueActivity({super.key, required this.issueId});
  final String issueId;
  @override
  State<AdminIssueActivity> createState() => _AdminIssueActivityState();
}

class _AdminIssueActivityState extends State<AdminIssueActivity> {
  late final report = FirebaseFirestore.instance
      .collection('issues')
      .doc(widget.issueId);
  late final comments = report
      .collection('comments')
      .where('moderationStatus', isEqualTo: 'pending_review')
      .snapshots();
  late final emails = report
      .collection('emailLogs')
      .orderBy('attemptNo', descending: true)
      .snapshots();
  bool busy = false;

  Future<void> _call(String name, Map<String, dynamic> data) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      await FirebaseFunctions.instance.httpsCallable(name).call({
        'issueId': widget.issueId,
        ...data,
      });
    } on FirebaseFunctionsException catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.message ?? 'Action failed.')),
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      const SizedBox(height: 16),
      Text(
        'Email queue history',
        style: Theme.of(context).textTheme.titleMedium,
      ),
      StreamBuilder(
        stream: emails,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const Text('Could not load delivery history.');
          }
          return Column(
            children: [
              for (final doc in snapshot.data?.docs ?? [])
                ListTile(
                  title: Text('${doc.get("recipientEmail")}'),
                  subtitle: Text(
                    'Attempt ${doc.get("attemptNo")} · ${doc.get("deliveryStatus")}',
                  ),
                  trailing:
                      doc.get('deliveryStatus') == 'failed' &&
                          doc.id == snapshot.data?.docs.first.id
                      ? TextButton(
                          onPressed: busy
                              ? null
                              : () => _call('queueEmailRetry', {
                                  'attemptId': doc.id,
                                }),
                          child: const Text('Retry'),
                        )
                      : null,
                ),
            ],
          );
        },
      ),
      Text(
        'Comments awaiting review',
        style: Theme.of(context).textTheme.titleMedium,
      ),
      StreamBuilder(
        stream: comments,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const Text('Could not load pending comments.');
          }
          return Column(
            children: [
              for (final doc in snapshot.data?.docs ?? [])
                ListTile(
                  title: Text(doc.get('content')),
                  subtitle: Wrap(
                    children: [
                      TextButton(
                        onPressed: busy
                            ? null
                            : () => _call('moderateComment', {
                                'commentId': doc.id,
                                'expectedStatus': 'pending_review',
                                'status': 'approved',
                              }),
                        child: const Text('Approve'),
                      ),
                      TextButton(
                        onPressed: busy
                            ? null
                            : () async {
                                String reason = '';
                                final confirmed = await showDialog<bool>(
                                  context: context,
                                  builder: (ctx) => AlertDialog(
                                    title: const Text('Remove comment'),
                                    content: TextField(
                                      onChanged: (v) => reason = v,
                                      decoration: const InputDecoration(
                                        labelText: 'Reason',
                                      ),
                                    ),
                                    actions: [
                                      TextButton(
                                        onPressed: () =>
                                            Navigator.pop(ctx, false),
                                        child: const Text('Cancel'),
                                      ),
                                      TextButton(
                                        onPressed: () =>
                                            Navigator.pop(ctx, true),
                                        child: const Text('Remove'),
                                      ),
                                    ],
                                  ),
                                );
                                if (mounted && confirmed == true) {
                                  await _call('moderateComment', {
                                    'commentId': doc.id,
                                    'expectedStatus': 'pending_review',
                                    'status': 'removed',
                                    'reason': reason.trim(),
                                  });
                                }
                              },
                        child: const Text('Remove'),
                      ),
                    ],
                  ),
                ),
            ],
          );
        },
      ),
    ],
  );
}
