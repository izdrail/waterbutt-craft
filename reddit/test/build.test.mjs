import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const config = JSON.parse(read('devvit.json'));

test('both Reddit entrypoints and the moderator-only post creator ship', () => {
  for (const { entry } of Object.values(config.post.entrypoints)) {
    const html = read(`${config.post.dir}/${entry}`);
    for (const [, asset] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.ok(existsSync(new URL(`${config.post.dir}/${asset}`, root)), asset);
    }
    assert.doesNotMatch(html, /<script>|<style>|\sstyle=/);
  }
  assert.equal(config.menu.items.length, 1);
  assert.equal(config.menu.items[0].forUserType, 'moderator');
  assert.equal(config.triggers, undefined);
  assert.ok(read('dist/server/index.js').includes(config.menu.items[0].endpoint));
});

test('game does not ship external lookup code, PWA hooks, or pointer lock', () => {
  const game = read('dist/client/game.js');
  assert.doesNotMatch(game, /https?:\/\/|TwinBridge|requestPointerLock|serviceWorker/);
  // The only network calls are same-origin app routes.
  for (const [, target] of game.matchAll(/fetch\(\s*['"`]([^'"`]*)/g)) assert.match(target, /^\/api\//);
  assert.doesNotMatch(read('dist/client/game.html'), /postal-code|manifest\.webmanifest|Find buildings/);
  assert.deepEqual(config.permissions, {
    reddit: true, hideUserFromContext: true, realtime: true, redis: true,
    http: { enable: true, domains: ['api.postcodes.io'] },
  });
  assert.match(game, /wbc-reddit-save-1/);
});

test('multiplayer client and relay ship and use no outside host', () => {
  const game = read('dist/client/game.js');
  assert.match(game, /\/api\/mp\/presence/);
  assert.match(game, /\/api\/mp\/edit/);
  assert.match(read('dist/client/game.html'), /mp-net\.js/);
  assert.ok(existsSync(new URL('dist/client/mp-net.js', root)));
  const server = read('dist/server/index.js');
  for (const route of ['/api/mp/state', '/api/mp/presence', '/api/mp/edit', '/api/postcode']) assert.ok(server.includes(route), route);
  assert.deepEqual([...new Set(server.match(/https:\/\/[a-z.]+/g) || [])].filter((h) => !/postcodes\.io|reddit\.com|redditmedia|redditstatic|devvit/.test(h)), []);
});
