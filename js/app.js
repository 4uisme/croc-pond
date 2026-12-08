import { PIECES, PIECE_MAP, BOARD, BOARD_SET, key, transformCells, placedCells, checkBoard, drinkTarget, isAnimal, parseKey, samePlacement } from './core.js?v=2';
import { LEVELS } from './levels.js?v=2';
import { backend } from './backend.js?v=2';

const $ = (s) => document.querySelector(s);
const S = 40;
const SQ3 = Math.sqrt(3);
const px = (q, r) => [S * SQ3 * (q + r / 2), S * 1.5 * r];
const hexPts = (x, y, s = S - 1) => {
  const p = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    p.push(`${(x + s * Math.cos(a)).toFixed(1)},${(y + s * Math.sin(a)).toFixed(1)}`);
  }
  return p.join(' ');
};
function pxToHex(x, y) {
  const qf = (SQ3 / 3 * x - y / 3) / S, rf = (2 / 3 * y) / S, sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf); const s = Math.round(sf);
  const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  return [q, r];
}
const fmt = (ms) => { const t = Math.floor(ms / 1000); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TIERS = {
  入門: { color: '#37b24d', par: 45, desc: '已經鎖好 3 塊，再擺 2 塊就完成！' },
  初級: { color: '#1c7ed6', par: 90, desc: '鎖好 2 塊，剩下 3 塊要自己想。' },
  進階: { color: '#f08c00', par: 150, desc: '只給 1 塊，要好好推理才行。' },
  大師: { color: '#d6336c', par: 240, desc: '一塊都不給，從空白盤面開始！' },
};

// ---------- 狀態 ----------
const app = { user: null, progress: {}, lastLevel: 1 };
let game = null;
let drag = null;
let timerId = null;

// ---------- 小工具 ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}
function showScreen(name) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== `screen-${name}`;
  $('#top-actions').hidden = !app.user;
  window.scrollTo(0, 0);
}
function openModal(html) { $('#modal-body').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; }

// ---------- SVG 繪圖 ----------
function iconSvg(c, x, y, size = 30) {
  switch (c.icon) {
    case 'croc': return `<text class="icon" x="${x}" y="${y + 1}" style="font-size:${size}px">🐊</text>`;
    case 'elephant': return `<text class="icon" x="${x}" y="${y + 1}" style="font-size:${size}px">🐘</text>`;
    case 'giraffe': return `<text class="icon" x="${x}" y="${y + 1}" style="font-size:${size + 2}px">🦒</text>`;
    case 'rock': return `<g transform="translate(${x},${y})"><path d="M-15 9 L-11 -5 L-2 -13 L10 -9 L16 3 L9 12 L-8 13 Z" fill="#8f969c" stroke="#5c6369" stroke-width="2" stroke-linejoin="round"/><path d="M-6 -6 L2 -9 L7 -4" fill="none" stroke="#c9ced2" stroke-width="2.5" stroke-linecap="round"/></g>`;
    case 'grass': return `<g transform="translate(${x},${y + 10})" stroke="#2b8a3e" stroke-width="4" stroke-linecap="round" fill="none"><path d="M0 0 Q-2 -14 -9 -22"/><path d="M0 0 Q1 -16 3 -26"/><path d="M0 0 Q5 -10 13 -16"/><path d="M-6 0 Q-10 -8 -17 -11"/></g>`;
    default: return '';
  }
}
function drinkSvg(c, color) {
  if (!isAnimal(c.icon)) return '';
  const [x1, y1] = px(c.q, c.r);
  const [tq, tr] = parseKey(drinkTarget(c));
  const [x2, y2] = px(tq, tr);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const sx = x1 + ux * S * 0.55, sy = y1 + uy * S * 0.55;
  return `<line class="drink-line" x1="${sx}" y1="${sy}" x2="${x2 - ux * 8}" y2="${y2 - uy * 8}" stroke="${color}"/>` +
    `<path class="drink-drop" transform="translate(${x2},${y2})" d="M0 -10 C5 -3 8 1 8 4 A8 8 0 0 1 -8 4 C-8 1 -5 -3 0 -10 Z"/>`;
}
function pieceSvg(id, cells, { cls = '', locked = false, drinks = true } = {}) {
  const color = PIECE_MAP[id].color;
  let s = `<g class="piece ${cls}${locked ? ' locked' : ''}" data-id="${id}">`;
  cells.forEach((c, i) => {
    const [x, y] = px(c.q, c.r);
    s += `<polygon class="piece-cell" data-id="${id}" data-cell="${i}" points="${hexPts(x, y, S - 3.5)}" stroke="${color}"/>`;
  });
  for (const c of cells) { const [x, y] = px(c.q, c.r); s += iconSvg(c, x, y); }
  if (locked) { const [x, y] = px(cells[0].q, cells[0].r); s += `<text class="icon" x="${x + 20}" y="${y - 22}" style="font-size:14px">🔒</text>`; }
  if (drinks) for (const c of cells) s += drinkSvg(c, color);
  return s + '</g>';
}
const DEFS = `<defs><linearGradient id="waterGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd0ff"/><stop offset="1" stop-color="#3d9be9"/></linearGradient></defs>`;

const VB = (() => {
  const xs = BOARD.map(([q, r]) => px(q, r)[0]), ys = BOARD.map(([q, r]) => px(q, r)[1]);
  const m = S * 1.25;
  return { x: Math.min(...xs) - m, y: Math.min(...ys) - m, w: Math.max(...xs) - Math.min(...xs) + 2 * m, h: Math.max(...ys) - Math.min(...ys) + 2 * m };
})();

// ---------- 關卡選擇 ----------
function maxUnlocked() {
  const cleared = Object.keys(app.progress).map(Number);
  return Math.max(3, (cleared.length ? Math.max(...cleared) : 0) + 3);
}
function renderLevels() {
  const unlocked = maxUnlocked();
  const done = Object.keys(app.progress).length;
  const stars = Object.values(app.progress).reduce((a, b) => a + b.stars, 0);
  $('#summary').textContent = `已過關 ${done} / ${LEVELS.length}　★ ${stars} / ${LEVELS.length * 3}`;
  let html = '';
  for (const [name, t] of Object.entries(TIERS)) {
    const lv = LEVELS.filter((l) => l.tier === name);
    html += `<div class="tier"><h3><span class="dot" style="background:${t.color}"></span>${name}　<small style="color:var(--muted);font-weight:500">第 ${lv[0].n}～${lv[lv.length - 1].n} 關</small></h3><p>${t.desc}</p><div class="level-grid">`;
    for (const l of lv) {
      const p = app.progress[l.n];
      const locked = l.n > unlocked;
      html += `<button type="button" class="lv ${p ? 'done' : ''} ${locked ? 'locked' : ''}" data-level="${l.n}" ${locked ? 'aria-disabled="true"' : ''}>
        <span>${locked ? '🔒' : l.n}</span><span class="stars">${p ? '★'.repeat(p.stars) + '☆'.repeat(3 - p.stars) : ''}</span></button>`;
    }
    html += '</div></div>';
  }
  $('#tiers').innerHTML = html;
}

// ---------- 遊戲 ----------
function startLevel(n) {
  const level = LEVELS[n - 1];
  if (!level) return;
  app.lastLevel = n;
  game = {
    level, placed: new Map(), locked: new Set(), orient: {}, selected: null,
    start: Date.now(), hints: 0, finished: false, problems: [], happy: [],
  };
  for (const p of PIECES) game.orient[p.id] = { rot: 0, flip: 0 };
  for (const pl of level.locked) { game.placed.set(pl.id, { ...pl }); game.locked.add(pl.id); }
  $('#game-level').textContent = `第 ${n} 關`;
  const tag = $('#game-tier');
  tag.textContent = level.tier; tag.style.background = TIERS[level.tier].color;
  setStatus('把拼塊拖到盤面上。點一下拼塊可以選取，再按「轉向」或「翻面」（電腦可按 R / F）。');
  showScreen('game');
  render();
  clearInterval(timerId);
  timerId = setInterval(() => { if (game && !game.finished) $('#timer').textContent = fmt(Date.now() - game.start); }, 250);
  $('#timer').textContent = '00:00';
}

function setStatus(html, kind = '') {
  const el = $('#status');
  el.className = `status ${kind}`;
  el.innerHTML = html;
}

function occupiedBy(ignoreId) {
  const occ = new Map();
  for (const [id, pl] of game.placed) if (id !== ignoreId) for (const c of placedCells(pl)) occ.set(key(c.q, c.r), id);
  return occ;
}
function fits(pl, ignoreId = pl.id) {
  const occ = occupiedBy(ignoreId);
  return placedCells(pl).every((c) => BOARD_SET.has(key(c.q, c.r)) && !occ.has(key(c.q, c.r)));
}

function render() { renderBoard(); renderTray(); }

function renderBoard(ghost = null) {
  const water = new Set(game.level.water);
  let s = DEFS;
  for (const [q, r] of BOARD) {
    const [x, y] = px(q, r);
    const w = water.has(key(q, r));
    s += `<polygon class="${w ? 'cell-water' : 'cell-land'}" points="${hexPts(x, y)}"/>`;
    if (w) s += `<path d="M${x - 16} ${y + 12} q8 -6 16 0 t16 0" stroke="rgba(255,255,255,.55)" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
  }
  for (const [id, pl] of game.placed) {
    s += pieceSvg(id, placedCells(pl), { cls: id === game.selected ? 'sel' : '', locked: game.locked.has(id), drinks: false });
  }
  for (const [id, pl] of game.placed) for (const c of placedCells(pl)) s += drinkSvg(c, PIECE_MAP[id].color);
  for (const p of game.problems) {
    const [q, r] = parseKey(p.key); const [x, y] = px(q, r);
    s += `<polygon class="problem-ring" points="${hexPts(x, y, S - 6)}"/>`;
  }
  if (game.finished) for (const k of game.happy) {
    const [q, r] = parseKey(k); const [x, y] = px(q, r);
    s += `<g class="happy-badge" transform="translate(${x + 18},${y + 18})"><circle r="9" fill="#2f9e44" stroke="#fff" stroke-width="2"/><path d="M-4 0 L-1 3 L4 -3" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>`;
  }
  if (ghost) s += pieceSvg(ghost.pl.id, placedCells(ghost.pl), { cls: `ghost ${ghost.ok ? '' : 'bad'}` });
  const svg = $('#board');
  svg.setAttribute('viewBox', `${VB.x} ${VB.y} ${VB.w} ${VB.h}`);
  svg.innerHTML = s;
}

function renderTray() {
  const tray = $('#tray');
  const left = PIECES.filter((p) => !game.placed.has(p.id));
  if (!left.length) { tray.innerHTML = `<div class="tray-empty">${game.finished ? '🎉 完成！' : '拼塊都在盤面上了'}</div>`; return; }
  // 所有拼塊用同一個比例畫，大小才一致
  const boxes = left.map((p) => {
    const o = game.orient[p.id];
    const cells = transformCells(p, o.rot, o.flip);
    const pts = [];
    for (const c of cells) {
      pts.push(px(c.q, c.r));
      if (isAnimal(c.icon)) { const [tq, tr] = parseKey(drinkTarget(c)); pts.push(px(tq, tr)); }
    }
    const xs = pts.map((v) => v[0]), ys = pts.map((v) => v[1]);
    return { p, cells, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  const m = S + 2;
  const W = Math.max(...boxes.map((b) => b.x1 - b.x0)) + 2 * m;
  const H = Math.max(...boxes.map((b) => b.y1 - b.y0)) + 2 * m;
  tray.innerHTML = boxes.map(({ p, cells, x0, x1, y0, y1 }) => {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    return `<div class="tray-piece ${game.selected === p.id ? 'sel' : ''}" data-id="${p.id}" title="${p.name}"><svg viewBox="${cx - W / 2} ${cy - H / 2} ${W} ${H}">${pieceSvg(p.id, cells)}</svg></div>`;
  }).join('');
}

function select(id) {
  if (game.locked.has(id)) { toast('有鎖的拼塊是題目給的，不能移動'); return; }
  game.selected = game.selected === id ? null : id;
  render();
}

function transformSelected(kind) {
  if (!game || game.finished) return;
  const id = game.selected;
  if (!id) { toast('先點一下要轉的拼塊'); return; }
  const next = (o) => (kind === 'rotate' ? { rot: (o.rot + 1) % 6, flip: o.flip } : { rot: o.rot, flip: 1 - o.flip });
  const pl = game.placed.get(id);
  if (!pl) { game.orient[id] = next(game.orient[id]); render(); return; }
  const no = next(pl);
  const old = placedCells(pl);
  const rel = transformCells(PIECE_MAP[id], no.rot, no.flip);
  for (let i = 0; i < old.length; i++) {
    const cand = { id, ...no, q: old[i].q - rel[i].q, r: old[i].r - rel[i].r };
    if (fits(cand)) { game.placed.set(id, cand); afterChange(); return; }
  }
  game.placed.delete(id);
  game.orient[id] = no;
  toast('這裡轉不過來，先放回拼塊區');
  afterChange();
}

function afterChange() {
  game.problems = []; game.happy = [];
  const res = checkBoard([...game.placed.values()], game.level.water);
  const left = PIECES.length - game.placed.size;
  if (res.solved) { game.happy = res.happy; render(); win(); return; }
  if (res.allPlaced) {
    game.problems = res.problems;
    const reasons = [...new Set(res.problems.map((p) => p.reason))];
    setStatus(`差一點！紅框的地方有問題：<ul>${reasons.map((r) => `<li>${r}</li>`).join('')}</ul>`, 'bad');
  } else {
    setStatus(`還有 <b>${left}</b> 塊要擺。記得：鱷魚在水裡，其他動物要喝得到水，而且不能喝鱷魚那一池的水。`);
  }
  render();
}

function resetLevel() {
  if (!game || game.finished) return;
  for (const id of [...game.placed.keys()]) if (!game.locked.has(id)) game.placed.delete(id);
  game.selected = null;
  afterChange();
}

function hint() {
  if (!game || game.finished) return;
  const sol = game.level.solution;
  const target = sol.find((s) => !game.locked.has(s.id) && !(game.placed.has(s.id) && samePlacement(game.placed.get(s.id), s)));
  if (!target) return;
  game.placed.delete(target.id);
  const cells = new Set(placedCells(target).map((c) => key(c.q, c.r)));
  for (const [id, pl] of [...game.placed]) {
    if (!game.locked.has(id) && placedCells(pl).some((c) => cells.has(key(c.q, c.r)))) game.placed.delete(id);
  }
  game.placed.set(target.id, { ...target });
  game.locked.add(target.id);
  game.hints++;
  game.selected = null;
  toast(`提示：「${PIECE_MAP[target.id].name}」放好了（這關最多 1 顆星）`);
  afterChange();
}

async function win() {
  game.finished = true;
  const ms = Date.now() - game.start;
  $('#timer').textContent = fmt(ms);
  const par = TIERS[game.level.tier].par * 1000;
  const stars = game.hints > 0 ? 1 : ms <= par ? 3 : ms <= par * 2.5 ? 2 : 1;
  setStatus('🎉 太棒了！每隻動物都安全喝到水了！', 'good');
  render();
  const n = game.level.n;
  const prev = app.progress[n];
  app.progress[n] = { best_ms: prev ? Math.min(prev.best_ms, ms) : ms, stars: prev ? Math.max(prev.stars, stars) : stars };
  const newBest = !prev || ms < prev.best_ms;
  let saved = '';
  try { await backend.submit(n, Math.max(ms, 1500), stars); saved = backend.mode === 'local' ? '成績已記錄在這台裝置' : '成績已上傳排行榜'; } catch (e) { saved = `成績上傳失敗：${esc(e.message)}`; }
  const starHtml = [1, 2, 3].map((i) => `<span class="${i <= stars ? '' : 'off'}">⭐</span>`).join('');
  setTimeout(() => openModal(`<div class="win">
    <h2>第 ${n} 關完成！</h2>
    <div class="big-stars">${starHtml}</div>
    <div class="win-stats"><span>⏱ ${fmt(ms)}</span><span>🏆 最佳 ${fmt(app.progress[n].best_ms)}</span>${newBest && prev ? '<span>🆕 新紀錄</span>' : ''}</div>
    ${game.hints ? '<p>用了提示，這次只拿 1 顆星。不用提示再挑戰看看！</p>' : stars < 3 ? `<p>在 ${fmt(par)} 內完成可以拿 3 顆星喔！</p>` : '<p>滿分！你是池塘大師！</p>'}
    <p style="color:var(--muted);font-size:13px">${saved}</p>
    <div class="win-actions">
      ${n < LEVELS.length ? `<button type="button" class="big-btn" data-action="next">下一關 →</button>` : ''}
      <button type="button" class="sec-btn" data-action="replay">再玩一次</button>
      <button type="button" class="sec-btn" data-action="levelboard">本關排行</button>
      <button type="button" class="sec-btn" data-action="levels">回關卡</button>
    </div></div>`), 650);
}

// ---------- 拖放 ----------
function svgPoint(svg, e) {
  const pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}
function onPointerDown(e) {
  if (!game || game.finished || e.button > 0) return;
  const cell = e.target.closest('[data-cell]');
  const host = e.target.closest('[data-id]');
  if (!host) return;
  const id = host.dataset.id;
  if (game.locked.has(id)) { toast('有鎖的拼塊是題目給的，不能移動'); return; }
  const from = game.placed.get(id) || null;
  const o = from ? { rot: from.rot, flip: from.flip } : game.orient[id];
  drag = { id, cellIdx: cell ? Number(cell.dataset.cell) : 0, o, x0: e.clientX, y0: e.clientY, moved: false, from, cand: null };
  e.preventDefault();
}
function onPointerMove(e) {
  if (!drag) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
    drag.moved = true;
    if (drag.from) game.placed.delete(drag.id);
    game.selected = drag.id;
    game.problems = [];
    renderTray();
    buildFloat();
  }
  const layer = $('#drag-layer');
  layer.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  const svg = $('#board');
  const r = svg.getBoundingClientRect();
  const inside = e.clientX > r.left - 30 && e.clientX < r.right + 30 && e.clientY > r.top - 30 && e.clientY < r.bottom + 30;
  drag.cand = null;
  if (inside) {
    const p = svgPoint(svg, e);
    const [q, rr] = pxToHex(p.x, p.y);
    const rel = transformCells(PIECE_MAP[drag.id], drag.o.rot, drag.o.flip);
    const pl = { id: drag.id, ...drag.o, q: q - rel[drag.cellIdx].q, r: rr - rel[drag.cellIdx].r };
    if (BOARD_SET.has(key(q, rr))) drag.cand = { pl, ok: fits(pl) };
  }
  layer.style.opacity = drag.cand ? '0.35' : '1';
  renderBoard(drag.cand);
}
function onPointerUp() {
  if (!drag) return;
  const d = drag;
  drag = null;
  $('#drag-layer').innerHTML = '';
  if (!d.moved) { select(d.id); return; }
  if (d.cand && d.cand.ok) {
    game.placed.set(d.id, d.cand.pl);
  } else {
    game.orient[d.id] = { ...d.o };
    if (d.cand) toast('這裡放不下喔');
  }
  afterChange();
}
function buildFloat() {
  const svg = $('#board');
  const k = svg.getBoundingClientRect().width / VB.w;
  const rel = transformCells(PIECE_MAP[drag.id], drag.o.rot, drag.o.flip);
  const g = rel[drag.cellIdx];
  const cells = rel.map((c) => ({ ...c, q: c.q - g.q, r: c.r - g.r }));
  $('#drag-layer').innerHTML = `<svg width="1" height="1"><g transform="scale(${k})">${pieceSvg(drag.id, cells)}</g></svg>`;
}

// ---------- 排行榜 / 說明 ----------
async function showBoard(tab = 'all') {
  const n = app.lastLevel;
  const head = `<h2>🏆 排行榜</h2><div class="tabs" style="margin-bottom:12px"><button type="button" class="tab ${tab === 'all' ? 'active' : ''}" data-action="board">總排行</button><button type="button" class="tab ${tab === 'level' ? 'active' : ''}" data-action="levelboard">第 ${n} 關最快</button></div>`;
  openModal(`${head}<p class="empty-note">載入中…</p>`);
  try {
    const me = app.user?.username;
    const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : r);
    let body;
    if (tab === 'all') {
      const rows = await backend.leaderboard();
      body = rows.length ? `<table class="rank"><tr><th>名次</th><th>玩家</th><th class="num">過關</th><th class="num">★</th><th class="num">總時間</th></tr>${rows.map((r) =>
        `<tr class="${r.username === me ? 'me' : ''}"><td class="medal">${medal(Number(r.rank))}</td><td>${esc(r.username)}${r.guest ? '<span class="guest-tag">訪客</span>' : ''}</td><td class="num">${r.cleared}</td><td class="num">${r.stars}</td><td class="num">${fmt(Number(r.total_ms))}</td></tr>`).join('')}</table>
        <p style="font-size:12px;color:var(--muted)">排名依序比較：過關數 → 星星數 → 各關最佳時間加總（越短越好）</p>` : '<p class="empty-note">還沒有人上榜，快來當第一名！</p>';
    } else {
      const rows = await backend.levelBoard(n);
      body = rows.length ? `<table class="rank"><tr><th>名次</th><th>玩家</th><th class="num">★</th><th class="num">最快</th></tr>${rows.map((r) =>
        `<tr class="${r.username === me ? 'me' : ''}"><td class="medal">${medal(Number(r.rank))}</td><td>${esc(r.username)}${r.guest ? '<span class="guest-tag">訪客</span>' : ''}</td><td class="num">${'★'.repeat(r.stars)}</td><td class="num">${fmt(r.best_ms)}</td></tr>`).join('')}</table>` : '<p class="empty-note">這關還沒有人過關</p>';
    }
    if (backend.mode === 'local') body += '<p style="font-size:12px;color:#7a5b00">目前是本機模式，只會看到在這台裝置玩過的帳號。</p>';
    $('#modal-body').innerHTML = head + body;
  } catch (e) {
    $('#modal-body').innerHTML = `${head}<p class="empty-note">${esc(e.message)}</p>`;
  }
}
function showRules() {
  openModal(`<h2>怎麼玩</h2>
  <p>天氣好熱，動物們想喝水，可是池塘裡躲著一隻鱷魚！把 5 塊透明拼塊全部擺上六角形盤面，讓大家都安全：</p>
  <ol class="rules-list">
    <li>🐊 <b>鱷魚</b>一定要待在<b>水</b>（藍色格子）裡。</li>
    <li>🐘 <b>大象</b>和 🦒 <b>長頸鹿</b>要站在<b>陸地</b>上，而且看向的那一格要是水。虛線最後的<b>水滴</b>就是牠要喝水的位置。</li>
    <li>🐘 大象用鼻子喝<b>旁邊一格</b>的水；🦒 長頸鹿脖子長，喝<b>隔一格</b>的水。</li>
    <li>相連在一起的藍色格子是同一個池塘。<b>鱷魚在的那個池塘，誰都不敢去喝</b>，就算喝的格子不是鱷魚那一格也不行。</li>
    <li>🌿 草只能在陸地上；石頭放哪裡都可以。拼塊不能重疊，也不能超出盤面。</li>
    <li>🔒 有鎖的拼塊是題目先放好的。每一關都只有一種正確答案。</li>
  </ol>
  <p><b>操作：</b>拖曳拼塊到盤面；點一下選取後按「轉向 ↻」或「翻面 ⇋」（鍵盤 R / F）。把盤面上的拼塊拖回右邊就能收回。</p>
  <p><b>星星：</b>在時間內完成可拿 3 顆星；用了提示最多 1 顆星。</p>
  <div class="win-actions"><button type="button" class="big-btn" data-action="close">知道了！</button></div>`);
}

// ---------- 登入 ----------
let authTab = 'guest';
function setAuthTab(tab) {
  authTab = tab;
  for (const t of document.querySelectorAll('.tab[data-tab]')) t.classList.toggle('active', t.dataset.tab === tab);
  const reg = tab === 'register', guest = tab === 'guest';
  document.querySelector('.confirm').hidden = !reg;
  document.querySelector('.pw').hidden = guest;
  $('#guest-note').hidden = !guest;
  document.querySelector('[name=password]').required = !guest;
  document.querySelector('[name=password2]').required = reg;
  document.querySelector('[name=password]').autocomplete = reg ? 'new-password' : 'current-password';
  $('#auth-submit').textContent = guest ? '以訪客身分開始玩' : reg ? '建立帳號並開始玩' : '登入開始玩';
  $('#auth-error').textContent = '';
}
async function onAuthSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const u = f.username.value, p = f.password.value;
  if (authTab === 'register' && p !== f.password2.value) { $('#auth-error').textContent = '兩次輸入的密碼不一樣'; return; }
  const btn = $('#auth-submit');
  btn.disabled = true;
  try {
    app.user = authTab === 'guest' ? await backend.guest(u)
      : authTab === 'register' ? await backend.register(u, p) : await backend.login(u, p);
    f.reset();
    await enterGame(authTab !== 'login');
  } catch (err) {
    $('#auth-error').textContent = err.message;
  } finally { btn.disabled = false; }
}
async function enterGame(firstTime = false) {
  $('#user-chip').innerHTML = `🐾 ${esc(app.user.username)}${app.user.guest ? '<span class="guest-tag">訪客</span>' : ''}`;
  try { app.progress = await backend.progress(); } catch { app.progress = {}; }
  if (!location.hash.startsWith('#play/')) history.replaceState(null, '', '#levels');
  route();
  if (firstTime) showRules();
}

// ---------- 路由 ----------
function route() {
  if (!app.user) { showScreen('auth'); return; }
  const m = location.hash.match(/^#play\/(\d+)$/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= LEVELS.length && n <= maxUnlocked()) { if (!game || game.level.n !== n || game.finished) startLevel(n); else showScreen('game'); return; }
  }
  game = null;
  clearInterval(timerId);
  renderLevels();
  showScreen('levels');
}

// ---------- 事件 ----------
document.addEventListener('click', async (e) => {
  const lv = e.target.closest('.lv');
  if (lv) {
    if (lv.classList.contains('locked')) { toast('先過前面的關卡才能解鎖'); return; }
    location.hash = `#play/${lv.dataset.level}`;
    return;
  }
  const tab = e.target.closest('.tab[data-tab]');
  if (tab) { setAuthTab(tab.dataset.tab); return; }
  const a = e.target.closest('[data-action]');
  if (!a) { if (e.target.id === 'modal') closeModal(); return; }
  switch (a.dataset.action) {
    case 'rules': showRules(); break;
    case 'board': showBoard('all'); break;
    case 'levelboard': showBoard('level'); break;
    case 'close': closeModal(); break;
    case 'logout':
      if (app.user?.guest && !a.dataset.confirmed) {
        openModal(`<h2>確定要登出嗎？</h2><p>「${esc(app.user.username)}」是訪客身分，沒有密碼。登出後就沒辦法再登入這個名字，成績會留在排行榜上，但不能再繼續累積。</p>
          <div class="win-actions"><button type="button" class="big-btn" data-action="close">繼續玩</button><button type="button" class="sec-btn" data-action="logout" data-confirmed="1">確定登出</button></div>`);
        break;
      }
      closeModal();
      await backend.logout(); app.user = null; app.progress = {}; game = null; clearInterval(timerId); setAuthTab('guest'); location.hash = ''; route(); break;
    case 'levels': closeModal(); location.hash = '#levels'; break;
    case 'rotate': transformSelected('rotate'); break;
    case 'flip': transformSelected('flip'); break;
    case 'reset': resetLevel(); break;
    case 'hint': hint(); break;
    case 'next': closeModal(); location.hash = `#play/${game.level.n + 1}`; break;
    case 'replay': closeModal(); startLevel(game.level.n); break;
    default: break;
  }
});
$('#brand').addEventListener('click', () => { if (app.user) location.hash = '#levels'; });
$('#auth-form').addEventListener('submit', onAuthSubmit);
$('#board').addEventListener('pointerdown', onPointerDown);
$('#tray').addEventListener('pointerdown', onPointerDown);
$('#board').addEventListener('dblclick', (e) => { const h = e.target.closest('[data-id]'); if (h && game && !game.locked.has(h.dataset.id)) { game.selected = h.dataset.id; transformSelected('rotate'); } });
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerUp);
window.addEventListener('hashchange', route);
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input')) return;
  if (e.key === 'Escape') { if (!$('#modal').hidden) closeModal(); else if (game) { game.selected = null; render(); } }
  if (!game || game.finished || !$('#modal').hidden) return;
  if (e.key === 'r' || e.key === 'R') transformSelected('rotate');
  if (e.key === 'f' || e.key === 'F') transformSelected('flip');
});
window.addEventListener('resize', () => { if (drag?.moved) buildFloat(); });

// ---------- 啟動 ----------
(async function init() {
  $('#mode-banner').hidden = backend.mode !== 'local';
  setAuthTab('guest');
  app.user = await backend.restore();
  if (app.user) await enterGame(); else route();
})();
