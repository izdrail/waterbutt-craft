import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';

void main() => runApp(const WaterButtCraftApp());

class WaterButtCraftApp extends StatelessWidget {
  const WaterButtCraftApp({super.key, this.pageBuilder});

  /// Lets widget tests substitute a fake game page (the real one needs the
  /// platform WebView, which does not exist in `flutter test`).
  final Widget Function()? pageBuilder;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Water-butt Craft',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark(useMaterial3: true),
      home: (pageBuilder ?? () => const GamePage())(),
    );
  }
}

class GamePage extends StatefulWidget {
  const GamePage({super.key});

  @override
  State<GamePage> createState() => _GamePageState();
}

class _GamePageState extends State<GamePage> {
  late final WebViewController controller;

  @override
  void initState() {
    super.initState();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    SystemChrome.setPreferredOrientations(const [
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
    // The whole game is bundled under assets/game (self-hosted three.js, PWA
    // manifest, service worker, IndexedDB save). The WebView serves it from an
    // https appassets origin, so storage and the service worker work offline.
    controller = WebViewController();
    unawaited(_initController());
  }

  Future<void> _initController() async {
    await controller.setJavaScriptMode(JavaScriptMode.unrestricted);
    await controller.setBackgroundColor(const Color(0xFF9CC9F5));
    // Native HTTPS for the real-place (digital twin) lookups: no WebView CORS
    // limit and a real User-Agent - the public Overpass mirrors reject both
    // generic agents and browser error responses without CORS headers.
    await controller.addJavaScriptChannel(
      'TwinBridge',
      onMessageReceived: (JavaScriptMessage msg) {
        unawaited(_handleTwinFetch(msg.message));
      },
    );
    await controller.loadFlutterAsset('assets/game/index.html');
  }

  Future<void> _handleTwinFetch(String message) async {
    Map<String, dynamic> req;
    try {
      req = jsonDecode(message) as Map<String, dynamic>;
    } catch (_) {
      return;
    }
    final id = req['id'];
    final url = req['url'];
    if (id == null || url is! String || !url.startsWith('https://')) return;
    final out = <String, dynamic>{'id': id};
    final client = HttpClient()
      ..connectionTimeout = const Duration(seconds: 20)
      ..userAgent =
          'WaterButtCraft/0.2 (educational voxel game; github.com/izdrail/waterbutt-craft)';
    try {
      final request =
          await client.getUrl(Uri.parse(url)).timeout(const Duration(seconds: 25));
      final response = await request.close().timeout(const Duration(seconds: 60));
      final body = await response
          .transform(utf8.decoder)
          .join()
          .timeout(const Duration(seconds: 60));
      out['status'] = response.statusCode;
      out['body'] = body;
    } catch (e) {
      out['error'] = e.toString();
    } finally {
      client.close();
    }
    unawaited(controller.runJavaScript(
      'window.__twinCb && window.__twinCb(${jsonEncode(id)}, ${jsonEncode(out)});',
    ));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF9CC9F5),
      body: SafeArea(child: WebViewWidget(controller: controller)),
    );
  }
}
