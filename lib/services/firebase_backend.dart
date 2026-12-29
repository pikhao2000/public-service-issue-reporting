import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/foundation.dart';
import '../models/issue.dart';
import '../models/issue_comment.dart';
import '../models/authority_option.dart';
import '../models/routing_boundary.dart';

enum RoutingMode { disabled, unavailable, pilot, general, assisted }

typedef RoutingReadiness = ({
  List<AuthorityOption> authorities,
  Map<String, String> categories,
  RoutingMode mode,
  Map<String, RoutingBoundary> boundaries,
  String? revision,
});

class FirebaseBackend {
  static const routingReadinessDeadline = Duration(seconds: 15);
  static const localAuthorityRouting =
      bool.fromEnvironment('LOCAL_FIREBASE') &&
      bool.fromEnvironment('LOCAL_AUTHORITY_ROUTING');
  static const _routingBuild = String.fromEnvironment(
    'AUTHORITY_ROUTING_BUILD',
  );
  static const _localGeneralRouting =
      bool.fromEnvironment('LOCAL_FIREBASE') &&
      bool.fromEnvironment('LOCAL_GENERAL_ROUTING');

  Future<RoutingReadiness?> productionRoutingPilot() async {
    if (const bool.fromEnvironment('LOCAL_FIREBASE') && !_localGeneralRouting) {
      return null;
    }
    final supportsGeneral =
        _localGeneralRouting ||
        (!kIsWeb &&
            defaultTargetPlatform == TargetPlatform.android &&
            const String.fromEnvironment(
              'GOOGLE_MAPS_ANDROID_API_KEY',
            ).isNotEmpty);
    if (!supportsGeneral && _routingBuild.isEmpty) return null;
    final readiness = await requestRoutingReadiness((deadline) async {
      final response = await _functions
          .httpsCallable(
            'submitIssue',
            options: HttpsCallableOptions(timeout: deadline),
          )
          .call<Map<String, dynamic>>({
            'action': 'routingReadiness',
            if (supportsGeneral) 'routingProtocol': 2,
            if (supportsGeneral) 'assistedProtocol': 1,
            if (_routingBuild.isNotEmpty) 'routingBuild': _routingBuild,
          });
      final data = response.data;
      // A pre-Phase 11B server used an explicit empty array for disabled routing.
      if (!data.containsKey('mode') &&
          data['authorities'] is List &&
          (data['authorities'] as List).isEmpty &&
          data.length == 1) {
        return {'mode': 'disabled', 'authorities': []};
      }
      return data;
    });
    return readiness ?? _routingStatus(RoutingMode.unavailable);
  }

  static RoutingReadiness _routingStatus(RoutingMode mode) => (
    mode: mode,
    authorities: [],
    categories: {},
    boundaries: {},
    revision: null,
  );

  static Future<RoutingReadiness?> requestRoutingReadiness(
    Future<Map<Object?, Object?>> Function(Duration deadline) send,
  ) async {
    try {
      final data = await send(
        routingReadinessDeadline,
      ).timeout(routingReadinessDeadline);
      return decodeRoutingReadiness(data);
    } on Exception {
      return null;
    } on TypeError {
      return null;
    } on ArgumentError {
      return null;
    }
  }

  // Readiness decides which form opens. A later no-match stays in the routing form.
  static RoutingReadiness? decodeRoutingReadiness(Map<Object?, Object?> data) {
    try {
      final mode = switch (data['mode']) {
        'pilot' || null => RoutingMode.pilot,
        'general' => RoutingMode.general,
        'assisted' => RoutingMode.assisted,
        'disabled' => RoutingMode.disabled,
        'unavailable' => RoutingMode.unavailable,
        _ => throw const FormatException('Unknown routing mode.'),
      };
      if (mode == RoutingMode.disabled || mode == RoutingMode.unavailable) {
        return _routingStatus(mode);
      }
      final rawAuthorities = data['authorities'] as List;
      final authorities = [
        for (final raw in rawAuthorities)
          AuthorityOption.fromPublicDirectory(
            raw['id'] as String,
            Map<String, dynamic>.from(raw as Map),
          ),
      ];
      final categories = Map<String, String>.from(
        data['categories'] as Map? ?? {},
      );
      if (categories.isEmpty ||
          authorities.any((authority) => authority.coverage.isEmpty) ||
          !authorities.any(
            (authority) =>
                authority.isActive &&
                authority.hasEligibleEmail &&
                authority.role == AuthorityRole.primary &&
                authority.categoryIds.any(categories.containsKey),
          )) {
        return null;
      }
      final boundaries = <String, RoutingBoundary>{};
      String? revision;
      if (mode == RoutingMode.general || mode == RoutingMode.assisted) {
        revision = data['revision'] as String;
        if (!RegExp(r'^[A-Za-z0-9_-]{1,128}$').hasMatch(revision) ||
            revision.startsWith('__') && revision.endsWith('__') ||
            rawAuthorities.length > 19) {
          return null;
        }
      }
      if (mode == RoutingMode.assisted) {
        const ids = {'sepang', 'mbpp', 'tnb', 'unifi', 'sada'};
        if (authorities.map((authority) => authority.id).toSet().length !=
                authorities.length ||
            authorities.any(
              (authority) =>
                  !ids.contains(authority.id) ||
                  !authority.isActive ||
                  !authority.hasEligibleEmail ||
                  authority.role != AuthorityRole.primary ||
                  authority.coverage.any(
                    (area) => area.status != AuthorityCoverageStatus.verified,
                  ),
            ) ||
            rawAuthorities.any((raw) => (raw as Map).containsKey('boundary'))) {
          return null;
        }
      }
      if (mode == RoutingMode.general) {
        for (final raw in rawAuthorities) {
          final id = raw['id'] as String;
          if (boundaries.containsKey(id)) return null;
          boundaries[id] = RoutingBoundary.parse(raw['boundary'] as String);
        }
        if (authorities.any(
          (authority) =>
              authority.role != AuthorityRole.primary ||
              authority.coverage.any(
                (area) =>
                    area.stateCodes.length != 1 ||
                    area.status != AuthorityCoverageStatus.verified,
              ),
        )) {
          return null;
        }
      }
      return (
        authorities: authorities,
        categories: categories,
        mode: mode,
        boundaries: boundaries,
        revision: revision,
      );
    } on FormatException {
      return null;
    } on TypeError {
      return null;
    } on ArgumentError {
      return null;
    }
  }

  Future<List<AuthorityOption>> routingAuthorities() async {
    final snapshot = await _db
        .collection('publicAuthorities')
        .where('isActive', isEqualTo: true)
        .get();
    return [
      for (final doc in snapshot.docs)
        if (doc.data()['routing'] is Map)
          AuthorityOption.fromPublicDirectory(doc.id, doc.data()),
    ];
  }

  static const _projectId = String.fromEnvironment('FIREBASE_PROJECT_ID');

  static Future<FirebaseBackend?> initialize() async {
    if (_projectId.isEmpty) return null;
    const apiKey = String.fromEnvironment('FIREBASE_API_KEY');
    const appId = String.fromEnvironment('FIREBASE_APP_ID');
    const senderId = String.fromEnvironment('FIREBASE_MESSAGING_SENDER_ID');
    const authDomain = String.fromEnvironment('FIREBASE_AUTH_DOMAIN');
    if ([apiKey, appId, senderId].any((value) => value.isEmpty)) {
      throw StateError('Firebase configuration is incomplete.');
    }
    await Firebase.initializeApp(
      options: const FirebaseOptions(
        apiKey: apiKey,
        appId: appId,
        messagingSenderId: senderId,
        projectId: _projectId,
        storageBucket: String.fromEnvironment(
          'FIREBASE_STORAGE_BUCKET',
          defaultValue: '$_projectId.firebasestorage.app',
        ),
        authDomain: authDomain == '' ? null : authDomain,
      ),
    );
    if (const bool.fromEnvironment('LOCAL_FIREBASE')) {
      const host = '10.0.2.2';
      await FirebaseAuth.instance.useAuthEmulator(host, 9099);
      FirebaseFirestore.instance.useFirestoreEmulator(host, 8085);
      FirebaseFunctions.instance.useFunctionsEmulator(host, 5001);
      await FirebaseStorage.instance.useStorageEmulator(host, 9199);
    }
    return FirebaseBackend();
  }

  final auth = FirebaseAuth.instance;
  final _db = FirebaseFirestore.instance;
  final _functions = FirebaseFunctions.instance;

  Future<bool> isAdministrator(User user) async {
    final token = await user.getIdTokenResult(true);
    final hasClaim = token.claims?['admin'] == true;
    final ref = _db.collection('users').doc(user.uid);
    final data = await _db.runTransaction((transaction) async {
      final profile = await transaction.get(ref);
      if (profile.exists || hasClaim) return profile.data();
      final citizen = <String, dynamic>{
        'displayName': '',
        'email': user.email,
        'role': 'citizen',
        'accountStatus': 'active',
        'createdAt': FieldValue.serverTimestamp(),
      };
      transaction.set(ref, citizen);
      return citizen;
    });
    if (data?['accountStatus'] != 'active' ||
        data?['role'] != (hasClaim ? 'admin' : 'citizen')) {
      throw StateError('This account does not have an active profile.');
    }
    return hasClaim;
  }

  Stream<List<AdminIssue>> watchIssues() => _db
      .collection('issues')
      .orderBy('createdAt', descending: true)
      .snapshots()
      .map((snapshot) => snapshot.docs.map(AdminIssue.fromDocument).toList());

  Stream<List<Issue>> citizenIssues({required bool mine}) {
    final reports = _db.collection('issues');
    final query = mine
        ? reports.where('userId', isEqualTo: auth.currentUser!.uid)
        : reports.where('moderationStatus', whereIn: ['approved', 'visible']);
    return query.snapshots().map((result) {
      final docs = result.docs.toList();
      if (mine) {
        final earliest = Timestamp(0, 0);
        docs.sort(
          (a, b) => (a.data()['createdAt'] as Timestamp? ?? earliest).compareTo(
            b.data()['createdAt'] as Timestamp? ?? earliest,
          ),
        );
      }
      return docs.map(_issueFromDocument).toList();
    });
  }

  Issue _issueFromDocument(DocumentSnapshot<Map<String, dynamic>> doc) {
    final d = doc.data()!;
    final point = d['location'] as GeoPoint?;
    return Issue(
      id: doc.id,
      createdAt: (d['createdAt'] as Timestamp?)?.toDate(),
      title: d['title'],
      area: d['address'],
      category: d['categoryName'] ?? d['categoryId'],
      council: d['authorityName'] ?? d['authorityId'],
      description: d['description'],
      votes: d['voteCount'] ?? 0,
      comments: d['commentCount'] ?? 0,
      pin: point == null
          ? null
          : (latitude: point.latitude, longitude: point.longitude),
      status: IssueStatus.values.byName(
        d['status'] == 'in_progress' ? 'inProgress' : d['status'],
      ),
    );
  }

  String? get commentUserId => auth.currentUser?.uid;

  Stream<bool> watchCommentAccess(String uid) => _db
      .collection('users')
      .doc(uid)
      .snapshots(includeMetadataChanges: true)
      .map((snapshot) {
        _requireCurrentSnapshot(snapshot.metadata);
        final profile = snapshot.data();
        return commentUserId == uid &&
            profile?['role'] == 'citizen' &&
            profile?['accountStatus'] == 'active';
      });

  Stream<Issue?> watchCommentIssue(String issueId) => _db
      .collection('issues')
      .doc(issueId)
      .snapshots(includeMetadataChanges: true)
      .map((snapshot) {
        _requireCurrentSnapshot(snapshot.metadata);
        final data = snapshot.data();
        if (data == null ||
            !['visible', 'approved'].contains(data['moderationStatus']) ||
            !['verified', 'in_progress', 'resolved'].contains(data['status']) ||
            data['testOnly'] == true) {
          return null;
        }
        return _issueFromDocument(snapshot);
      });

  void _requireCurrentSnapshot(SnapshotMetadata metadata) {
    if (metadata.isFromCache) {
      throw FirebaseException(plugin: 'cloud_firestore', code: 'unavailable');
    }
  }

  CollectionReference<Map<String, dynamic>> _comments(String issueId) =>
      _db.collection('issues').doc(issueId).collection('comments');

  Stream<List<IssueComment>> watchComments(
    String issueId, {
    String? pendingBy,
  }) {
    final collection = _comments(issueId);
    final query = pendingBy == null
        ? collection.where('moderationStatus', whereIn: ['visible', 'approved'])
        : collection
              .where('moderationStatus', isEqualTo: 'pending_review')
              .where('userId', isEqualTo: pendingBy);
    return query.snapshots(includeMetadataChanges: true).map((snapshot) {
      _requireCurrentSnapshot(snapshot.metadata);
      return [
        for (final doc in snapshot.docs)
          IssueComment(
            id: doc.id,
            authorId: doc.data()['userId'] as String,
            authorName: doc.data()['authorName'] as String? ?? 'Citizen',
            content: doc.data()['content'] as String,
            createdAt: (doc.data()['createdAt'] as Timestamp?)?.toDate(),
            pending: doc.data()['moderationStatus'] == 'pending_review',
          ),
      ];
    });
  }

  String newCommentId(String issueId) => _comments(issueId).doc().id;

  Future<void> addComment(
    String issueId,
    String commentId,
    String content,
  ) async {
    await _functions.httpsCallable('addIssueComment').call({
      'issueId': issueId,
      'commentId': commentId,
      'content': content,
    });
  }

  Future<void> deleteComment(String issueId, String commentId) async {
    await _functions.httpsCallable('deleteIssueComment').call({
      'issueId': issueId,
      'commentId': commentId,
    });
  }

  Future<Map<String, String>> activeOptions(
    String collection,
    String label,
  ) async {
    final rows = await _db
        .collection(collection)
        .where('isActive', isEqualTo: true)
        .get();
    return {
      for (final row in rows.docs)
        if (collection != 'publicAuthorities' ||
            row.data()['routingRequired'] != true)
          row.id: row.data()[label] as String,
    };
  }

  Future<void> submitReport(
    String requestId,
    Issue issue, {
    String? generalRoutingRevision,
    String? assistedRoutingRevision,
  }) async {
    try {
      await _submitWithFunctions(
        requestId,
        issue,
        generalRoutingRevision: generalRoutingRevision,
        assistedRoutingRevision: assistedRoutingRevision,
      );
    } on FirebaseFunctionsException catch (error) {
      if (error.code != 'not-found') rethrow;
      if (issue.routing != null) {
        throw FirebaseFunctionsException(
          code: 'unavailable',
          message:
              'Authority selection is temporarily unavailable. Your report is still open. Try again.',
        );
      }
      if (issue.attachments.isNotEmpty) {
        throw FirebaseFunctionsException(
          code: 'failed-precondition',
          message:
              'Cloud attachments are unavailable. Remove the attachments to submit this report.',
        );
      }
      final category = await _db
          .collection('categories')
          .doc(issue.category)
          .get();
      final authority = await _db
          .collection('publicAuthorities')
          .doc(issue.council)
          .get();
      final pin = issue.pin;
      final timestamp = FieldValue.serverTimestamp();
      await _db.collection('issues').doc(requestId).set({
        'userId': auth.currentUser!.uid,
        'categoryId': issue.category,
        'categoryName': category.get('categoryName'),
        'authorityId': issue.council,
        'authorityName': authority.get('authorityName'),
        'title': issue.title,
        'description': issue.description,
        'address': issue.area,
        'location': pin == null ? null : GeoPoint(pin.latitude, pin.longitude),
        'status': 'pending',
        'moderationStatus': 'pending_review',
        'aiAssisted': issue.aiAssisted,
        'voteCount': 0,
        'commentCount': 0,
        'createdAt': timestamp,
        'updatedAt': timestamp,
      });
    }
  }

  Future<void> _submitWithFunctions(
    String requestId,
    Issue issue, {
    String? generalRoutingRevision,
    String? assistedRoutingRevision,
  }) async {
    await _functions.httpsCallable('submitIssue').call({
      'requestId': requestId,
      'aiAssisted': issue.aiAssisted,
      'title': issue.title,
      'address': issue.area,
      'categoryId': issue.category,
      'authorityId': issue.council,
      'description': issue.description,
      if (issue.routing != null) 'routing': issue.routing,
      if (generalRoutingRevision != null)
        'generalRoutingRevision': generalRoutingRevision,
      if (assistedRoutingRevision != null) ...{
        'assistedRoutingRevision': assistedRoutingRevision,
        'confirmedResponsibility': true,
      },
      if (issue.routing != null &&
          _routingBuild.isNotEmpty &&
          !const bool.fromEnvironment('LOCAL_FIREBASE'))
        'routingBuild': _routingBuild,
      if (issue.pin case final pin?)
        'location': {'latitude': pin.latitude, 'longitude': pin.longitude},
    });
    for (var i = 0; i < issue.attachments.length; i++) {
      final file = issue.attachments[i];
      final ref = FirebaseStorage.instance.ref('issueMedia/$requestId/$i');
      try {
        await ref.getMetadata();
        continue;
      } on FirebaseException catch (error) {
        if (error.code != 'object-not-found') rethrow;
      }
      final ext = file.name.split('.').last.toLowerCase();
      final type = switch (ext) {
        'mp4' => 'video/mp4',
        'png' => 'image/png',
        'webp' => 'image/webp',
        _ => 'image/jpeg',
      };
      await ref.putData(
        await file.readAsBytes(),
        SettableMetadata(
          contentType: type,
          customMetadata: {'displayName': file.name},
        ),
      );
    }
  }

  Future<List<String>> potentialDuplicates(Issue issue) async {
    try {
      return await _findPotentialDuplicates(issue);
    } on FirebaseFunctionsException catch (error) {
      if (error.code == 'not-found') return [];
      rethrow;
    }
  }

  Future<List<String>> _findPotentialDuplicates(Issue issue) async {
    final result = await _functions
        .httpsCallable('findPotentialDuplicates')
        .call({'categoryId': issue.category, 'address': issue.area});
    return [
      for (final match in result.data['matches']) match['title'] as String,
    ];
  }

  Future<void> approveReport(AdminIssue issue) async {
    try {
      await _functions.httpsCallable('moderateIssue').call({
        'issueId': issue.id,
        'status': 'approved',
        'expectedStatus': issue.moderationStatus,
      });
    } on FirebaseFunctionsException catch (error) {
      if (error.code != 'not-found') rethrow;
      final report = _db.collection('issues').doc(issue.id);
      final log = _db.collection('adminLogs').doc();
      await _db.runTransaction((transaction) async {
        final current = await transaction.get(report);
        if (current.data()?['moderationStatus'] != 'pending_review') {
          throw StateError('The report is no longer pending review.');
        }
        final time = FieldValue.serverTimestamp();
        transaction.update(report, {
          'moderationStatus': 'approved',
          'updatedAt': time,
          'moderationLogId': log.id,
        });
        transaction.set(log, {
          'adminId': auth.currentUser!.uid,
          'actionType': 'moderate_issue',
          'targetType': 'issue',
          'targetId': issue.id,
          'previousStatus': 'pending_review',
          'newStatus': 'approved',
          'reason': '',
          'createdAt': time,
        });
      });
    }
  }

  Stream<bool> watchVote(String id) => _db
      .collection('issues')
      .doc(id)
      .collection('votes')
      .doc(auth.currentUser!.uid)
      .snapshots()
      .map((d) => d.exists);

  Future<void> vote(String id, bool voted) async {
    try {
      await _functions.httpsCallable('setIssueVote').call({
        'issueId': id,
        'voted': voted,
      });
    } on FirebaseFunctionsException catch (error) {
      if (error.code != 'not-found') rethrow;
      final uid = auth.currentUser!.uid;
      final report = _db.collection('issues').doc(id);
      final ownVote = report.collection('votes').doc(uid);
      await _db.runTransaction((transaction) async {
        final issue = await transaction.get(report);
        final existing = await transaction.get(ownVote);
        if (existing.exists == voted) return;
        final count = issue.data()?['voteCount'] as int? ?? 0;
        if (voted) {
          transaction.set(ownVote, {
            'userId': uid,
            'createdAt': FieldValue.serverTimestamp(),
          });
        } else {
          transaction.delete(ownVote);
        }
        transaction.update(report, {
          'voteCount': voted ? count + 1 : (count > 0 ? count - 1 : 0),
        });
      });
    }
  }

  Future<void> updateStatus(
    AdminIssue issue,
    String status, {
    String? publicRemarks,
    String? internalNote,
  }) async {
    try {
      await _functions.httpsCallable('updateIssueStatus').call({
        'issueId': issue.id,
        'expectedStatus': issue.status,
        'status': status,
        if (publicRemarks != null) 'publicRemarks': publicRemarks,
        if (internalNote != null) 'internalNote': internalNote,
      });
    } on FirebaseFunctionsException catch (error) {
      if (error.code != 'not-found') rethrow;
      final report = _db.collection('issues').doc(issue.id);
      final log = report.collection('statusLogs').doc();
      final moderationLog = _db.collection('adminLogs').doc();
      await _db.runTransaction((transaction) async {
        final current = await transaction.get(report);
        if (current.data()?['status'] != issue.status) {
          throw FirebaseFunctionsException(
            code: 'failed-precondition',
            message: 'The issue changed. Reopen it and try again.',
          );
        }
        final uid = auth.currentUser!.uid;
        final time = FieldValue.serverTimestamp();
        final previousVisibility = current.data()?['moderationStatus'];
        final visibility = switch ((status, previousVisibility)) {
          ('verified', 'pending_review') => 'approved',
          ('rejected', 'pending_review' || 'approved' || 'visible') =>
            'removed',
          _ => null,
        };
        transaction.update(report, {
          'status': status,
          'updatedAt': time,
          'statusUpdateId': log.id,
          if (visibility != null) ...{
            'moderationStatus': visibility,
            'moderationLogId': moderationLog.id,
          },
        });
        if (visibility != null) {
          transaction.set(moderationLog, {
            'adminId': uid,
            'actionType': 'moderate_issue',
            'targetType': 'issue',
            'targetId': issue.id,
            'previousStatus': previousVisibility,
            'newStatus': visibility,
            'reason': status == 'rejected' ? 'Issue rejected' : '',
            'createdAt': time,
          });
        }
        transaction.set(log, {
          'previousStatus': issue.status,
          'newStatus': status,
          'remarks': publicRemarks ?? '',
          'updatedAt': time,
        });
        transaction.set(report.collection('privateStatusNotes').doc(log.id), {
          'updatedBy': uid,
          'internalNote': internalNote,
          'createdAt': time,
        });
        transaction.set(_db.collection('adminLogs').doc(log.id), {
          'adminId': uid,
          'actionType': 'update_issue_status',
          'targetType': 'issue',
          'targetId': issue.id,
          'statusUpdateId': log.id,
          'previousStatus': issue.status,
          'newStatus': status,
          'createdAt': time,
        });
      });
    }
  }
}

class AdminIssue {
  const AdminIssue({
    this.moderationStatus,
    this.category,
    this.createdAt,
    this.location,
    this.assistedConfirmation,
    required this.id,
    required this.title,
    required this.description,
    required this.address,
    required this.authority,
    required this.status,
  });

  factory AdminIssue.fromDocument(
    QueryDocumentSnapshot<Map<String, dynamic>> document,
  ) {
    final data = document.data();
    final point = data['location'];
    final routing = data['routing'];
    final assistedConfirmation =
        data['routingMethod'] == 'assisted' &&
            data['confirmedResponsibility'] == true &&
            routing is Map
        ? [
            for (final key in [
              'stateCode',
              'districtCode',
              'jurisdictionCode',
              'serviceCode',
              'providerCode',
            ])
              if (routing[key] case final String value)
                value.replaceAll(RegExp('[-_]'), ' '),
          ].join(' · ')
        : null;
    final location =
        point is GeoPoint &&
            point.latitude.isFinite &&
            point.longitude.isFinite &&
            point.latitude >= -90 &&
            point.latitude <= 90 &&
            point.longitude >= -180 &&
            point.longitude <= 180
        ? point
        : null;
    return AdminIssue(
      location: location,
      assistedConfirmation: assistedConfirmation,
      moderationStatus: data['moderationStatus'] as String?,
      id: document.id,
      title: data['title'] as String,
      description: data['description'] as String,
      address: data['address'] as String,
      authority: (data['authorityName'] ?? data['authorityId']) as String,
      category: (data['categoryName'] ?? data['categoryId']) as String?,
      createdAt: (data['createdAt'] as Timestamp?)?.toDate(),
      status: data['status'] as String,
    );
  }

  final String id;
  final String? moderationStatus;
  final String? category;
  final DateTime? createdAt;
  final GeoPoint? location;
  final String? assistedConfirmation;
  final String title;
  final String description;
  final String address;
  final String authority;
  final String status;

  static String statusLabel(String status) => switch (status) {
    'pending' => 'Pending',
    'verified' => 'Verified',
    'in_progress' => 'In Progress',
    'resolved' => 'Resolved',
    'rejected' => 'Rejected',
    _ => status,
  };
}
