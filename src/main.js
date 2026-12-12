import { createState, emptyInput, step, resetMatch } from './sim.js';
import { render } from './render.js';
import { createInput } from './input.js';
import { makeCode, normalizeCode, host, join } from './net.js';

const SIM_DT = 1 / 60;
const $ = id => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const input = createInput(canvas);
const params = new URLSearchParams(location.search);
const SCREENS = ['screen-title', 'screen-wait', 'screen-msg', 'screen-end'];

function show(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
}

function backToTitle() {
  location.href = location.pathname; // fresh page = clean peer/loop state
}

function showMessage(text) {
  show('screen-msg');
  $('msg-text').textContent = text;
}

const ERR_TEXT = {
  'peer-unavailable': '部屋が見つかりません。コードを確認してね',
  'network': 'サーバーに繋がりませんでした。ネットを確認してね',
  'timeout': '接続できませんでした。もう一度試してね',
  'full': 'その部屋はもう対戦中です',
  'unavailable-id': '部屋を作れませんでした。もう一度試してね',
  'other': '接続エラーが起きました',
};

// ---------- match (shared by host and guest) ----------

function startMatch(conn, isHost) {
  show(null);
  const myIndex = isHost ? 0 : 1;
  let state = createState();
  let running = true;
  let rematch = { me: false, foe: false };
  let shownEnd = false;
  window.__debug = () => state; // handy for console poking / e2e

  // guest-side interpolation buffers
  let prev = null, curr = null, currAt = 0, prevAt = 0;

  // host-side guest input
  let guestInput = emptyInput();
  let guestDashPending = false;

  const stopWith = text => {
    if (!running) return;
    running = false;
    clearInterval(tickTimer);
    conn.close();
    showMessage(text);
  };

  conn.handlers.onClose = () => stopWith('相手が切断しました');
  conn.handlers.onData = msg => {
    if (msg.t === 'input' && isHost) {
      guestInput = msg.i;
      if (msg.i.dash) guestDashPending = true;
    } else if (msg.t === 'snap' && !isHost) {
      prev = curr; prevAt = currAt;
      curr = msg.s; currAt = performance.now();
      state = curr;
    } else if (msg.t === 'rematch') {
      rematch.foe = true;
      updateRematchMsg();
      if (isHost) tryRematch();
    }
  };

  function updateRematchMsg() {
    $('rematch-msg').textContent = rematch.me
      ? '相手を待っています…'
      : rematch.foe ? '相手がリマッチを希望しています！' : '';
  }

  function tryRematch() {
    if (rematch.me && rematch.foe) {
      resetMatch(state);
      rematch = { me: false, foe: false };
    }
  }

  $('btn-rematch').onclick = () => {
    rematch.me = true;
    updateRematchMsg();
    conn.send({ t: 'rematch' });
    if (isHost) tryRematch();
  };
  $('btn-leave').onclick = () => { conn.close(); backToTitle(); };

  // Fixed-rate tick (setInterval keeps running at reduced rate in background tabs).
  let last = performance.now(), acc = 0, sendFlip = false;
  const tickTimer = setInterval(() => {
    const now = performance.now();
    if (isHost) {
      acc = Math.min(acc + (now - last) / 1000, 0.25);
      last = now;
      while (acc >= SIM_DT) {
        const gi = { ...guestInput, dash: guestInput.dash || guestDashPending };
        guestDashPending = false;
        step(state, [input.read(state.players[0]), gi], SIM_DT);
        acc -= SIM_DT;
      }
      sendFlip = !sendFlip;
      if (sendFlip) conn.send({ t: 'snap', s: state });
    } else {
      sendFlip = !sendFlip;
      if (sendFlip && curr) conn.send({ t: 'input', i: input.read(curr.players[1]) });
    }
  }, 1000 / 60);

  function view() {
    if (isHost || !curr || !prev) return state;
    // Interpolate player positions between the last two snapshots.
    const span = Math.max(1, currAt - prevAt);
    const a = Math.min(1, (performance.now() - currAt) / span);
    const elapsed = Math.min(0.05, (performance.now() - currAt) / 1000);
    return {
      ...curr,
      players: curr.players.map((p, i) => {
        const q = prev.players[i];
        return { ...p, x: q.x + (p.x - q.x) * a, y: q.y + (p.y - q.y) * a };
      }),
      bullets: curr.bullets.map(b => ({ ...b, x: b.x + b.vx * elapsed, y: b.y + b.vy * elapsed })),
    };
  }

  function frame() {
    if (!running) return;
    const v = view();
    render(ctx, v, myIndex);
    if (v.phase === 'matchEnd' && !shownEnd) {
      shownEnd = true;
      show('screen-end');
      const won = v.winner === myIndex;
      $('end-text').textContent = won ? '勝利！' : '敗北…';
      $('end-text').style.color = won ? 'var(--me)' : 'var(--foe)';
      updateRematchMsg();
    } else if (v.phase !== 'matchEnd' && shownEnd) {
      shownEnd = false;
      rematch = { me: false, foe: false };
      show(null);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// net.js takes handlers up front; this proxy lets startMatch swap them in later.
function makeHandlers() {
  const h = { onData() {}, onClose() {}, onError() {}, onReady() {} };
  return h;
}

// ---------- host / join ----------

async function createRoom(attempt = 0) {
  const handlers = makeHandlers();
  const code = makeCode();
  handlers.onReady = () => {
    show('screen-wait');
    $('room-code').textContent = code;
  };
  $('btn-copy').onclick = async () => {
    const url = `${location.origin}${location.pathname}?room=${code}`;
    try { await navigator.clipboard.writeText(url); $('wait-msg').textContent = 'コピーしました！友達に送ってね'; }
    catch { $('wait-msg').textContent = url; }
  };
  $('title-msg').textContent = '部屋を作っています…';
  try {
    const conn = await host(code, handlers);
    conn.handlers = handlers;
    startMatch(conn, true);
  } catch (kind) {
    if (kind === 'unavailable-id' && attempt < 3) return createRoom(attempt + 1);
    show('screen-title');
    $('title-msg').textContent = ERR_TEXT[kind] || ERR_TEXT.other;
  }
}

async function joinRoom(raw) {
  const code = normalizeCode(raw);
  if (!code) { $('title-msg').textContent = '4文字のコードを入れてね'; return; }
  $('title-msg').textContent = '接続中…';
  $('btn-host').disabled = true;
  const handlers = makeHandlers();
  try {
    const conn = await join(code, handlers);
    conn.handlers = handlers;
    startMatch(conn, false);
  } catch (kind) {
    $('btn-host').disabled = false;
    $('title-msg').textContent = ERR_TEXT[kind] || ERR_TEXT.other;
  }
}

// ---------- local dev mode ----------

function startLocal() {
  show(null);
  const state = createState();
  window.__state = state;
  let last = performance.now();
  window.addEventListener('keydown', e => { if (e.code === 'KeyR') resetMatch(state); });
  function frame(now) {
    const dt = (now - last) / 1000;
    last = now;
    step(state, [input.read(state.players[0]), emptyInput()], dt);
    render(ctx, state, 0);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// ---------- boot ----------

$('btn-host').onclick = () => createRoom();
$('join-form').onsubmit = e => { e.preventDefault(); joinRoom($('code-input').value); };
$('btn-cancel').onclick = backToTitle;
$('btn-back').onclick = backToTitle;

if (typeof Peer === 'undefined' && params.get('local') !== '1') {
  showMessage('通信ライブラリを読み込めませんでした');
} else if (params.get('local') === '1') {
  startLocal();
} else {
  render(ctx, createState(), 0);
  show('screen-title');
  const room = params.get('room');
  if (room) { $('code-input').value = room; joinRoom(room); }
}
