// Pure game simulation. Run only on the host; the guest renders snapshots.

export const CONFIG = {
  W: 960, H: 600,
  PLAYER_R: 16, SPEED: 240,
  BULLET_SPEED: 640, BULLET_R: 5, FIRE_COOLDOWN: 0.25,
  DASH_DIST: 140, DASH_COOLDOWN: 1.5,
  HP: 3, WIN_ROUNDS: 3, ROUND_PAUSE: 1.5,
  MAX_DT: 0.05,
};

const T = 20; // outer wall thickness
export const WALLS = [
  { x: 0, y: 0, w: CONFIG.W, h: T },
  { x: 0, y: CONFIG.H - T, w: CONFIG.W, h: T },
  { x: 0, y: 0, w: T, h: CONFIG.H },
  { x: CONFIG.W - T, y: 0, w: T, h: CONFIG.H },
  { x: 450, y: 250, w: 60, h: 100 },
  { x: 240, y: 120, w: 40, h: 120 },
  { x: 680, y: 360, w: 40, h: 120 },
  { x: 240, y: 360, w: 40, h: 120 },
  { x: 680, y: 120, w: 40, h: 120 },
];

const SPAWNS = [
  { x: 120, y: 300, aim: 0 },
  { x: CONFIG.W - 120, y: 300, aim: Math.PI },
];

function spawnPlayer(i) {
  const s = SPAWNS[i];
  return { x: s.x, y: s.y, aim: s.aim, hp: CONFIG.HP, fireCd: 0, dashCd: 0 };
}

export function createState() {
  return {
    players: [spawnPlayer(0), spawnPlayer(1)],
    bullets: [],
    score: [0, 0],
    phase: 'playing',
    timer: 0,
    winner: null,
    lastRoundWinner: null,
    tick: 0,
  };
}

export function emptyInput() {
  return { up: false, down: false, left: false, right: false, fire: false, dash: false, aim: 0 };
}

function startRound(state) {
  state.players = [spawnPlayer(0), spawnPlayer(1)];
  state.bullets = [];
  state.phase = 'playing';
  state.timer = 0;
}

export function resetMatch(state) {
  startRound(state);
  state.score = [0, 0];
  state.winner = null;
}

// Push a circle out of every wall it overlaps.
function resolveWalls(p, r) {
  for (const w of WALLS) {
    const cx = Math.max(w.x, Math.min(p.x, w.x + w.w));
    const cy = Math.max(w.y, Math.min(p.y, w.y + w.h));
    const dx = p.x - cx, dy = p.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = cx + (dx / d) * r;
      p.y = cy + (dy / d) * r;
    } else {
      // Center inside the rect: push out along the shortest axis.
      const opts = [
        [p.x - w.x, () => { p.x = w.x - r; }],
        [w.x + w.w - p.x, () => { p.x = w.x + w.w + r; }],
        [p.y - w.y, () => { p.y = w.y - r; }],
        [w.y + w.h - p.y, () => { p.y = w.y + w.h + r; }],
      ];
      opts.sort((a, b) => a[0] - b[0])[0][1]();
    }
  }
}

function circleInWall(x, y, r) {
  return WALLS.some(w => {
    const cx = Math.max(w.x, Math.min(x, w.x + w.w));
    const cy = Math.max(w.y, Math.min(y, w.y + w.h));
    return (x - cx) ** 2 + (y - cy) ** 2 < r * r;
  });
}

function moveDir(inp) {
  let dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  let dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
  const len = Math.hypot(dx, dy);
  return len ? { dx: dx / len, dy: dy / len, moving: true } : { dx: 0, dy: 0, moving: false };
}

function updatePlayer(p, inp, dt, idx, state) {
  const C = CONFIG;
  // Prefer the raw mouse point so aim is computed from the authoritative position.
  p.aim = typeof inp.ax === 'number' && typeof inp.ay === 'number'
    ? Math.atan2(inp.ay - p.y, inp.ax - p.x)
    : inp.aim;
  p.fireCd = Math.max(0, p.fireCd - dt);
  p.dashCd = Math.max(0, p.dashCd - dt);
  const m = moveDir(inp);

  if (inp.dash && p.dashCd <= 0) {
    const dx = m.moving ? m.dx : Math.cos(p.aim);
    const dy = m.moving ? m.dy : Math.sin(p.aim);
    const n = 16;
    for (let i = 0; i < n; i++) {
      p.x += (dx * C.DASH_DIST) / n;
      p.y += (dy * C.DASH_DIST) / n;
      resolveWalls(p, C.PLAYER_R);
    }
    p.dashCd = C.DASH_COOLDOWN;
  }

  if (m.moving) {
    p.x += m.dx * C.SPEED * dt;
    p.y += m.dy * C.SPEED * dt;
    resolveWalls(p, C.PLAYER_R);
  }

  if (inp.fire && p.fireCd <= 0) {
    const off = C.PLAYER_R + C.BULLET_R + 1;
    state.bullets.push({
      x: p.x + Math.cos(p.aim) * off,
      y: p.y + Math.sin(p.aim) * off,
      vx: Math.cos(p.aim) * C.BULLET_SPEED,
      vy: Math.sin(p.aim) * C.BULLET_SPEED,
      owner: idx,
    });
    p.fireCd = C.FIRE_COOLDOWN;
  }
}

function updateBullets(state, dt) {
  const C = CONFIG;
  const alive = [];
  for (const b of state.bullets) {
    const dist = Math.hypot(b.vx, b.vy) * dt;
    const n = Math.max(1, Math.ceil(dist / 8));
    let dead = false;
    for (let i = 0; i < n && !dead; i++) {
      b.x += (b.vx * dt) / n;
      b.y += (b.vy * dt) / n;
      if (circleInWall(b.x, b.y, C.BULLET_R)) { dead = true; break; }
      state.players.forEach((p, idx) => {
        if (dead || idx === b.owner || p.hp <= 0) return;
        if (Math.hypot(p.x - b.x, p.y - b.y) < C.PLAYER_R + C.BULLET_R) {
          p.hp -= 1;
          dead = true;
        }
      });
    }
    if (!dead) alive.push(b);
  }
  state.bullets = alive;
}

function checkRoundEnd(state) {
  const loser = state.players.findIndex(p => p.hp <= 0);
  if (loser < 0) return;
  const w = 1 - loser;
  state.score[w] += 1;
  state.lastRoundWinner = w;
  state.bullets = [];
  if (state.score[w] >= CONFIG.WIN_ROUNDS) {
    state.phase = 'matchEnd';
    state.winner = w;
  } else {
    state.phase = 'roundEnd';
    state.timer = CONFIG.ROUND_PAUSE;
  }
}

export function step(state, inputs, dt) {
  dt = Math.min(dt, CONFIG.MAX_DT);
  state.tick += 1;
  if (state.phase === 'roundEnd') {
    state.timer -= dt;
    if (state.timer <= 0) startRound(state);
    return;
  }
  if (state.phase !== 'playing') return;
  state.players.forEach((p, i) => updatePlayer(p, inputs[i], dt, i, state));
  updateBullets(state, dt);
  checkRoundEnd(state);
}
