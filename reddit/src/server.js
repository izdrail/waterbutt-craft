import { context, createServer, getServerPort, realtime, reddit, redis } from '@devvit/web/server';
import {
  EDIT_MIN_MS, PRESENCE_MIN_MS, admit, channelFor, loadEdits, makeLimiter, normalisePostcode, saveEdit, validEdit, validPresence,
} from './mp-core.js';

const endpoint = '/internal/on/menu/new-post';
const presenceOk = makeLimiter(PRESENCE_MIN_MS);
const editOk = makeLimiter(EDIT_MIN_MS);
const budgetStore = { incr: (k) => redis.incrBy(k, 1), decr: (k) => redis.incrBy(k, -1), expire: (k, s) => redis.expire(k, s) };
const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body)); };
const readJson = (req) => new Promise((resolve) => {
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 2048) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve(null); } });
  req.on('error', () => resolve(null));
});
const editsKey = () => `wbc:edits:${context.postId}`;

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    if (req.method === 'POST' && url.pathname === endpoint) {
      // Devvit dispatches this internal route from the moderator-only menu item.
      const post = await reddit.submitCustomPost({
        title: 'Water-butt Craft',
        entry: 'default',
        textFallback: { text: 'Play this rainwater simulator in the Reddit app or on reddit.com.' },
      });
      return send(res, 200, { navigateTo: post.url });
    }
    if (!context.postId && url.pathname.startsWith('/api/')) return send(res, 400, { error: 'No post' });
    if (req.method === 'GET' && url.pathname === '/api/mp/state') {
      return send(res, 200, { channel: channelFor(context.postId), edits: await loadEdits(redis, editsKey()) });
    }
    if (req.method === 'POST' && url.pathname === '/api/mp/presence') {
      const msg = validPresence(await readJson(req));
      if (!msg) return send(res, 400, { error: 'Bad presence' });
      if (!presenceOk(`${context.postId}:${msg.id}`)) return send(res, 200, { ok: true, dropped: true });
      const gate = await admit(budgetStore, 'p', context.postId);
      if (!gate.ok) return send(res, 429, { error: 'Busy', retryMs: gate.retryMs });
      await realtime.send(channelFor(context.postId), msg);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/mp/edit') {
      const msg = validEdit(await readJson(req));
      if (!msg) return send(res, 400, { error: 'Bad edit' });
      if (!editOk(`${context.postId}:${msg.id}`)) return send(res, 429, { error: 'Slow down' });
      const gate = await admit(budgetStore, 'e', context.postId);
      if (!gate.ok) return send(res, 429, { error: 'Busy', retryMs: gate.retryMs });
      await saveEdit(redis, editsKey(), msg);
      await realtime.send(channelFor(context.postId), msg);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/postcode') {
      // Only the postcode area name is fetched, server-side, from the allow-listed postcodes.io domain.
      const pc = normalisePostcode(url.searchParams.get('q'));
      if (!pc) return send(res, 400, { error: 'Enter a UK postcode' });
      const r = await fetch(`https://api.postcodes.io/postcodes/${pc}`);
      if (!r.ok) return send(res, 404, { error: 'Postcode not found' });
      const j = (await r.json()).result || {};
      return send(res, 200, { postcode: j.postcode, district: j.admin_district, ward: j.admin_ward, region: j.region });
    }
    send(res, 404, { error: 'Not found' });
  } catch {
    send(res, 502, { showToast: { text: 'Request failed.', appearance: 'error' }, error: 'Request failed' });
  }
}).listen(getServerPort());
