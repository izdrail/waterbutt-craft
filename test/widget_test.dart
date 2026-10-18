import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:waterbutt_craft/main.dart';

void main() {
  testWidgets('app builds with the game page as home', (tester) async {
    await tester.pumpWidget(const WaterButtCraftApp(
      pageBuilder: () => Placeholder(key: Key('game-page')),
    ));
    expect(find.byType(MaterialApp), findsOneWidget);
    expect(find.byKey(const Key('game-page')), findsOneWidget);
  });

  test('version placeholder sanity', () {
    // Keeps `flutter test` honest about pure-Dart execution.
    expect('Water-butt Craft'.contains('butt'), isTrue);
  });
}
