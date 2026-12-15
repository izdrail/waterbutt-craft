import assert from 'node:assert/strict';
import test from 'node:test';
import { BUDGET, admit, loadEdits, saveEdit } from '../src/mp-core.js';

// In-memory stand-in for Redis counters, one store per install.
const memStore = () => {
  const m = new Map(), exp = [];
  return { m, exp, incr: async (k) => { m.set(k, (m.get(k) || 0) + 1); return m.get(k); }, decr: async (k) => { m.set(k, m.get(k) - 1); }, expire: async (k, s) => { exp.push([k, s]); } };
};

test('install-wide ceiling holds across many rooms and rotating client ids', async () => {
  const store = memStore(), now = 1_000_000;
  let presence = 0, edits = 0;
  // 8 rooms, 300 requests each in the same second. Client ids do not matter to the budget.
  for (let i = 0; i < 300; i++) for (let room = 0; room < 8; room++) {
    if ((await admit(store, 'p', `t3_room${room}`, now)).ok) presence++;
  }
  for (let i = 0; i < 300; i++) for (let room = 0; room < 8; room++) {
    if ((await admit(store, 'e', `t3_room${room}`, now)).ok) edits++;
  }
  assert.ok(presence <= BUDGET.installPresence, `presence ${presence}`);
  assert.ok(presence + edits <= BUDGET.installTotal, `total ${presence + edits}`);
  assert.ok(2 * BUDGET.installTotal < 100, 'even a window-boundary burst stays under the documented 100 msg/s');
  assert.ok(edits > 0, 'edits still get through once presence has used its share');
});

test('one busy room cannot starve another', async () => {
  const store = memStore(), now = 5_000_000;
  let busy = 0;
  for (let i = 0; i < 200; i++) if ((await admit(store, 'p', 't3_busy', now)).ok) busy++;
  assert.equal(busy, BUDGET.postPresence);
  assert.equal((await admit(store, 'p', 't3_quiet', now)).ok, true);
  assert.equal((await admit(store, 'e', 't3_quiet', now)).ok, true);
});

test('rejections hand back a retry hint and do not consume budget; the next second resets', async () => {
  const store = memStore(), now = 9_000_250;
  for (let i = 0; i < BUDGET.postPresence; i++) await admit(store, 'p', 't3_a', now);
  const over = await admit(store, 'p', 't3_a', now);
  assert.equal(over.ok, false);
  assert.ok(over.retryMs > 0 && over.retryMs <= 1100);
  assert.equal(store.m.get(`wbc:rate:${Math.floor(now / 1000)}:tp:t3_a`), BUDGET.postPresence);
  assert.equal((await admit(store, 'p', 't3_a', now + 1000)).ok, true);
  assert.ok(store.exp.length > 0 && store.exp.every(([, s]) => s <= 3), 'window keys expire');
});

const memHash = () => {
  const h = new Map();
  return {
    hLen: async (k) => (h.get(k) || new Map()).size,
    hGet: async (k, f) => (h.get(k) || new Map()).get(f),
    hSet: async (k, o) => { const m = h.get(k) || new Map(); for (const [f, v] of Object.entries(o)) m.set(f, v); h.set(k, m); },
    hGetAll: async (k) => Object.fromEntries(h.get(k) || []),
  };
};

test('Redis edit state replays per post, latest value wins, and respects the cap', async () => {
  const hash = memHash();
  await saveEdit(hash, 'wbc:edits:A', { k: 10, b: 3 });
  await saveEdit(hash, 'wbc:edits:A', { k: 10, b: 0 });
  await saveEdit(hash, 'wbc:edits:A', { k: 11, b: 2 });
  await saveEdit(hash, 'wbc:edits:B', { k: 99, b: 5 });
  assert.deepEqual((await loadEdits(hash, 'wbc:edits:A')).sort((x, y) => x[0] - y[0]), [[10, 0], [11, 2]]);
  assert.deepEqual(await loadEdits(hash, 'wbc:edits:B'), [[99, 5]]);
  assert.equal(await saveEdit(hash, 'wbc:edits:C', { k: 1, b: 1 }, 1), true);
  assert.equal(await saveEdit(hash, 'wbc:edits:C', { k: 2, b: 1 }, 1), false, 'new key refused at cap');
  assert.equal(await saveEdit(hash, 'wbc:edits:C', { k: 1, b: 4 }, 1), true, 'existing key still updates');
});

test('replay drops corrupt stored values', async () => {
  const hash = memHash();
  await hash.hSet('k', { '5': '1', 'x': '1', '6': '999', '-1': '1' });
  assert.deepEqual(await loadEdits(hash, 'k'), [[5, 1]]);
});

test('a burst straddling a window boundary stays under 100 messages in any rolling second', async () => {
  const store = memStore();
  const times = [];
  // Hammer the end of one second and the start of the next from many rooms, the worst case for fixed windows.
  for (const base of [7_000_000, 7_001_000]) {
    for (let ms = base - 5; ms < base + 5; ms++) {
      for (let room = 0; room < 20; room++) {
        for (const kind of ['p', 'e']) if ((await admit(store, kind, `t3_r${room}`, ms)).ok) times.push(ms);
      }
    }
  }
  const worst = Math.max(...times.map((t) => times.filter((u) => u >= t && u < t + 1000).length));
  assert.ok(worst < 100, `worst rolling second ${worst}`);
  assert.ok(worst <= 2 * BUDGET.installTotal);
});

test('concurrent requests never admit more than the window limit', async () => {
  const store = memStore(), now = 3_000_000;
  const results = await Promise.all(Array.from({ length: 500 }, (_, i) => admit(store, i % 3 ? 'p' : 'e', `t3_c${i % 7}`, now)));
  assert.ok(results.filter((r) => r.ok).length <= BUDGET.installTotal);
});
