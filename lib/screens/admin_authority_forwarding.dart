import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

class AdminAuthorityForwarding extends StatefulWidget {
  const AdminAuthorityForwarding({
    super.key,
    required this.issueId,
    required this.authority,
    this.load,
    this.forward,
  });

  final String issueId;
  final String authority;
  final Future<Map<String, dynamic>> Function(String issueId)? load;
  final Future<void> Function(Map<String, dynamic> request)? forward;

  @override
  State<AdminAuthorityForwarding> createState() =>
      _AdminAuthorityForwardingState();
}

class _AdminAuthorityForwardingState extends State<AdminAuthorityForwarding> {
  Map<String, dynamic>? _details;
  String? _reviewedToken;
  String? _error;
  bool _busy = false;
  bool _sendUnconfirmed = false;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  Future<void> _refresh({String? notice}) async {
    setState(() {
      _busy = true;
      _reviewedToken = null;
      _error = null;
    });
    try {
      final result = await (widget.load ?? _load)(widget.issueId);
      if (!mounted) return;
      setState(() {
        _details = result;
        _error = notice;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _details = null;
        _error =
            notice ?? 'Forwarding details are unavailable. Try refreshing.';
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<Map<String, dynamic>> _load(String issueId) async {
    final result = await FirebaseFunctions.instance
        .httpsCallable('previewComplaintEmail')
        .call({'issueId': issueId});
    return Map<String, dynamic>.from(result.data as Map);
  }

  Future<void> _forward(Map<String, dynamic> request) async {
    await FirebaseFunctions.instance
        .httpsCallable('sendComplaintEmail')
        .call(request);
  }

  Future<void> _showPreview({required bool confirm}) async {
    final details = _details!;
    final mail = details['message'] as Map;
    final approved = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(confirm ? 'Forward complaint?' : 'Email preview'),
        content: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (mail['from'] != null) Text('From ${mail['from']}'),
              Text('To ${(mail['to'] as List).single}'),
              const SizedBox(height: 8),
              Text(
                mail['subject'] as String,
                style: Theme.of(context).textTheme.titleSmall,
              ),
              const SizedBox(height: 12),
              SelectableText(mail['text'] as String),
              if (confirm) ...[
                const SizedBox(height: 12),
                const Text(
                  'Confirm that the recipient and complaint details are correct.',
                ),
              ],
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, !confirm),
            child: Text(confirm ? 'Cancel' : 'Done'),
          ),
          if (confirm)
            FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size(0, 46)),
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Confirm forwarding'),
            ),
        ],
      ),
    );
    if (!mounted || approved != true) return;
    if (!confirm) {
      setState(() => _reviewedToken = details['approvalToken'] as String?);
      return;
    }

    setState(() => _busy = true);
    String? notice;
    try {
      await (widget.forward ?? _forward)({
        'issueId': widget.issueId,
        'authorityId': details['authorityId'],
        'mode': 'complaint',
        'confirmSend': true,
        'approvalToken': details['approvalToken'],
      });
    } on FirebaseFunctionsException catch (error) {
      if (error.code == 'failed-precondition') {
        notice =
            error.message ??
            'The email details changed. Review the current preview.';
      } else if (error.code == 'permission-denied' ||
          error.code == 'unauthenticated') {
        notice = 'An active Admin session is required.';
      } else {
        _sendUnconfirmed = true;
      }
    } catch (_) {
      _sendUnconfirmed = true;
    }
    if (mounted) {
      await _refresh(
        notice: _sendUnconfirmed
            ? 'The request outcome could not be confirmed. Check the delivery status before taking further action.'
            : notice,
      );
    }
  }

  String _statusLabel(Object? status) => switch (status) {
    'awaiting_approval' => 'Awaiting Admin approval',
    'sending' => 'Sending',
    'accepted' => 'Accepted by email provider',
    'delivered' => 'Delivered to recipient mail server',
    'delayed' => 'Delivery delayed',
    'bounced' => 'Bounced',
    'failed' => 'Failed',
    'uncertain' => 'Delivery uncertain',
    'held' => 'Held',
    'not_forwarded' => 'Not forwarded',
    _ => _busy ? 'Loading forwarding status…' : 'Status unavailable',
  };

  String? _timeLabel(BuildContext context, Object? value) {
    if (value is! String) return null;
    final time = DateTime.tryParse(value)?.toLocal();
    if (time == null) return null;
    final date = MaterialLocalizations.of(context);
    return '${date.formatMediumDate(time)} '
        '${date.formatTimeOfDay(TimeOfDay.fromDateTime(time))}';
  }

  Widget _attempt(BuildContext context, Map attempt) {
    final approval = _timeLabel(context, attempt['approvedAt']);
    final started = _timeLabel(context, attempt['attemptedAt']);
    final accepted = _timeLabel(context, attempt['acceptedAt']);
    final delivered = _timeLabel(context, attempt['deliveredAt']);
    final outcome = _timeLabel(context, attempt['outcomeAt']);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '${attempt['label']} · ${_statusLabel(attempt['status'])}',
            style: Theme.of(context).textTheme.titleSmall,
          ),
          if (attempt['authority'] != null) Text('${attempt['authority']}'),
          Text(
            attempt['recipient'] == null
                ? 'Historical recipient unavailable'
                : 'Recipient · ${attempt['recipient']}',
          ),
          if (approval != null) Text('Approved · $approval'),
          if (started != null) Text('Attempted · $started'),
          if (accepted != null) Text('Provider accepted · $accepted'),
          if (delivered != null) Text('Delivered to mail server · $delivered'),
          if (outcome != null &&
              delivered == null &&
              attempt['status'] != 'accepted')
            Text('Outcome recorded · $outcome'),
          if (attempt['reason'] != null) Text('${attempt['reason']}'),
          if (attempt['providerMessageId'] != null)
            SelectableText('Provider ID · ${attempt['providerMessageId']}'),
          for (final event
              in (attempt['events'] as List? ?? const []).whereType<Map>())
            if (event['occurredAt'] != attempt['deliveredAt'] &&
                event['occurredAt'] != attempt['outcomeAt'])
              if (_timeLabel(context, event['occurredAt']) case final time?)
                Text('${_statusLabel(event['status'])} · $time'),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final details = _details;
    final status = details?['status'];
    final token = details?['approvalToken'];
    final attemptedAt = _timeLabel(context, details?['attemptedAt']);
    final history = (details?['history'] as List? ?? const []).whereType<Map>();
    final statusText = _statusLabel(status);
    final statusNote = switch (status) {
      'accepted' => 'Inbox delivery has not been confirmed.',
      'delivered' =>
        'Resend confirmed delivery to the receiving mail server. Complaint status is tracked separately.',
      'delayed' => 'The receiving mail server temporarily deferred the email.',
      'bounced' =>
        details?['reason'] as String? ??
            'The receiving mail server rejected the email.',
      'failed' =>
        details?['reason'] as String? ??
            'This attempt failed. Review the delivery audit before taking further action.',
      'uncertain' =>
        'The previous attempt may have reached the provider. No automatic resend is available.',
      'sending' => 'Refresh to check the outcome of the current attempt.',
      _ => details?['reason'] as String?,
    };
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Authority Forwarding',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
                IconButton(
                  tooltip: 'Refresh forwarding status',
                  onPressed: _busy ? null : () => _refresh(),
                  icon: const Icon(Icons.refresh),
                ),
              ],
            ),
            Text(
              (details?['authorityName'] as String?)?.isNotEmpty == true
                  ? details!['authorityName'] as String
                  : widget.authority,
            ),
            Text(
              details?['recipient'] == null
                  ? 'Verified complaint email unavailable'
                  : 'Verified complaint email · ${details!['recipient']}',
            ),
            const SizedBox(height: 8),
            Text(statusText, style: Theme.of(context).textTheme.titleSmall),
            if (attemptedAt != null) Text('Attempt · $attemptedAt'),
            if (statusNote != null) Text(statusNote),
            if (_error != null) Text(_error!),
            if (history.isNotEmpty)
              ExpansionTile(
                tilePadding: EdgeInsets.zero,
                childrenPadding: EdgeInsets.zero,
                expandedCrossAxisAlignment: CrossAxisAlignment.start,
                title: const Text('Delivery history'),
                children: [
                  for (final attempt in history) _attempt(context, attempt),
                ],
              ),
            if (_busy)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: LinearProgressIndicator(),
              ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                OutlinedButton(
                  onPressed: _busy || details?['message'] == null
                      ? null
                      : () => _showPreview(confirm: false),
                  child: const Text('Preview Email'),
                ),
                FilledButton(
                  style: FilledButton.styleFrom(minimumSize: const Size(0, 46)),
                  onPressed:
                      _busy ||
                          _sendUnconfirmed ||
                          token == null ||
                          token != _reviewedToken
                      ? null
                      : () => _showPreview(confirm: true),
                  child: const Text('Forward Complaint'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
