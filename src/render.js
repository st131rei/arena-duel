import { CONFIG, WALLS } from './sim.js';

const COL = { me: '#4cc9f0', foe: '#f72585', wall: '#1f2440', wallEdge: '#3a4170', grid: '#ffffff08' };

export function render(ctx, state, myIndex) {
  const { W, H, PLAYER_R, BULLET_R, HP, DASH_COOLDOWN } = CONFIG;
  ctx.fillStyle = '#0b0d17';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = COL.grid;
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

  for (const w of WALLS) {
    ctx.fillStyle = COL.wall;
    ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.strokeStyle = COL.wallEdge;
    ctx.strokeRect(w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1);
  }

  const color = i => (i === myIndex ? COL.me : COL.foe);

  for (const b of state.bullets) {
    ctx.fillStyle = color(b.owner);
    ctx.shadowColor = color(b.owner);
    ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(b.x, b.y, BULLET_R, 0, Math.PI * 2); ctx.fill();
  }
  ctx.shadowBlur = 0;

  state.players.forEach((p, i) => {
    if (p.hp <= 0) return;
    const c = color(i);
    // aim line
    ctx.strokeStyle = c + '66';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + Math.cos(p.aim) * (PLAYER_R + 18), p.y + Math.sin(p.aim) * (PLAYER_R + 18));
    ctx.stroke();
    // body
    ctx.fillStyle = c;
    ctx.shadowColor = c;
    ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    // dash cooldown ring
    if (p.dashCd > 0) {
      ctx.strokeStyle = '#ffffff55';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, PLAYER_R + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p.dashCd / DASH_COOLDOWN));
      ctx.stroke();
    }
    // hp pips
    for (let k = 0; k < HP; k++) {
      ctx.fillStyle = k < p.hp ? c : '#ffffff22';
      ctx.fillRect(p.x - 16 + k * 12, p.y - PLAYER_R - 14, 9, 5);
    }
  });

  // score
  const me = state.score[myIndex], foe = state.score[1 - myIndex];
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = COL.me; ctx.fillText(`あなた ${me}`, W / 2 - 70, 26);
  ctx.fillStyle = '#ffffff66'; ctx.fillText('-', W / 2, 26);
  ctx.fillStyle = COL.foe; ctx.fillText(`${foe} あいて`, W / 2 + 70, 26);

  if (state.phase === 'roundEnd') {
    const lastWin = state.lastRoundWinner;
    const text = lastWin === myIndex ? 'ラウンド取得！' : 'ラウンドを落とした…';
    ctx.fillStyle = '#000000aa';
    ctx.fillRect(0, H / 2 - 40, W, 80);
    ctx.fillStyle = lastWin === myIndex ? COL.me : COL.foe;
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W / 2, H / 2);
  }
}
