import { createState, emptyInput, step, resetMatch } from './sim.js';
import { render } from './render.js';
import { createInput } from './input.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const input = createInput(canvas);
const params = new URLSearchParams(location.search);

function startLocal() {
  document.getElementById('screen-title').hidden = true;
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

if (params.get('local') === '1') startLocal();
else render(ctx, createState(), 0);
