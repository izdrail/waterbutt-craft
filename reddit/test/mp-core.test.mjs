import assert from 'node:assert/strict';
import test from 'node:test';
import { channelFor, makeLimiter, normalisePostcode, validEdit, validPresence } from '../src/mp-core.js';

test('presence validation accepts sane poses and rounds them', () => {
  assert.deepEqual(validPresence({ id: 'abc123xyz', x: 1.234, y: 2, z: -3, yaw: 1.5 }), { t: 'p', id: 'abc123xyz', x: 1.23, y: 2, z: -3, yaw: 1.5 });
});
test('presence validation rejects bad ids, NaN, huge values and extra types', () => {
  for (const bad of [null, {}, { id: 'A!', x: 0, y: 0, z: 0, yaw: 0 }, { id: 'abc123', x: NaN, y: 0, z: 0, yaw: 0 }, { id: 'abc123', x: 1e9, y: 0, z: 0, yaw: 0 }, { id: 'abc123', x: '1', y: 0, z: 0, yaw: 0 }]) {
    assert.equal(validPresence(bad), null);
  }
});
test('edit validation bounds key and block', () => {
  assert.ok(validEdit({ id: 'abc123', k: 5, b: 0 }));
  assert.ok(validEdit({ id: 'abc123', k: 5, b: 63 }));
  for (const bad of [{ id: 'abc123', k: -1, b: 1 }, { id: 'abc123', k: 1.5, b: 1 }, { id: 'abc123', k: 5, b: 64 }, { id: 'abc123', k: 1e15, b: 1 }, { id: 'abc123', k: 1, b: 'x' }]) {
    assert.equal(validEdit(bad), null);
  }
});
test('the extra fields of an edit are dropped', () => {
  assert.deepEqual(validEdit({ id: 'abc123', k: 5, b: 1, evil: 'x' }), { t: 'e', id: 'abc123', k: 5, b: 1 });
});
test('postcodes normalise and reject path tricks', () => {
  assert.equal(normalisePostcode('ss12 0ax'), 'SS120AX');
  assert.equal(normalisePostcode('E8 3PN'), 'E83PN');
  for (const bad of ['', '../x', 'SS12 0AX/../a', 'hello', 'SS12 0AX?x=1']) assert.equal(normalisePostcode(bad), null);
});
test('limiter enforces the minimum interval per key and stays bounded', () => {
  const ok = makeLimiter(100, 3);
  assert.equal(ok('a', 0), true);
  assert.equal(ok('a', 50), false);
  assert.equal(ok('a', 100), true);
  for (const k of ['b', 'c', 'd', 'e']) ok(k, 0);
  assert.equal(ok('a', 100), true); // evicted, so allowed again
});
test('channel names are safe', () => {
  assert.equal(channelFor('t3_abc-1'), 'wbc_t3_abc_1');
  assert.equal(channelFor(undefined), 'wbc_local');
});
