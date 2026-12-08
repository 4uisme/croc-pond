// 產生 60 關：node tools/generate.mjs [seed] > js/levels.js
import { BOARD, BOARD_SET, DIRS, key, parseKey, pondsOf, solve, samePlacement, checkBoard, pictureSig } from '../js/core.js';

let seed = Number(process.argv[2] || 20261208);
const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rng() * a.length)];
const TIME = Number(process.env.GEN_TIME || 60000);

const nb = (k) => { const [q, r] = parseKey(k); return DIRS.map(([dq, dr]) => key(q + dq, r + dr)).filter((x) => BOARD_SET.has(x)); };
const ALL = BOARD.map(([q, r]) => key(q, r));

// 12 種旋轉/翻轉的標準形，去除本質相同的池塘佈局
function canon(water) {
  let best = null;
  for (let flip = 0; flip < 2; flip++) for (let rot = 0; rot < 6; rot++) {
    const s = water.map((k) => {
      let [q, r] = parseKey(k);
      if (flip) [q, r] = [q + r, -r];
      for (let i = 0; i < rot; i++) [q, r] = [-r, q + r];
      return key(q, r);
    }).sort().join(' ');
    if (best == null || s < best) best = s;
  }
  return best;
}

// 隨機池塘：2~4 個池塘，每個 2~3 格，池塘之間不相鄰
function randomWater() {
  const water = new Set();
  const nPonds = pick([2, 3, 3, 3, 4]);
  for (let p = 0; p < nPonds; p++) {
    const size = pick([2, 2, 3]);
    for (let tries = 0; tries < 40; tries++) {
      const bad = (k) => water.has(k) || nb(k).some((m) => water.has(m));
      const start = pick(ALL);
      if (bad(start)) continue;
      const pond = [start];
      for (let g = 0; g < 40 && pond.length < size; g++) {
        const c = pick(nb(pick(pond)));
        if (!pond.includes(c) && !bad(c)) pond.push(c);
      }
      if (pond.length < size) continue;
      pond.forEach((k) => water.add(k));
      break;
    }
  }
  return [...water].sort();
}

const pool = [];
const seen = new Set();
const rej = {};
const bump = (k) => { rej[k] = (rej[k] || 0) + 1; };
const t0 = Date.now();
while (Date.now() - t0 < TIME && pool.length < 1500) {
  const water = randomWater();
  if (new Set(pondsOf(water).values()).size < 2) { bump('ponds'); continue; }
  const c = canon(water);
  if (seen.has(c)) { bump('dup'); continue; }
  seen.add(c);
  const res = solve(water, { limit: 4000, nodeLimit: 3e6 });
  if (!res.solutions.length) { bump('none'); continue; }
  if (res.aborted || res.solutions.length >= 4000) { bump('many'); continue; }
  for (const s of res.solutions) s.sig = pictureSig(s);
  const pics = new Set(res.solutions.map((s) => s.sig)).size;
  if (pics > 60) { bump('pics'); continue; }
  if (!checkBoard(res.solutions[0], water).solved) throw new Error('solver/checker mismatch');
  pool.push({ water, sols: res.solutions, pics, nodes: res.nodes });
}
console.error('pool', pool.length, rej, 'in', Date.now() - t0, 'ms');

function subsets(arr, k) {
  const out = [];
  const rec = (i, cur) => { if (cur.length === k) { out.push([...cur]); return; } for (let j = i; j < arr.length; j++) { cur.push(arr[j]); rec(j + 1, cur); cur.pop(); } };
  rec(0, []); return out;
}
// 鎖定 k 塊後畫面答案唯一的組合；nodes 代表剩下的搜尋難度
function hintOptions(item, k) {
  const opts = [];
  const seenSub = new Set();
  for (const sol of item.sols) {
    for (const sub of subsets(sol, k)) {
      const sk = sub.map((p) => `${p.id}${p.rot}${p.flip}${p.q},${p.r}`).join(';');
      if (seenSub.has(sk)) continue;
      seenSub.add(sk);
      const matching = item.sols.filter((s) => sub.every((h) => s.some((p) => samePlacement(p, h))));
      if (new Set(matching.map((s) => s.sig)).size === 1) {
        const r = solve(item.water, { fixed: sub });
        opts.push({ hints: sub, nodes: r.nodes, sol: matching[0] });
      }
    }
    if (k === 0) break;
  }
  return opts;
}
for (const it of pool) {
  it.min = 99;
  for (let k = 0; k <= 3; k++) if (hintOptions(it, k).length) { it.min = k; break; }
}
const by = (k) => pool.filter((p) => p.min === k);
console.error('min hints', [0, 1, 2, 3].map((k) => `${k}:${by(k).length}`).join(' '));

const used = new Set();
const take = (cands, n, sortFn) => {
  const out = [];
  for (const c of cands.filter((x) => !used.has(x)).sort(sortFn)) { if (out.length >= n) break; used.add(c); out.push(c); }
  return out;
};
const master = take(by(0), 15, (a, b) => b.nodes - a.nodes);
const expert = take(pool.filter((p) => p.min <= 1), 15, (a, b) => b.min - a.min || b.nodes - a.nodes);
const junior = take(pool.filter((p) => p.min <= 2), 15, (a, b) => b.min - a.min || b.nodes - a.nodes);
const starter = take(pool.filter((p) => p.min <= 3), 15, (a, b) => b.min - a.min || a.nodes - b.nodes);
const tiers = [[starter, 3, '入門'], [junior, 2, '初級'], [expert, 1, '進階'], [master, 0, '大師']];
const levels = [];
const strip = ({ id, rot, flip, q, r }) => ({ id, rot, flip, q, r });
for (const [items, k, name] of tiers) {
  const lv = items.map((it) => {
    const opts = hintOptions(it, k).sort((a, b) => a.nodes - b.nodes);
    const o = k === 3 ? opts[0] : opts[opts.length - 1];
    return { tier: name, water: it.water, locked: o.hints.map(strip), solution: o.sol.map(strip), difficulty: o.nodes };
  }).sort((a, b) => a.difficulty - b.difficulty);
  if (lv.length < 15) throw new Error(`not enough levels for ${name}: ${lv.length}`);
  levels.push(...lv);
}
const out = levels.map((l, i) => ({ n: i + 1, ...l }));
console.log('// 自動產生：node tools/generate.mjs > js/levels.js\nexport const LEVELS = ' + JSON.stringify(out) + ';');
console.error('levels', out.length, out.map((l) => l.difficulty).join(','));
