import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

class AuthorityDirectoryPage extends StatelessWidget {
  const AuthorityDirectoryPage({super.key, this.embedded = false});

  final bool embedded;

  Future<void> _edit(
    BuildContext context,
    DocumentReference ref,
    Map<String, dynamic> data,
  ) async {
    await Navigator.push<void>(
      context,
      MaterialPageRoute(
        builder: (_) => _AuthorityForm(id: ref.id, initial: data),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final directory = FirebaseFirestore.instance.collection('authorities');
    return Scaffold(
      backgroundColor: embedded ? Colors.transparent : null,
      appBar: embedded
          ? null
          : AppBar(title: const Text('Manage Local Authorities')),
      floatingActionButton: FloatingActionButton(
        tooltip: 'Add authority',
        onPressed: () => _edit(context, directory.doc(), {}),
        child: const Icon(Icons.add),
      ),
      body: StreamBuilder(
        stream: directory.orderBy('authorityName').snapshots(),
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const Center(child: Text('Could not load authorities.'));
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          return ListView(
            padding: const EdgeInsets.only(bottom: 80),
            children: [
              if (snapshot.data!.docs.isEmpty)
                const ListTile(title: Text('Add the first local authority.')),
              for (final doc in snapshot.data!.docs)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Card(
                    child: ListTile(
                      leading: const Icon(Icons.account_balance_outlined),
                      trailing: const Icon(Icons.edit_outlined),
                      title: Text(doc.get('authorityName')),
                      subtitle: Text(
                        '${doc.data()["shortName"] ?? doc.id} · ${doc.get("isActive") ? "Active" : "Inactive"}',
                      ),
                      onTap: () => _edit(context, doc.reference, doc.data()),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

class _AuthorityForm extends StatefulWidget {
  const _AuthorityForm({required this.id, required this.initial});
  final String id;
  final Map<String, dynamic> initial;
  @override
  State<_AuthorityForm> createState() => _AuthorityFormState();
}

class _AuthorityFormState extends State<_AuthorityForm> {
  final form = GlobalKey<FormState>();
  late final values = Map<String, dynamic>.of(widget.initial);
  late bool active = values['isActive'] ?? true;
  bool saving = false;
  static const fields = {
    'authorityName': 'Authority name',
    'shortName': 'Abbreviation',
    'state': 'State',
    'jurisdiction': 'District',
    'complaintEmail': 'Complaint email',
    'contactPhone': 'Contact phone',
  };
  Future<void> save() async {
    if (saving || !form.currentState!.validate()) return;
    form.currentState!.save();
    setState(() => saving = true);
    try {
      await FirebaseFunctions.instance.httpsCallable('saveAuthority').call({
        ...values,
        'authorityId': widget.id,
        'isActive': active,
      });
      if (mounted) Navigator.pop(context);
    } catch (error) {
      if (!mounted) return;
      setState(() => saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not save authority: $error')),
      );
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Add / Edit Local Authority')),
    body: Form(
      key: form,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          for (final field in fields.entries)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: TextFormField(
                enabled: !saving,
                initialValue: values[field.key] as String?,
                decoration: InputDecoration(labelText: field.value),
                validator: (v) => (v ?? '').trim().isEmpty
                    ? 'Enter ${field.value.toLowerCase()}.'
                    : null,
                onSaved: (v) => values[field.key] = v!.trim(),
              ),
            ),
          SwitchListTile(
            title: const Text('Active'),
            value: active,
            onChanged: saving
                ? null
                : (value) => setState(() => active = value),
          ),
          FilledButton(
            onPressed: saving ? null : save,
            child: const Text('Save local authority'),
          ),
        ],
      ),
    ),
  );
}
