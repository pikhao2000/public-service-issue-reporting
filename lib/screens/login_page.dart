import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';

import '../services/firebase_backend.dart';
import 'admin_dashboard_page.dart';
import 'home_page.dart';
import 'register_page.dart';

class LoginPage extends StatefulWidget {
  const LoginPage({super.key, this.backend});

  final FirebaseBackend? backend;

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  static const _blue = Color(0xFF087DE8);
  static const _background = Color(0xFFF4F5F6);
  static const _heading = Color(0xFF101828);
  static const _muted = Color(0xFF667085);
  static const _border = Color(0xFFD0D5DD);

  final _formKey = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _hidePassword = true;
  bool _busy = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _login() async {
    if (_busy || !_formKey.currentState!.validate()) return;

    FocusScope.of(context).unfocus();
    final backend = widget.backend;
    if (backend != null) {
      await _runAuthAction(() async {
        await backend.auth.signInWithEmailAndPassword(
          email: _email.text.trim(),
          password: _password.text,
        );
      });
      return;
    }
    Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(builder: (context) => const HomePage()),
    );
  }

  Future<void> _runAuthAction(Future<void> Function() action) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await action();
    } on FirebaseAuthException catch (error) {
      if (mounted) _showMessage(error.message ?? 'Authentication failed.');
    } catch (_) {
      if (mounted) _showMessage('Could not contact Firebase. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resetPassword() async {
    final backend = widget.backend;
    if (backend == null) {
      _showMessage('Password reset is available in Firebase mode.');
      return;
    }
    final email = _email.text.trim();
    if (email.isEmpty) {
      _showMessage('Enter your email address first.');
      return;
    }
    await _runAuthAction(() async {
      await backend.auth.sendPasswordResetEmail(email: email);
      if (mounted) {
        _showMessage(
          'If an account exists, check your email for a reset link.',
        );
      }
    });
  }

  void _openRegisterPage() {
    FocusScope.of(context).unfocus();

    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (registerContext) {
          final backend = widget.backend;
          return RegisterPage(
            onLogin: () => Navigator.of(registerContext).pop(),
            onCreateAccount: backend == null
                ? null
                : (email, password) async {
                    await backend.auth.createUserWithEmailAndPassword(
                      email: email,
                      password: password,
                    );
                    if (registerContext.mounted) {
                      Navigator.of(registerContext).pop();
                    }
                  },
          );
        },
      ),
    );
  }

  InputDecoration _fieldDecoration(String hint, {Widget? suffixIcon}) {
    return InputDecoration(
      hintText: hint,
      hintStyle: const TextStyle(color: _muted, fontSize: 14),
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: const BorderSide(color: _border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: const BorderSide(color: _blue, width: 1.5),
      ),
      suffixIcon: suffixIcon,
    );
  }

  @override
  Widget build(BuildContext context) {
    const labelStyle = TextStyle(
      color: _heading,
      fontSize: 13,
      fontWeight: FontWeight.w600,
    );
    final linkStyle = TextButton.styleFrom(foregroundColor: _blue);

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
                    padding: const EdgeInsets.symmetric(
                      horizontal: 20,
                      vertical: 28,
                    ),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 380),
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
                              'Welcome Back',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: _heading,
                                fontSize: 27,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            const SizedBox(height: 6),
                            const Text(
                              'Log in to continue to your account.',
                              textAlign: TextAlign.center,
                              style: TextStyle(color: _muted, fontSize: 14),
                            ),
                            const SizedBox(height: 28),

                            Text(
                              widget.backend == null
                                  ? 'Email or Username'
                                  : 'Email address',
                              style: labelStyle,
                            ),
                            const SizedBox(height: 6),
                            TextFormField(
                              controller: _email,
                              keyboardType: TextInputType.emailAddress,
                              decoration: _fieldDecoration('you@example.com'),
                              textInputAction: TextInputAction.next,
                              autocorrect: false,
                              validator: (value) {
                                if (value == null || value.trim().isEmpty) {
                                  return 'Enter your email or username.';
                                }
                                return null;
                              },
                            ),

                            Wrap(
                              alignment: WrapAlignment.spaceBetween,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                const Text('Password', style: labelStyle),
                                TextButton(
                                  style: linkStyle,
                                  onPressed: _busy ? null : _resetPassword,
                                  child: const Text('Forgot Password?'),
                                ),
                              ],
                            ),
                            TextFormField(
                              controller: _password,
                              obscureText: _hidePassword,
                              autocorrect: false,
                              enableSuggestions: false,
                              textInputAction: TextInputAction.done,
                              onFieldSubmitted: (_) => _login(),
                              decoration: _fieldDecoration(
                                'Enter your password',
                                suffixIcon: IconButton(
                                  tooltip: _hidePassword
                                      ? 'Show password'
                                      : 'Hide password',
                                  icon: Icon(
                                    _hidePassword
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                    color: _muted,
                                    size: 19,
                                  ),
                                  onPressed: () {
                                    setState(() {
                                      _hidePassword = !_hidePassword;
                                    });
                                  },
                                ),
                              ),
                              validator: (value) {
                                if (value == null || value.isEmpty) {
                                  return 'Enter your password.';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 20),

                            FilledButton(
                              onPressed: _busy ? null : _login,
                              style: FilledButton.styleFrom(
                                backgroundColor: _blue,
                                foregroundColor: Colors.white,
                                minimumSize: const Size.fromHeight(46),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(8),
                                ),
                              ),
                              child: const Text('Login'),
                            ),
                            const SizedBox(height: 8),
                            Wrap(
                              alignment: WrapAlignment.center,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                const Text(
                                  "Don't have an account?",
                                  style: TextStyle(color: _muted, fontSize: 13),
                                ),
                                TextButton(
                                  style: linkStyle,
                                  onPressed: _busy ? null : _openRegisterPage,
                                  child: const Text('Sign Up'),
                                ),
                              ],
                            ),
                            if (widget.backend == null)
                              TextButton(
                                onPressed: () =>
                                    Navigator.of(context).push<void>(
                                      MaterialPageRoute(
                                        builder: (_) =>
                                            const AdminDashboardPage(),
                                      ),
                                    ),
                                child: const Text('Preview Admin Dashboard'),
                              ),
                          ],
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
