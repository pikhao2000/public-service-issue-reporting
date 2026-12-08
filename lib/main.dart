import 'package:flutter/material.dart';

import 'screens/login_page.dart';
import 'screens/auth_gate.dart';
import 'services/firebase_backend.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    runApp(MyApp(backend: await FirebaseBackend.initialize()));
  } catch (error) {
    debugPrint('Firebase initialization failed: $error');
    runApp(const MyApp(setupFailed: true));
  }
}

class MyApp extends StatelessWidget {
  const MyApp({super.key, this.backend, this.setupFailed = false});

  final FirebaseBackend? backend;
  final bool setupFailed;

  @override
  Widget build(BuildContext context) {
    const blue = Color(0xFF087DE8);

    return MaterialApp(
      title: 'Public Service Reporting System',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: blue, primary: blue),
        scaffoldBackgroundColor: const Color(0xFFF4F5F6),
        appBarTheme: const AppBarTheme(
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.transparent,
          titleTextStyle: TextStyle(
            color: Color(0xFF101828),
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        cardTheme: CardThemeData(
          color: Colors.white,
          elevation: 0,
          margin: const EdgeInsets.symmetric(vertical: 4),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
            side: const BorderSide(color: Color(0xFFD7DEEA)),
          ),
        ),
        inputDecorationTheme: InputDecorationTheme(
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(8),
            borderSide: const BorderSide(color: Color(0xFFD0D5DD)),
          ),
        ),
        filledButtonTheme: FilledButtonThemeData(
          style: FilledButton.styleFrom(
            minimumSize: const Size.fromHeight(46),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(8),
            ),
          ),
        ),
      ),
      home: setupFailed
          ? const Scaffold(
              body: Center(
                child: Text(
                  'Firebase setup failed. Check the app configuration.',
                ),
              ),
            )
          : backend == null
          ? const LoginPage()
          : AuthGate(backend: backend!),
    );
  }
}
