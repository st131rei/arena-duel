import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, WALLS, createState, emptyInput, step, resetMatch } from '../src/sim.js';

const C = CONFIG;
const idle = () => [emptyInput(), emptyInput()];

function circleHitsWall(p) {
  return WALLS.some(w => {
    const cx = Math.max(w.x, Math.min(p.x, w.x + w.w));
    const cy = Math.max(w.y, Math.min(p.y, w.y + w.h));
    return (p.x - cx) ** 2 + (p.y - cy) ** 2 < (C.PLAYER_R - 0.01) ** 2;
  });
}

test('createState places players on opposite sides', () => {
  const s = createState();
  assert.ok(s.players[0].x < C.W / 2 && C.W / 2 < s.players[1].x);
  assert.equal(s.players[0].hp, 3);
  assert.equal(s.players[1].hp, 3);
  assert.equal(s.phase, 'playing');
  assert.deepEqual(s.score, [0, 0]);
});

test('movement moves player and is blocked by walls', () => {
  const s = createState();
  const x0 = s.players[0].x;
  const inp = idle();
  inp[0].right = true;
  step(s, inp, 0.05);
  assert.ok(s.players[0].x > x0);
  inp[0].right = false;
  inp[0].up = true;
  for (let i = 0; i < 200; i++) step(s, inp, 0.05);
  assert.ok(!circleHitsWall(s.players[0]));
  assert.ok(s.players[0].y >= 20 + C.PLAYER_R - 0.01);
});

test('fire spawns bullet with cooldown', () => {
  const s = createState();
  const inp = idle();
  inp[0].fire = true;
  step(s, inp, 1 / 60);
  step(s, inp, 1 / 60);
  assert.equal(s.bullets.length, 1);
  assert.equal(s.bullets[0].owner, 0);
});

test('bullet hit reduces hp and is removed', () => {
  const s = createState();
  s.players[0].x = 100; s.players[0].y = 60;
  s.players[1].x = 300; s.players[1].y = 60;
  const inp = idle();
  inp[0].fire = true;
  inp[0].aim = 0;
  step(s, inp, 1 / 60);
  inp[0].fire = false;
  for (let i = 0; i < 30; i++) step(s, inp, 1 / 60);
  assert.equal(s.players[1].hp, 2);
  assert.equal(s.bullets.length, 0);
});

test('bullet removed on wall hit', () => {
  const s = createState();
  s.players[0].x = 100; s.players[0].y = 60;
  const inp = idle();
  inp[0].fire = true;
  inp[0].aim = Math.PI; // toward left wall
  step(s, inp, 1 / 60);
  inp[0].fire = false;
  for (let i = 0; i < 30; i++) step(s, inp, 1 / 60);
  assert.equal(s.bullets.length, 0);
  assert.equal(s.players[1].hp, 3);
});

test('dash does not pass through walls', () => {
  const s = createState();
  s.players[0].x = 20 + C.PLAYER_R + 1; s.players[0].y = 60;
  const inp = idle();
  inp[0].dash = true;
  inp[0].left = true;
  step(s, inp, 1 / 60);
  assert.ok(!circleHitsWall(s.players[0]));
  assert.ok(s.players[0].x >= 20 + C.PLAYER_R - 0.01);
});

test('dash moves DASH_DIST in open space and has cooldown', () => {
  const s = createState();
  s.players[0].x = 400; s.players[0].y = 60;
  const inp = idle();
  inp[0].dash = true;
  inp[0].aim = 0;
  step(s, inp, 1 / 60);
  assert.ok(Math.abs(s.players[0].x - (400 + C.DASH_DIST)) < 1);
  const x1 = s.players[0].x;
  step(s, inp, 1 / 60);
  assert.ok(Math.abs(s.players[0].x - x1) < 1);
});

test('step clamps large dt', () => {
  const s = createState();
  s.players[0].x = 100; s.players[0].y = 60;
  const inp = idle();
  inp[0].fire = true;
  inp[0].aim = 0;
  step(s, inp, 1 / 60);
  const bx = s.bullets[0].x;
  inp[0].fire = false;
  step(s, inp, 5);
  assert.ok(s.bullets[0].x - bx <= C.BULLET_SPEED * 0.05 + 1e-6);
});

test('hp 0 gives round to other player and enters roundEnd', () => {
  const s = createState();
  s.players[1].hp = 0;
  step(s, idle(), 1 / 60);
  assert.deepEqual(s.score, [1, 0]);
  assert.equal(s.phase, 'roundEnd');
  assert.equal(s.lastRoundWinner, 0);
});

test('new round clears bullets and resets hp/positions', () => {
  const s = createState();
  const start = { x: s.players[0].x, y: s.players[0].y };
  s.players[0].x = 400;
  s.players[0].hp = 1;
  s.bullets.push({ x: 500, y: 60, vx: 0, vy: 0, owner: 0 });
  s.players[1].hp = 0;
  step(s, idle(), 1 / 60);
  for (let i = 0; i < Math.ceil(C.ROUND_PAUSE * 60) + 2; i++) step(s, idle(), 1 / 60);
  assert.equal(s.phase, 'playing');
  assert.equal(s.bullets.length, 0);
  assert.equal(s.players[0].hp, 3);
  assert.equal(s.players[1].hp, 3);
  assert.equal(s.players[0].x, start.x);
  assert.equal(s.players[0].y, start.y);
});

test('third round win sets matchEnd and winner', () => {
  const s = createState();
  s.score = [0, 2];
  s.players[0].hp = 0;
  step(s, idle(), 1 / 60);
  assert.equal(s.phase, 'matchEnd');
  assert.equal(s.winner, 1);
  assert.deepEqual(s.score, [0, 3]);
});

test('resetMatch restores score 0-0 and playing', () => {
  const s = createState();
  s.score = [3, 1]; s.phase = 'matchEnd'; s.winner = 0;
  resetMatch(s);
  assert.deepEqual(s.score, [0, 0]);
  assert.equal(s.phase, 'playing');
  assert.equal(s.winner, null);
});

test('aim point (ax, ay) overrides aim angle using authoritative position', () => {
  const s = createState();
  s.players[1].x = 500; s.players[1].y = 100;
  const inp = idle();
  inp[1].aim = 0;           // stale angle from the guest
  inp[1].ax = 500; inp[1].ay = 300; // mouse straight below the true position
  inp[1].fire = true;
  step(s, inp, 1 / 60);
  assert.ok(Math.abs(s.players[1].aim - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(s.bullets[0].vx) < 1e-6);
});
