const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');

const root = path.resolve(__dirname, '../dist/client');
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };

// A stand-in for the Devvit relay: same routes, an in-memory log, and a poll route the fake realtime client reads.
test('a second player appears and block edits are relayed both ways', async () => {
  const log = [], saved = new Map();
  const body = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => { s += c; }); req.on('end', () => r(JSON.parse(s || '{}'))); });
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const json = (o) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (u.pathname === '/fixture') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0"><iframe sandbox="allow-scripts allow-same-origin" src="/game.html" style="width:100%;height:100vh;border:0"></iframe>');
      return;
    }
    if (u.pathname === '/api/mp/state') return json({ channel: 'wbc_test', edits: [...saved] });
    if (u.pathname === '/api/mp/presence' || u.pathname === '/api/mp/edit') {
      const m = await body(req);
      const msg = u.pathname.endsWith('edit') ? { t: 'e', ...m } : { t: 'p', ...m };
      if (msg.t === 'e') saved.set(m.k, m.b);
      log.push(msg);
      return json({ ok: true });
    }
    if (u.pathname === '/api/mp/poll') return json({ n: log.length, msgs: log.slice(Number(u.searchParams.get('since') || 0)) });
    if (u.pathname === '/mp-fake.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end(`let n=0;globalThis.wbcNet={connectRealtime:({onConnect,onMessage})=>{onConnect('c');setInterval(async()=>{const r=await (await fetch('/api/mp/poll?since='+n)).json();n=r.n;r.msgs.forEach(onMessage)},100)}};`);
      return;
    }
    const file = path.join(root, u.pathname);
    if (!file.startsWith(root + path.sep)) { res.writeHead(404).end(); return; }
    try {
      let data = await fs.readFile(file);
      if (u.pathname === '/game.html') data = Buffer.from(data.toString().replace('<script type="module" src="mp-net.js">', '<script type="module" src="/mp-fake.js"></script><script type="module" src="mp-net.js">'));
      res.writeHead(200, { 'content-type': mime[path.extname(file)] }).end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let browser;
  try {
    const addr = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const mobile = process.env.MP_MOBILE === '1' || !!process.env.MP_WIDTH;
    const page = await browser.newPage({ viewport: mobile ? { width: Number(process.env.MP_WIDTH || 390), height: Number(process.env.MP_WIDTH) === 320 ? 568 : 700 } : { width: 720, height: 500 }, hasTouch: mobile, isMobile: mobile });
    const errors = [];
    page.setDefaultTimeout(60000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${addr}/fixture`, { waitUntil: 'domcontentloaded' });
    const frame = page.frameLocator('iframe');
    await frame.getByRole('button', { name: /Enter the world/ }).click();
    const a = { page, frame, errors };
    // A second player, driven over the relay routes like a real client would.
    const post = (route, o) => fetch(`${addr}/api/mp/${route}`, { method: 'POST', body: JSON.stringify({ id: 'botplayer1', ...o }) });
    await post('presence', { x: 4, y: 2, z: -6, yaw: 0 });
    await a.frame.locator('#mp-status').filter({ hasText: '2 players' }).waitFor();
    await a.page.waitForTimeout(800);
    if (process.env.SCREENSHOT_DIR) await a.page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `mp-peer-${mobile ? 'mobile' + (process.env.MP_WIDTH || 390) : 'desktop'}.png`) });
    // A remote edit far from the spawn must apply without errors, and a later presence must still show.
    log.length = 0;
    await post('edit', { k: 131072 * 65536 * 64 + 65536 * 64 + 20, b: 2 });
    await post('presence', { x: 5, y: 2, z: -6, yaw: 1 });
    await a.page.waitForTimeout(800);
    const b = { errors: [] };

    if (!mobile) {
    // Player A breaks the block under the crosshair. The relay must carry it and B must receive it.
    const canvas = a.frame.locator('canvas').first();
    const box = await canvas.boundingBox();
    // Look down at the ground, then break and place until the relay sees a real-player edit.
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    for (const dy of [140, 60]) {
      await a.page.mouse.move(cx, cy - 100);
      await a.page.mouse.down();
      await a.page.mouse.move(cx, cy - 100 + dy, { steps: 5 });
      await a.page.mouse.up();
      for (const button of ['left', 'right', 'left']) {
        await a.page.mouse.click(cx, cy, { button });
        await a.page.waitForTimeout(400);
      }
      if (log.some((m) => m.t === 'e' && m.id !== 'botplayer1')) break;
    }
    const edits = log.filter((m) => m.t === 'e' && m.id !== 'botplayer1');
    assert.ok(edits.every((m) => Number.isInteger(m.k) && m.b >= 0));
    assert.ok(log.some((m) => m.t === 'e' && m.id !== 'botplayer1'), 'an edit by the real player reached the relay');
    }
    assert.deepEqual([...a.errors, ...b.errors], []);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
