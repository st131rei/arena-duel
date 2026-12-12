import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCode, peerId, normalizeCode, CODE_CHARS } from '../src/net.js';

test('makeCode length and charset', () => {
  for (let i = 0; i < 200; i++) {
    const c = makeCode();
    assert.equal(c.length, 4);
    for (const ch of c) assert.ok(CODE_CHARS.includes(ch), ch);
  }
  assert.ok(!/[01OI]/.test(CODE_CHARS));
});

test('makeCode uses injected rand', () => {
  assert.equal(makeCode(() => 0), CODE_CHARS[0].repeat(4));
});

test("normalizeCode accepts ' abcd ' -> 'ABCD'", () => {
  assert.equal(normalizeCode(' abcd '), 'ABCD');
});

test("normalizeCode rejects 'AB0O' and 'ABC'", () => {
  assert.equal(normalizeCode('AB0O'), null);
  assert.equal(normalizeCode('ABC'), null);
  assert.equal(normalizeCode(''), null);
  assert.equal(normalizeCode(null), null);
});

test('peerId format', () => {
  assert.equal(peerId('ABCD'), 'arena-duel-ABCD');
});
