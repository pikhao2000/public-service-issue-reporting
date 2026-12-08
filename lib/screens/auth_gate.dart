import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../services/firebase_backend.dart';
import 'admin_dashboard_page.dart';
import 'home_page.dart';
import 'login_page.dart';

class AuthGate extends StatefulWidget {
  const AuthGate({super.key, required this.backend});

  final FirebaseBackend backend;

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  late final _auth = widget.backend.auth.authStateChanges();
  String? _uid;
  Future<bool>? _role;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: _auth,
      builder: (context, session) {
        if (session.hasError) {
          return const Scaffold(
            body: Center(child: Text('Could not load your session.')),
          );
        }
        if (session.connectionState == ConnectionState.waiting) {
          return const Scaffold(
            body: Center(child: CircularProgressIndicator()),
          );
        }
        final user = session.data;
        if (user == null) {
          _uid = null;
          _role = null;
          return LoginPage(backend: widget.backend);
        }
        if (_uid != user.uid) {
          _uid = user.uid;
          _role = widget.backend.isAdministrator(user);
        }
        return FutureBuilder<bool>(
          key: ValueKey(user.uid),
          future: _role,
          builder: (context, role) {
            if (role.connectionState != ConnectionState.done) {
              return const Scaffold(
                body: Center(child: CircularProgressIndicator()),
              );
            }
            if (role.hasError) {
              return Scaffold(
                body: Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Text('Could not open an active account profile.'),
                      TextButton(
                        onPressed: () => setState(() {
                          _role = widget.backend.isAdministrator(user);
                        }),
                        child: const Text('Retry'),
                      ),
                      TextButton(
                        onPressed: widget.backend.auth.signOut,
                        child: const Text('Sign out'),
                      ),
                    ],
                  ),
                ),
              );
            }
            return role.data == true
                ? AdminDashboardPage(
                    backend: widget.backend,
                    onSignOut: widget.backend.auth.signOut,
                  )
                : HomePage(
                    backend: widget.backend,
                    onSignOut: widget.backend.auth.signOut,
                  );
          },
        );
      },
    );
  }
}
