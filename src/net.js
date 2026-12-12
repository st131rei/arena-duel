// PeerJS wrapper. `Peer` is a global from the CDN script; only referenced inside host/join
// so the pure helpers stay importable from Node tests.

export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PREFIX = 'arena-duel-';
const PING_MS = 1000;
const TIMEOUT_MS = 6000;
const PENDING_MS = 15000;
const JOIN_TIMEOUT_MS = 15000;

export function makeCode(rand = Math.random) {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
  return s;
}

export function peerId(code) {
  return PREFIX + code;
}

export function normalizeCode(str) {
  if (typeof str !== 'string') return null;
  const c = str.trim().toUpperCase();
  if (c.length !== 4) return null;
  for (const ch of c) if (!CODE_CHARS.includes(ch)) return null;
  return c;
}

function errorKind(err) {
  const t = err && err.type;
  if (t === 'unavailable-id') return 'unavailable-id';
  if (t === 'peer-unavailable') return 'peer-unavailable';
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'network';
  return 'other';
}

// Wrap an open DataConnection: heartbeat + watchdog so a vanished peer is noticed.
function wrap(peer, conn, handlers) {
  let closed = false;
  let lastRecv = Date.now();
  const finish = () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    try { conn.close(); } catch {}
    try { peer.destroy(); } catch {}
  };
  const timer = setInterval(() => {
    if (conn.open) conn.send({ t: 'ping' });
    if (Date.now() - lastRecv > TIMEOUT_MS) { finish(); handlers.onClose(); }
  }, PING_MS);
  conn.on('data', msg => {
    lastRecv = Date.now();
    if (msg && msg.t !== 'ping') handlers.onData(msg);
  });
  conn.on('close', () => { if (!closed) { finish(); handlers.onClose(); } });
  conn.on('error', () => { if (!closed) { finish(); handlers.onClose(); } });
  return {
    send(msg) { if (!closed && conn.open) conn.send(msg); },
    close: finish,
  };
}

// Resolves when a guest connects. handlers.onReady() fires once the room code is registered.
export function host(code, handlers) {
  return new Promise((resolve, reject) => {
    const peer = new Peer(peerId(code));
    let conn = null;
    peer.on('open', () => handlers.onReady && handlers.onReady());
    peer.on('connection', c => {
      if (conn) { // room is full: tell the joiner, then hang up
        c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); });
        return;
      }
      conn = c;
      let opened = false;
      // A guest whose connection never opens (e.g. ICE failure) must not lock the room.
      const drop = () => {
        if (opened || conn !== c) return;
        clearTimeout(pending);
        conn = null;
        try { c.close(); } catch {}
      };
      const pending = setTimeout(drop, PENDING_MS);
      c.on('close', drop);
      c.on('error', drop);
      c.on('open', () => {
        opened = true;
        clearTimeout(pending);
        c.send({ t: 'hello' });
        resolve(wrap(peer, c, handlers));
      });
    });
    peer.on('error', err => {
      const kind = errorKind(err);
      if (!conn) { peer.destroy(); reject(kind); }
      else handlers.onError && handlers.onError(kind);
    });
  });
}

export function join(code, handlers) {
  return new Promise((resolve, reject) => {
    const peer = new Peer();
    let done = false;
    const fail = kind => { if (done) return; done = true; clearTimeout(timer); peer.destroy(); reject(kind); };
    peer.on('open', () => {
      const c = peer.connect(peerId(code), { serialization: 'json' });
      // Wait for the host's first word: 'hello' = seated, 'full' = room taken.
      const first = msg => {
        if (!msg || msg.t === 'ping') return;
        c.off('data', first);
        if (msg.t === 'full') { try { c.close(); } catch {} fail('full'); return; }
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(wrap(peer, c, handlers));
      };
      c.on('data', first);
    });
    peer.on('error', err => fail(errorKind(err)));
    const timer = setTimeout(() => fail('timeout'), JOIN_TIMEOUT_MS);
  });
}
