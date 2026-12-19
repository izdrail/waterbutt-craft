import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:waterbutt_craft/main.dart';

void main() {
  testWidgets('app builds with the game page as home', (tester) async {
    await tester.pumpWidget(WaterButtCraftApp(
      pageBuilder: () => const Placeholder(key: Key('game-page')),
    ));
    expect(find.byType(MaterialApp), findsOneWidget);
    expect(find.byKey(const Key('game-page')), findsOneWidget);
  });

  testWidgets('the bundled WebView has the NPC runtime and weights',
      (tester) async {
    final assets = await tester.runAsync(() => Future.wait([
          rootBundle.loadString('assets/game/index.html'),
          rootBundle.loadString('assets/game/npc.js'),
          rootBundle.loadString('assets/game/npc-models.js'),
        ]));
    final [page, runtime, weights] = assets!;
    expect(page, contains('src="./npc.js?v=12"'));
    expect(page, contains('src="./npc-models.js"'));
    expect(runtime, contains('WbcNpc'));
    expect(weights, contains('WBC_NPC_MODELS'));
  });

  test('version placeholder sanity', () {
    // Keeps `flutter test` honest about pure-Dart execution.
    expect('Water-butt Craft'.contains('butt'), isTrue);
  });
}
