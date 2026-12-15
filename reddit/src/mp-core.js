// Pure validation and rate-limit helpers for the multiplayer relay. No Devvit imports, so node:test can run them.
export const MAX_EDIT_KEY = 131072 * 131072 * 64;
export const MAX_BLOCK = 63;
export const MAX_PERSISTED_EDITS = 4000;
export const PRESENCE_MIN_MS = 100;
export const EDIT_MIN_MS = 60;
export const POSTCODE_RE = /^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$/;

const ID_RE = /^[a-z0-9]{6,16}$/;
const num = (v, lim) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;

export function validPresence(b) {
  if (!b || typeof b !== 'object' || !ID_RE.test(b.id || '')) return null;
  if (![b.x, b.z].every((v) => num(v, 70000)) || !num(b.y, 400) || !num(b.yaw, 100)) return null;
  return { t: 'p', id: b.id, x: +b.x.toFixed(2), y: +b.y.toFixed(2), z: +b.z.toFixed(2), yaw: +b.yaw.toFixed(3) };
}

export function validEdit(b) {
  if (!b || typeof b !== 'object' || !ID_RE.test(b.id || '')) return null;
  if (!Number.isInteger(b.k) || b.k < 0 || b.k >= MAX_EDIT_KEY) return null;
  if (!Number.isInteger(b.b) || b.b < 0 || b.b > MAX_BLOCK) return null;
  return { t: 'e', id: b.id, k: b.k, b: b.b };
}

export function normalisePostcode(q) {
  const s = String(q || '').toUpperCase().replace(/\s+/g, '');
  return POSTCODE_RE.test(s) ? s : null;
}

// Per-key minimum interval limiter. Bounded so a long-lived server cannot grow without limit.
export function makeLimiter(minMs, max = 2000) {
  const last = new Map();
  return (key, now = Date.now()) => {
    const prev = last.get(key);
    if (prev !== undefined && now - prev < minMs) return false;
    if (last.size >= max) last.delete(last.keys().next().value);
    last.set(key, now);
    return true;
  };
}

export const channelFor = (postId) => `wbc_${String(postId || 'local').replace(/[^A-Za-z0-9]/g, '_')}`;

// ---- Shared send budget -------------------------------------------------------------------------
// Devvit documents 100 realtime messages per second per install. Client ids are random and untrusted,
// so the ceiling is counted per install and per post in Redis (one-second windows), never per id.
// Presence is dropped first; edits may use the headroom above the presence ceiling.
// Windows are fixed one-second buckets, so a burst straddling a boundary can reach twice the per-window
// total inside one rolling second. installTotal is therefore at most half of Devvit's 100 msg/s (2 x 45 = 90).
export const BUDGET = Object.freeze({ installPresence: 30, installTotal: 45, postPresence: 10, postTotal: 20 });

export async function admit(store, kind, postId, nowMs = Date.now(), b = BUDGET) {
  const sec = Math.floor(nowMs / 1000);
  const keys = {
    iTot: `wbc:rate:${sec}:i`, iPre: `wbc:rate:${sec}:ip`,
    pTot: `wbc:rate:${sec}:t:${postId}`, pPre: `wbc:rate:${sec}:tp:${postId}`,
  };
  const presence = kind === 'p';
  const taken = [];
  const take = async (key, limit) => {
    const n = await store.incr(key);
    if (n === 1) await store.expire(key, 3);
    taken.push(key);
    return n <= limit;
  };
  let ok = await take(keys.iTot, b.installTotal) && await take(keys.pTot, b.postTotal);
  if (ok && presence) ok = await take(keys.iPre, b.installPresence) && await take(keys.pPre, b.postPresence);
  if (!ok) {
    for (const k of taken) await store.decr(k); // rejected requests do not eat the budget of others
    return { ok: false, retryMs: 1000 - (nowMs % 1000) + 50 };
  }
  return { ok: true };
}

// ---- Edit persistence (Redis hash, replayed to late joiners) ------------------------------------
export async function saveEdit(hash, key, msg, cap = MAX_PERSISTED_EDITS) {
  const field = String(msg.k);
  if ((await hash.hLen(key)) >= cap && (await hash.hGet(key, field)) === undefined) return false;
  await hash.hSet(key, { [field]: String(msg.b) });
  return true;
}

export async function loadEdits(hash, key) {
  const all = (await hash.hGetAll(key)) || {};
  return Object.entries(all)
    .map(([k, b]) => [Number(k), Number(b)])
    .filter(([k, b]) => Number.isInteger(k) && k >= 0 && k < MAX_EDIT_KEY && Number.isInteger(b) && b >= 0 && b <= MAX_BLOCK);
}
