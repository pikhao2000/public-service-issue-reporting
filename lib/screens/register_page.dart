import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';

class RegisterPage extends StatefulWidget {
  const RegisterPage({
    super.key,
    this.onCreateAccount,
    this.onLogin,
    this.onTerms,
    this.onPrivacy,
  });

  final Future<void> Function(String email, String password)? onCreateAccount;
  final VoidCallback? onLogin;
  final VoidCallback? onTerms;
  final VoidCallback? onPrivacy;

  @override
  State<RegisterPage> createState() => _RegisterPageState();
}

class _RegisterPageState extends State<RegisterPage> {
  static const _blue = Color(0xFF087DE8);
  static const _background = Color(0xFFF4F5F6);
  static const _heading = Color(0xFF101828);
  static const _muted = Color(0xFF667085);
  static const _border = Color(0xFFD0D5DD);

  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();

  bool _hidePassword = true;
  bool _hideConfirmation = true;
  bool _creating = false;

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_creating || !_formKey.currentState!.validate()) return;

    FocusScope.of(context).unfocus();

    final createAccount = widget.onCreateAccount;
    final email = _emailController.text.trim();

    if (createAccount != null) {
      setState(() => _creating = true);
      try {
        await createAccount(email, _passwordController.text);
      } on FirebaseAuthException catch (error) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(error.message ?? 'Could not create the account.'),
            ),
          );
        }
      } catch (_) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Could not create the account. Try again.'),
            ),
          );
        }
      } finally {
        if (mounted) setState(() => _creating = false);
      }
      return;
    }

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Form is valid. Registration is not connected yet.'),
      ),
    );
  }

  InputDecoration _inputDecoration(String hint, {Widget? suffixIcon}) {
    return InputDecoration(
      hintText: hint,
      hintStyle: const TextStyle(color: _muted, fontSize: 14),
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: const BorderSide(color: _border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: const BorderSide(color: _blue, width: 1.5),
      ),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
      suffixIcon: suffixIcon,
    );
  }

  Widget _label(String text) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Text(
        text,
        style: const TextStyle(
          color: _heading,
          fontSize: 13,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }

  Widget _visibilityButton(bool hidden, VoidCallback onPressed) {
    return IconButton(
      tooltip: hidden ? 'Show password' : 'Hide password',
      onPressed: onPressed,
      icon: Icon(
        hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined,
        color: _muted,
        size: 19,
      ),
    );
  }

  Widget _link(String text, VoidCallback? onPressed) {
    return TextButton(
      onPressed: onPressed,
      style: TextButton.styleFrom(
        foregroundColor: _blue,
        disabledForegroundColor: _blue,
        padding: const EdgeInsets.symmetric(horizontal: 2),
        minimumSize: const Size(0, 36),
      ),
      child: Text(
        text,
        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _background,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            return SingleChildScrollView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: constraints.maxHeight),
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 28, 20, 28),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 380),
                      child: AutofillGroup(
                        child: Form(
                          key: _formKey,
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Center(
                                child: CircleAvatar(
                                  radius: 26,
                                  backgroundColor: Color(0xFFD4E7FA),
                                  child: Icon(
                                    Icons.hub_outlined,
                                    color: _blue,
                                    size: 27,
                                  ),
                                ),
                              ),
                              const SizedBox(height: 20),
                              const Text(
                                'Create Your Account',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  color: _heading,
                                  fontSize: 27,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 6),
                              const Text(
                                "Let's get started with a few details.",
                                textAlign: TextAlign.center,
                                style: TextStyle(color: _muted, fontSize: 14),
                              ),
                              const SizedBox(height: 28),

                              _label('Email address'),
                              TextFormField(
                                controller: _emailController,
                                keyboardType: TextInputType.emailAddress,
                                autofillHints: const [AutofillHints.email],
                                textInputAction: TextInputAction.next,
                                decoration: _inputDecoration('you@example.com'),
                                validator: (value) {
                                  final email = value?.trim() ?? '';
                                  if (email.isEmpty) return 'Enter your email.';
                                  final emailPattern = RegExp(
                                    r'^[^@\s]+@[^@\s]+\.[^@\s]+$',
                                  );
                                  if (!emailPattern.hasMatch(email)) {
                                    return 'Enter a valid email address.';
                                  }
                                  return null;
                                },
                              ),
                              const SizedBox(height: 14),

                              _label('Password'),
                              TextFormField(
                                controller: _passwordController,
                                obscureText: _hidePassword,
                                autocorrect: false,
                                enableSuggestions: false,
                                autofillHints: const [
                                  AutofillHints.newPassword,
                                ],
                                textInputAction: TextInputAction.next,
                                decoration: _inputDecoration(
                                  'Enter your password',
                                  suffixIcon: _visibilityButton(
                                    _hidePassword,
                                    () => setState(
                                      () => _hidePassword = !_hidePassword,
                                    ),
                                  ),
                                ),
                                validator: (value) {
                                  if ((value ?? '').isEmpty) {
                                    return 'Enter a password.';
                                  }
                                  return null;
                                },
                              ),
                              const SizedBox(height: 14),

                              _label('Confirm Password'),
                              TextFormField(
                                obscureText: _hideConfirmation,
                                autocorrect: false,
                                enableSuggestions: false,
                                textInputAction: TextInputAction.done,
                                onFieldSubmitted: (_) => _submit(),
                                decoration: _inputDecoration(
                                  'Confirm your password',
                                  suffixIcon: _visibilityButton(
                                    _hideConfirmation,
                                    () => setState(
                                      () => _hideConfirmation =
                                          !_hideConfirmation,
                                    ),
                                  ),
                                ),
                                validator: (value) {
                                  if ((value ?? '').isEmpty) {
                                    return 'Confirm your password.';
                                  }
                                  if (value != _passwordController.text) {
                                    return 'Passwords do not match.';
                                  }
                                  return null;
                                },
                              ),
                              const SizedBox(height: 12),

                              Wrap(
                                alignment: WrapAlignment.center,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  const Text(
                                    'By creating an account, you agree to our',
                                    style: TextStyle(
                                      color: _muted,
                                      fontSize: 12,
                                    ),
                                  ),
                                  _link('Terms of Service', widget.onTerms),
                                  const Text(
                                    'and',
                                    style: TextStyle(
                                      color: _muted,
                                      fontSize: 12,
                                    ),
                                  ),
                                  _link('Privacy Policy', widget.onPrivacy),
                                ],
                              ),
                              const SizedBox(height: 12),
                              FilledButton(
                                onPressed: _creating ? null : _submit,
                                style: FilledButton.styleFrom(
                                  backgroundColor: _blue,
                                  foregroundColor: Colors.white,
                                  minimumSize: const Size.fromHeight(46),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                ),
                                child: const Text('Create Account'),
                              ),
                              const SizedBox(height: 10),
                              Wrap(
                                alignment: WrapAlignment.center,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  const Text(
                                    'Already have an account?',
                                    style: TextStyle(
                                      color: _muted,
                                      fontSize: 12,
                                    ),
                                  ),
                                  _link('Log In', widget.onLogin),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
