// Realtime multiplayer for the Reddit edition. Injected into the shared game script, so it can see
// edits, set, del, CH, cid, rebuild, scene, T, P, toast and $. Network goes only to this app's own /api
// routes and Devvit realtime; there is no outside host and no Reddit identity.
const MP = (() => {
  const me = (crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), '')).slice(0, 10).padEnd(6, 'x');
  const peers = new Map();
  let remote = false, live = false;
  let backoff = 1, pausedUntil = 0;
  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then(async (r) => {
      if (r.status === 429) {
        const j = await r.json().catch(() => ({}));
        backoff = Math.min(backoff * 2, 8);
        pausedUntil = performance.now() + Math.min(Number(j.retryMs) || 1000, 3000);
        return false;
      }
      if (r.ok) backoff = 1;
      return r.ok;
    })
    .catch(() => false);
  // Edits are never silently lost to backpressure: they queue (bounded) and retry once the server allows.
  const queue = [];
  let flushing = false;
  async function flush() {
    if (flushing) return;
    flushing = true;
    while (queue.length) {
      const wait = pausedUntil - performance.now();
      if (wait > 0) { await new Promise((r) => setTimeout(r, wait)); continue; }
      const e = queue[0];
      if (await post('/api/mp/edit', { id: me, k: e.k, b: e.b })) queue.shift();
      else await new Promise((r) => setTimeout(r, 250));
      await new Promise((r) => setTimeout(r, 70));
    }
    flushing = false;
  }
  const hue = (id) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return new T.Color().setHSL(h / 360, .7, .55); };
  const status = (text) => { const el = $('mp-status'); if (el) el.textContent = text; };

  function applyEdit(k, b) {
    const y = k % 64 - 16, r = Math.floor(k / 64), z = r % 131072 - 65536, x = Math.floor(r / 131072) - 65536;
    remote = true;
    try {
      if (b) set(x, y, z, b); else del(x, y, z);
      edits.set(k, b);
    } finally { remote = false; }
    const c = CH.get(cid(x, z));
    if (c) { c.s = 1; rebuild(x, z); }
    dirty = 1;
  }

  // Broadcast local edits. The shared game writes every placed or broken block to the edits map.
  const origSet = edits.set.bind(edits);
  edits.set = (k, b) => {
    const res = origSet(k, b);
    if (!remote && live) {
      const last = queue[queue.length - 1];
      if (last && last.k === k) last.b = b; else if (queue.length < 60) queue.push({ k, b });
      flush();
    }
    return res;
  };

  function avatar(id) {
    const g = new T.Group(), col = hue(id);
    const body = new T.Mesh(new T.BoxGeometry(.6, .9, .35), new T.MeshBasicMaterial({ color: col }));
    body.position.y = .45;
    const head = new T.Mesh(new T.BoxGeometry(.4, .4, .4), new T.MeshBasicMaterial({ color: 0xf1c9a5 }));
    head.position.y = 1.1;
    g.add(body, head);
    scene.add(g);
    return g;
  }

  function onMessage(m) {
    if (!m || m.id === me) return;
    if (m.t === 'e') { applyEdit(m.k, m.b); return; }
    if (m.t !== 'p') return;
    let p = peers.get(m.id);
    if (!p) {
      if (peers.size >= 12) return;
      p = { mesh: avatar(m.id), tx: m.x, ty: m.y, tz: m.z, yaw: m.yaw, seen: 0 };
      p.mesh.position.set(m.x, m.y - 1.6, m.z);
      peers.set(m.id, p);
      status(`${peers.size + 1} players`);
    }
    Object.assign(p, { tx: m.x, ty: m.y, tz: m.z, yaw: m.yaw, seen: performance.now() });
  }

  function tick() {
    requestAnimationFrame(tick);
    const now = performance.now();
    for (const [id, p] of peers) {
      if (now - p.seen > 6000) {
        scene.remove(p.mesh);
        p.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
        peers.delete(id);
        status(peers.size ? `${peers.size + 1} players` : 'Solo');
        continue;
      }
      p.mesh.position.x += (p.tx - p.mesh.position.x) * .25;
      p.mesh.position.y += (p.ty - 1.6 - p.mesh.position.y) * .25;
      p.mesh.position.z += (p.tz - p.mesh.position.z) * .25;
      p.mesh.rotation.y = p.yaw;
    }
  }

  let lastPose = '';
  function presenceLoop() {
    // Stay under Devvit's 100 messages per second per install by slowing down as the room fills.
    const wait = Math.max(200, 150 * (peers.size + 1)) * backoff;
    setTimeout(presenceLoop, wait);
    if (!live || document.hidden || performance.now() < pausedUntil) return;
    const pose = `${P.x.toFixed(1)},${P.y.toFixed(1)},${P.z.toFixed(1)},${P.yaw.toFixed(2)}`;
    if (pose === lastPose && Math.random() > .2) return; // idle heartbeat roughly once per second
    lastPose = pose;
    post('/api/mp/presence', { id: me, x: P.x, y: P.y, z: P.z, yaw: P.yaw });
  }

  async function start() {
    const net = globalThis.wbcNet;
    if (!net) { status('Solo'); return; }
    try {
      const r = await fetch('/api/mp/state');
      if (!r.ok) throw new Error('state');
      const { channel, edits: saved } = await r.json();
      for (const [k, b] of saved || []) applyEdit(k, b);
      net.connectRealtime({
        channel,
        onConnect: () => { live = true; status('Solo'); },
        onDisconnect: () => { live = false; status('Offline'); },
        onMessage,
      });
      tick();
      presenceLoop();
    } catch { status('Solo'); }
  }

  $('start').addEventListener('click', start, { once: true });
  const bar = $('mp-bar');
  const closeBar = () => bar.classList.remove('open');
  $('reddit-pc-open').onclick = () => { bar.classList.add('open'); $('reddit-pc').focus(); };
  $('reddit-pc-x').onclick = closeBar;
  $('reddit-pc').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('reddit-pc-go').click(); if (e.key === 'Escape') closeBar(); });
  $('reddit-pc-go').onclick = async () => {
    const q = $('reddit-pc').value;
    closeBar();
    try {
      const r = await fetch('/api/postcode?q=' + encodeURIComponent(q));
      const j = await r.json();
      toast(r.ok ? `${j.postcode}: ${[j.ward, j.district].filter(Boolean).join(', ')}` : (j.error || 'Not found'));
    } catch { toast('Postcode lookup unavailable here'); }
  };
  return { me, peers };
})();
