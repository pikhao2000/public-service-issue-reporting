import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

class AdminManagementPage extends StatefulWidget {
  const AdminManagementPage({super.key, required this.audit});
  final bool audit;
  @override
  State<AdminManagementPage> createState() => _AdminManagementPageState();
}

class _AdminManagementPageState extends State<AdminManagementPage> {
  late final rows = widget.audit
      ? FirebaseFirestore.instance
            .collection('adminLogs')
            .orderBy('createdAt', descending: true)
            .limit(200)
            .snapshots()
      : FirebaseFirestore.instance
            .collection('users')
            .where('role', isEqualTo: 'citizen')
            .snapshots();
  String query = '';
  bool busy = false;

  Future<void> _changeStatus(String id, String status) async {
    String reason = '';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          status == 'active' ? 'Reactivate citizen' : 'Suspend citizen',
        ),
        content: TextField(
          onChanged: (value) => reason = value,
          decoration: const InputDecoration(labelText: 'Reason'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true) return;
    setState(() => busy = true);
    try {
      await FirebaseFunctions.instance
          .httpsCallable('setCitizenAccountStatus')
          .call({'userId': id, 'accountStatus': status, 'reason': reason});
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('Update failed: $error')));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xFFF5F5FC),
    appBar: AppBar(
      title: Text(widget.audit ? 'System Audit Logs' : 'Manage Users'),
    ),
    body: Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: TextField(
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search),
              filled: true,
              fillColor: Colors.white,
              labelText: widget.audit
                  ? 'Search recent actions'
                  : 'Search by name or email',
            ),
            onChanged: (value) =>
                setState(() => query = value.trim().toLowerCase()),
          ),
        ),
        Expanded(
          child: StreamBuilder(
            stream: rows,
            builder: (context, snapshot) {
              if (snapshot.hasError)
                return const Center(child: Text('Could not load records.'));
              if (!snapshot.hasData)
                return const Center(child: CircularProgressIndicator());
              final docs = snapshot.data!.docs.where((d) {
                final row = d.data();
                return (widget.audit
                        ? '${row["actionType"]} ${row["targetId"]} ${row["adminId"]}'
                        : '${row["displayName"]} ${row["email"]}')
                    .toLowerCase()
                    .contains(query);
              }).toList();
              if (docs.isEmpty)
                return const Center(child: Text('No matching records.'));
              return ListView.builder(
                itemCount: docs.length,
                itemBuilder: (context, index) {
                  final doc = docs[index];
                  final row = doc.data();
                  if (widget.audit) {
                    final date = (row['createdAt'] as Timestamp?)
                        ?.toDate()
                        .toLocal();
                    return ListTile(
                      title: Text(row['actionType'] ?? ''),
                      subtitle: Text(
                        '${row["targetType"]} · ${row["targetId"]}\nAdmin ${row["adminId"]}\n${date ?? ""}',
                      ),
                    );
                  }
                  final active = row['accountStatus'] == 'active';
                  final name = (row['displayName'] as String?)?.trim();
                  final email = row['email'] as String? ?? doc.id;
                  return Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: Card(
                      child: ListTile(
                        leading: const CircleAvatar(
                          child: Icon(Icons.person_outline),
                        ),
                        title: Text(
                          name == null || name.isEmpty ? email : name,
                        ),
                        subtitle: Text(
                          '$email\n${active ? 'Active' : 'Suspended'}',
                        ),
                        trailing: TextButton(
                          onPressed: busy
                              ? null
                              : () => _changeStatus(
                                  doc.id,
                                  active ? 'suspended' : 'active',
                                ),
                          child: Text(active ? 'Suspend' : 'Reactivate'),
                        ),
                      ),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ],
    ),
  );
}
