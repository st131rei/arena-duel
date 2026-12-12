import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { host, join } from '../src/net.js';

// Minimal in-memory fake of the PeerJS API surface net.js uses.
class Emitter {
  constructor() { this.l = {}; }
  on(e, f) { (this.l[e] ||= []).push(f); return this; }
  off(e, f) { this.l[e] = (this.l[e] || []).filter(x => x !== f); return this; }
  emit(e, ...a) { for (const f of [...(this.l[e] || [])]) f(...a); }
}
let registry, autoOpen;
class FakeConn extends Emitter {
  constructor() { super(); this.open = false; this.other = null; }
  send(m) { const o = this.other; queueMicrotask(() => o.emit('data', JSON.parse(JSON.stringify(m)))); }
  close() { if (!this.open) return; this.open = false; this.emit('close'); this.other.open && this.other.close(); }
}
class FakePeer extends Emitter {
  constructor(id) {
    super();
    this.id = id || 'anon' + Math.random();
    queueMicrotask(() => { registry.set(this.id, this); this.emit('open', this.id); });
  }
  connect(id) {
    const mine = new FakeConn(), theirs = new FakeConn();
    mine.other = theirs; theirs.other = mine;
    queueMicrotask(() => {
      const target = registry.get(id);
      if (!target) return this.emit('error', { type: 'peer-unavailable' });
      target.emit('connection', theirs);
      if (autoOpen) queueMicrotask(() => { mine.open = theirs.open = true; theirs.emit('open'); mine.emit('open'); });
    });
    return mine;
  }
  destroy() {}
}
const H = () => ({ onData() {}, onClose() {}, onError() {}, onReady() {} });
beforeEach(() => { registry = new Map(); autoOpen = true; globalThis.Peer = FakePeer; });

test('third joiner to a full room is rejected with "full"', async () => {
  const hostP = host('ABCD', H());
  await new Promise(r => setTimeout(r, 5));
  const g1 = await join('ABCD', H());
  await hostP;
  await assert.rejects(join('ABCD', H()), k => k === 'full');
  g1.close();
});

test('a guest connection that never opens frees the room', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const hostP = host('WXYZ', H());
  await new Promise(r => queueMicrotask(r)); await new Promise(r => queueMicrotask(r));
  autoOpen = false;
  join('WXYZ', H()).catch(() => {});
  for (let i = 0; i < 6; i++) await new Promise(r => queueMicrotask(r));
  t.mock.timers.tick(20000);
  t.mock.timers.reset();
  autoOpen = true;
  const g = await join('WXYZ', H());
  const conn = await hostP;
  assert.ok(conn && g);
  g.close();
});
