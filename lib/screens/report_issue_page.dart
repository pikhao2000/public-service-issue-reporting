import 'package:flutter/material.dart';

import '../models/issue.dart';

class ReportIssuePage extends StatefulWidget {
  const ReportIssuePage({super.key});

  @override
  State<ReportIssuePage> createState() => _ReportIssuePageState();
}

class _ReportIssuePageState extends State<ReportIssuePage> {
  final _formKey = GlobalKey<FormState>();
  String _title = '';
  String _category = '';
  String _council = '';
  String _description = '';
  String _location = '';

  void _submit() {
    final form = _formKey.currentState!;
    if (!form.validate()) return;

    form.save();
    Navigator.of(context).pop(
      Issue(
        title: _title,
        area: _location,
        category: _category,
        description: _description,
        council: _council,
      ),
    );
  }

  Widget _textField(
    String label,
    String hint,
    String error,
    ValueChanged<String> save, {
    int lines = 1,
  }) {
    return TextFormField(
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        alignLabelWithHint: lines > 1,
      ),
      textCapitalization: TextCapitalization.sentences,
      maxLines: lines,
      textInputAction: lines == 1
          ? TextInputAction.next
          : TextInputAction.newline,
      validator: (value) => (value ?? '').trim().isEmpty ? error : null,
      onSaved: (value) => save(value!.trim()),
    );
  }

  Widget _select(
    String label,
    List<String> options,
    String error,
    ValueChanged<String> save,
  ) {
    return DropdownButtonFormField<String>(
      decoration: InputDecoration(labelText: label),
      isExpanded: true,
      items: [
        for (final option in options)
          DropdownMenuItem(value: option, child: Text(option)),
      ],
      onChanged: (_) {},
      validator: (value) => value == null ? error : null,
      onSaved: (value) => save(value!),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Report an Issue'), centerTitle: true),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: Form(
            key: _formKey,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              children: [
                _textField(
                  'Issue Title',
                  'E.g. Broken streetlight',
                  'Enter an issue title.',
                  (value) => _title = value,
                ),
                const SizedBox(height: 16),
                _select(
                  'Category',
                  const [
                    'Infrastructure',
                    'Road Maintenance',
                    'Public Safety',
                    'Sanitation',
                    'Utilities',
                    'Other',
                  ],
                  'Select a category.',
                  (value) => _category = value,
                ),
                const SizedBox(height: 16),
                _select(
                  'Municipal Council',
                  const ['Majlis Perbandaran Sepang', 'Other council'],
                  'Select a council.',
                  (value) => _council = value,
                ),
                const SizedBox(height: 16),
                _textField(
                  'Description',
                  'Describe the issue and how it affects the area.',
                  'Enter a description.',
                  (value) => _description = value,
                  lines: 4,
                ),
                const SizedBox(height: 16),
                _textField(
                  'Location',
                  'Enter a street, address, or nearby landmark.',
                  'Enter the issue location.',
                  (value) => _location = value,
                ),
                const SizedBox(height: 20),
                FilledButton(onPressed: _submit, child: const Text('Submit')),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
