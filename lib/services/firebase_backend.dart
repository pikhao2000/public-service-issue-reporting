import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_storage/firebase_storage.dart';
import '../models/issue.dart';

class FirebaseBackend {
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
        ? reports
              .where('userId', isEqualTo: auth.currentUser!.uid)
              .orderBy('createdAt', descending: true)
        : reports
              .where('moderationStatus', whereIn: ['approved', 'visible'])
              .orderBy('voteCount', descending: true);
    return query.snapshots().map(
      (result) => (mine ? result.docs.reversed : result.docs).map((doc) {
        final d = doc.data();
        final point = d['location'] as GeoPoint?;
        return Issue(
          id: doc.id,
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
      }).toList(),
    );
  }

  Future<Map<String, String>> activeOptions(
    String collection,
    String label,
  ) async {
    final rows = await _db
        .collection(collection)
        .where('isActive', isEqualTo: true)
        .get();
    return {for (final row in rows.docs) row.id: row.data()[label] as String};
  }

  Future<void> submitReport(String requestId, Issue issue) async {
    await _functions.httpsCallable('submitIssue').call({
      'requestId': requestId,
      'aiAssisted': issue.aiAssisted,
      'title': issue.title,
      'address': issue.area,
      'categoryId': issue.category,
      'authorityId': issue.council,
      'description': issue.description,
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
    final result = await _functions
        .httpsCallable('findPotentialDuplicates')
        .call({'categoryId': issue.category, 'address': issue.area});
    return [
      for (final match in result.data['matches']) match['title'] as String,
    ];
  }

  Future<void> approveReport(AdminIssue issue) async {
    await _functions.httpsCallable('moderateIssue').call({
      'issueId': issue.id,
      'status': 'approved',
      'expectedStatus': issue.moderationStatus,
    });
  }

  Stream<bool> watchVote(String id) => _db
      .collection('issues')
      .doc(id)
      .collection('votes')
      .doc(auth.currentUser!.uid)
      .snapshots()
      .map((d) => d.exists);

  Future<void> vote(String id, bool voted) async {
    await _functions.httpsCallable('setIssueVote').call({
      'issueId': id,
      'voted': voted,
    });
  }

  Future<void> updateStatus(
    AdminIssue issue,
    String status, {
    String? publicRemarks,
    String? internalNote,
  }) async {
    await _functions.httpsCallable('updateIssueStatus').call({
      'issueId': issue.id,
      'expectedStatus': issue.status,
      'status': status,
      if (publicRemarks != null) 'publicRemarks': publicRemarks,
      if (internalNote != null) 'internalNote': internalNote,
    });
  }
}

class AdminIssue {
  const AdminIssue({
    this.moderationStatus,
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
    return AdminIssue(
      moderationStatus: data['moderationStatus'] as String?,
      id: document.id,
      title: data['title'] as String,
      description: data['description'] as String,
      address: data['address'] as String,
      authority: data['authorityId'] as String,
      status: data['status'] as String,
    );
  }

  final String id;
  final String? moderationStatus;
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
