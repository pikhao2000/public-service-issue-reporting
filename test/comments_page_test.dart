import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:issue_report/models/issue.dart';
import 'package:issue_report/models/issue_comment.dart';
import 'package:issue_report/screens/home_page.dart';
import 'package:issue_report/screens/issue_activity.dart';
import 'package:issue_report/services/firebase_backend.dart';

const _report = Issue(
  id: 'synthetic-issue',
  title: 'Synthetic streetlight fixture',
  area: 'Fixture Street',
  category: 'Infrastructure',
  description: 'Synthetic fixture only.',
  status: IssueStatus.inProgress,
  comments: 2,
);
const _mine = IssueComment(
  id: 'my-comment',
  authorId: 'citizen-a',
  authorName: 'Synthetic A',
  content: 'My approved comment',
  createdAt: null,
  pending: false,
);
const _other = IssueComment(
  id: 'other-comment',
  authorId: 'citizen-b',
  authorName: 'Synthetic B',
  content: 'Another citizen comment',
  createdAt: null,
  pending: false,
);

class _CommentsBackend extends Fake implements FirebaseBackend {
  final reportChanges = StreamController<Issue?>.broadcast();
  final publicChanges = StreamController<List<IssueComment>>.broadcast();
  final ownChanges = StreamController<List<IssueComment>>.broadcast();
  final sent = <(String, String)>[];
  final deleted = <String>[];
  bool failOnce = false;
  bool initiallyOffline = false;
  List<IssueComment> public = [_mine, _other];
  List<IssueComment> own = [];

  @override
  String? get commentUserId => 'citizen-a';
  @override
  Stream<bool> watchCommentAccess(String uid) => Stream.value(true);
  @override
  Stream<Issue?> watchCommentIssue(String issueId) async* {
    if (initiallyOffline) {
      throw FirebaseException(plugin: 'cloud_firestore', code: 'unavailable');
    }
    yield _report;
    yield* reportChanges.stream;
  }

  @override
  Stream<List<IssueComment>> watchComments(
    String issueId, {
    String? pendingBy,
  }) async* {
    if (pendingBy == null) {
      yield public;
      yield* publicChanges.stream;
    } else {
      yield own;
      yield* ownChanges.stream;
    }
  }

  @override
  Stream<List<Issue>> citizenIssues({required bool mine}) =>
      Stream.value([_report]);
  @override
  Stream<bool> watchVote(String issueId) => Stream.value(false);
  @override
  String newCommentId(String issueId) => 'draft-${sent.length}';

  @override
  Future<void> addComment(String issueId, String id, String content) async {
    sent.add((id, content));
    if (own.every((comment) => comment.id != id)) {
      own.add(
        IssueComment(
          id: id,
          authorId: commentUserId!,
          authorName: 'Synthetic A',
          content: content,
          createdAt: null,
          pending: true,
        ),
      );
      ownChanges.add([...own]);
    }
    if (failOnce) {
      failOnce = false;
      throw FirebaseFunctionsException(
        code: 'unavailable',
        message: 'Synthetic network interruption.',
      );
    }
  }

  @override
  Future<void> deleteComment(String issueId, String id) async {
    deleted.add(id);
    public.removeWhere((comment) => comment.id == id);
    publicChanges.add([...public]);
  }

  void dispose() {
    unawaited(reportChanges.close());
    unawaited(publicChanges.close());
    unawaited(ownChanges.close());
  }
}

void main() {
  Future<_CommentsBackend> open(
    WidgetTester tester, {
    bool home = false,
    bool offline = false,
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 720);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    final backend = _CommentsBackend()..initiallyOffline = offline;
    addTearDown(backend.dispose);
    await tester.pumpWidget(
      MaterialApp(
        home: home
            ? HomePage(backend: backend)
            : CommentsPage(issueId: _report.id!, backend: backend),
      ),
    );
    await tester.pumpAndSettle();
    return backend;
  }

  testWidgets(
    'feed icon opens the issue thread and deletion requires confirmation',
    (tester) async {
      final backend = await open(tester, home: true);
      await tester.tap(find.byIcon(Icons.chat_bubble_outline));
      await tester.pumpAndSettle();
      expect(find.text('Comments'), findsOneWidget);
      expect(find.text('2 comments'), findsOneWidget);
      expect(find.text('You'), findsOneWidget);
      expect(find.byTooltip('Comment options'), findsOneWidget);
      Future<void> menu() async {
        await tester.tap(find.byTooltip('Comment options'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Delete'));
        await tester.pumpAndSettle();
        expect(find.text('Delete Comment?'), findsOneWidget);
      }

      await menu();
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(backend.deleted, isEmpty);
      await menu();
      await tester.tap(find.widgetWithText(FilledButton, 'Delete'));
      await tester.pumpAndSettle();
      expect(backend.deleted, ['my-comment']);
      expect(find.text('My approved comment'), findsNothing);
      expect(find.text('Another citizen comment'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Home'), findsWidgets);
    },
  );

  testWidgets(
    'small-screen composer survives a lost response and retries the same ID',
    (tester) async {
      final backend = await open(tester);
      backend.failOnce = true;
      tester.view.viewInsets = const FakeViewPadding(bottom: 280);
      addTearDown(tester.view.resetViewInsets);
      await tester.pumpAndSettle();
      expect(
        tester.getBottomRight(find.byType(TextField)).dy,
        lessThanOrEqualTo(440),
      );
      await tester.enterText(find.byType(TextField), ' \u0085\u3000');
      await tester.pump();
      expect(
        tester
            .widget<IconButton>(
              find.byWidgetPredicate(
                (widget) =>
                    widget is IconButton && widget.tooltip == 'Send comment',
              ),
            )
            .onPressed,
        isNull,
      );
      const content = '路灯 rosak — தெருவிளக்கு 💡';
      await tester.enterText(find.byType(TextField), content);
      await tester.pump();
      await tester.tap(find.byTooltip('Send comment'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(find.byType(TextField)).controller!.text,
        content,
      );
      await tester.tap(find.byTooltip('Retry comment'));
      await tester.pumpAndSettle();
      expect(backend.sent, [('draft-0', content), ('draft-0', content)]);
      expect(backend.own, hasLength(1));
      expect(
        tester.widget<TextField>(find.byType(TextField)).controller!.text,
        isEmpty,
      );
      tester.view.resetViewInsets();
      await tester.pumpAndSettle();
      expect(find.textContaining('Awaiting review'), findsOneWidget);
      backend.reportChanges.add(null);
      await tester.pumpAndSettle();
      expect(find.textContaining('no longer available'), findsOneWidget);
      expect(find.byType(TextField), findsNothing);
      expect(find.text('My approved comment'), findsNothing);
    },
  );

  testWidgets('offline retry returns to the empty thread', (tester) async {
    final backend = await open(tester, offline: true);
    expect(find.textContaining('Check your connection'), findsOneWidget);
    backend.initiallyOffline = false;
    backend.public = [];
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();
    expect(find.text('No comments yet.'), findsOneWidget);
  });
}
