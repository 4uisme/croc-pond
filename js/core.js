// 鱷魚池塘：遊戲核心邏輯（瀏覽器與 Node 共用）
// 六角格採用 pointy-top axial 座標 (q, r)

export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]; // E, NE, NW, W, SW, SE
export const BOARD_RADIUS = 2;

export const key = (q, r) => `${q},${r}`;
export const parseKey = (k) => k.split(',').map(Number);

export const BOARD = (() => {
  const cells = [];
  const R = BOARD_RADIUS;
  for (let r = -R; r <= R; r++) {
    for (let q = -R; q <= R; q++) {
      if (Math.abs(q) <= R && Math.abs(r) <= R && Math.abs(q + r) <= R) cells.push([q, r]);
    }
  }
  return cells;
})();
export const BOARD_SET = new Set(BOARD.map(([q, r]) => key(q, r)));

// 拼塊：每塊由 2~3 個六角格組成，格子上有動物、石頭、草或空白（透明）
// dir：動物面向（喝水方向），以拼塊未旋轉時為準
export const PIECES = [
  { id: 'A', name: '鱷魚', color: '#2f9e44', cells: [
    { q: 0, r: 0, icon: 'croc' }, { q: 1, r: 0, icon: 'none' }, { q: 1, r: 1, icon: 'grass' }] },
  { id: 'B', name: '大象兄弟', color: '#e8590c', cells: [
    { q: 0, r: 0, icon: 'elephant', dir: 2 }, { q: 1, r: 0, icon: 'rock' }, { q: 2, r: 0, icon: 'elephant', dir: 5 }] },
  { id: 'C', name: '小象', color: '#7048e8', cells: [
    { q: 0, r: 0, icon: 'elephant', dir: 3 }, { q: 1, r: 0, icon: 'none' }] },
  { id: 'D', name: '長頸鹿', color: '#d6336c', cells: [
    { q: 0, r: 0, icon: 'giraffe', dir: 1 }, { q: 1, r: 0, icon: 'grass' }, { q: 0, r: 1, icon: 'none' }] },
  { id: 'E', name: '好朋友', color: '#1c7ed6', cells: [
    { q: 0, r: 0, icon: 'giraffe', dir: 4 }, { q: 1, r: 0, icon: 'elephant', dir: 0 }] },
];
export const PIECE_MAP = Object.fromEntries(PIECES.map((p) => [p.id, p]));

// 長頸鹿脖子長，喝距離 2 格的水；大象用鼻子喝相鄰 1 格的水
export const REACH = { elephant: 1, giraffe: 2 };
export const isAnimal = (icon) => icon === 'elephant' || icon === 'giraffe';
export const drinkTarget = (c) => key(c.q + DIRS[c.dir][0] * REACH[c.icon], c.r + DIRS[c.dir][1] * REACH[c.icon]);

// 順時針旋轉 60°：方向 d -> d-1；翻面（上下鏡射）：方向 d -> (6-d)%6
export function transformCells(piece, rot = 0, flip = 0) {
  return piece.cells.map((c) => {
    let q = c.q, r = c.r, d = c.dir;
    if (flip) { [q, r] = [q + r, -r]; if (d != null) d = (6 - d) % 6; }
    for (let i = 0; i < rot; i++) { [q, r] = [-r, q + r]; if (d != null) d = (d + 5) % 6; }
    return { q, r, icon: c.icon, dir: d };
  });
}

// placement = {id, rot, flip, q, r}：拼塊第 0 格放在 (q, r)
export function placedCells(pl) {
  return transformCells(PIECE_MAP[pl.id], pl.rot, pl.flip).map((c) => ({ ...c, q: c.q + pl.q, r: c.r + pl.r }));
}

export function pondsOf(waterKeys) {
  const water = new Set(waterKeys);
  const pondId = new Map();
  let n = 0;
  for (const k of water) {
    if (pondId.has(k)) continue;
    const stack = [k];
    pondId.set(k, n);
    while (stack.length) {
      const [q, r] = parseKey(stack.pop());
      for (const [dq, dr] of DIRS) {
        const nk = key(q + dq, r + dr);
        if (water.has(nk) && !pondId.has(nk)) { pondId.set(nk, n); stack.push(nk); }
      }
    }
    n++;
  }
  return pondId;
}

// 檢查盤面
export function checkBoard(placements, waterKeys) {
  const water = new Set(waterKeys);
  const pondId = pondsOf(waterKeys);
  const cellMap = new Map();
  let overlap = false;
  for (const pl of placements) {
    for (const c of placedCells(pl)) {
      const k = key(c.q, c.r);
      if (!BOARD_SET.has(k) || cellMap.has(k)) overlap = true;
      cellMap.set(k, { ...c, piece: pl.id });
    }
  }
  const crocPonds = new Set();
  for (const [k, c] of cellMap) if (c.icon === 'croc' && water.has(k)) crocPonds.add(pondId.get(k));

  const problems = [];
  const happy = [];
  for (const [k, c] of cellMap) {
    if (c.icon === 'croc') {
      if (!water.has(k)) problems.push({ key: k, reason: '鱷魚要待在水裡' });
      else happy.push(k);
    } else if (c.icon === 'grass') {
      if (water.has(k)) problems.push({ key: k, reason: '草只能長在陸地上' });
    } else if (isAnimal(c.icon)) {
      const name = c.icon === 'elephant' ? '大象' : '長頸鹿';
      if (water.has(k)) { problems.push({ key: k, reason: `${name}不能站在水裡` }); continue; }
      const tk = drinkTarget(c);
      if (!water.has(tk)) { problems.push({ key: k, reason: `${name}喝不到水` }); continue; }
      if (crocPonds.has(pondId.get(tk))) { problems.push({ key: k, reason: `${name}不敢在有鱷魚的池塘喝水` }); continue; }
      happy.push(k);
    }
  }
  const allPlaced = PIECES.every((p) => placements.some((pl) => pl.id === p.id));
  return { allPlaced, overlap, solved: allPlaced && !overlap && problems.length === 0, problems, happy, cellMap };
}

// ---------- 解題器（關卡產生與提示用） ----------
function variants(piece) {
  const seen = new Set();
  const out = [];
  for (let flip = 0; flip < 2; flip++) {
    for (let rot = 0; rot < 6; rot++) {
      const cells = transformCells(piece, rot, flip);
      const sig = cells.map((c) => `${c.q},${c.r},${c.icon},${c.dir ?? ''}`).sort().join('|');
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push({ rot, flip, cells });
    }
  }
  return out;
}
let VARIANTS = {};
export function rebuildVariants() {
  VARIANTS = Object.fromEntries(PIECES.map((p) => [p.id, variants(p)]));
}
rebuildVariants();

// 列出所有合法擺法（每個拼塊都要放上棋盤）
export function solve(waterKeys, { fixed = [], limit = Infinity, nodeLimit = Infinity } = {}) {
  const water = new Set(waterKeys);
  const pondId = pondsOf(waterKeys);
  const occ = new Map();
  const placements = [];
  const solutions = [];
  let crocPond = null;
  let nodes = 0;
  let aborted = false;

  const fits = (cells) => {
    for (const c of cells) {
      const k = key(c.q, c.r);
      if (!BOARD_SET.has(k) || occ.has(k)) return false;
      if (c.icon === 'croc' && !water.has(k)) return false;
      if (c.icon === 'grass' && water.has(k)) return false;
      if (isAnimal(c.icon)) {
        if (water.has(k)) return false;
        const tk = drinkTarget(c);
        if (!water.has(tk)) return false;
        if (crocPond != null && pondId.get(tk) === crocPond) return false;
      }
    }
    return true;
  };
  const crocOk = () => {
    if (crocPond == null) return true;
    for (const c of occ.values()) if (isAnimal(c.icon) && pondId.get(drinkTarget(c)) === crocPond) return false;
    return true;
  };
  const put = (pl, cells) => {
    for (const c of cells) {
      occ.set(key(c.q, c.r), c);
      if (c.icon === 'croc') crocPond = pondId.get(key(c.q, c.r));
    }
    placements.push(pl);
  };
  const take = (cells) => {
    for (const c of cells) { occ.delete(key(c.q, c.r)); if (c.icon === 'croc') crocPond = null; }
    placements.pop();
  };

  const fixedIds = new Set();
  for (const pl of fixed) {
    const cells = placedCells(pl);
    if (!fits(cells)) return { solutions: [], nodes, invalidFixed: true };
    put(pl, cells);
    fixedIds.add(pl.id);
  }
  if (!crocOk()) return { solutions: [], nodes, invalidFixed: true };
  const todo = PIECES.filter((p) => !fixedIds.has(p.id)); // 鱷魚排第一，可更早剪枝

  const rec = (i) => {
    if (solutions.length >= limit || aborted) return;
    if (++nodes > nodeLimit) { aborted = true; return; }
    if (i === todo.length) { solutions.push(placements.map((p) => ({ ...p }))); return; }
    const p = todo[i];
    for (const v of VARIANTS[p.id]) {
      for (const [q, r] of BOARD) {
        const cells = v.cells.map((c) => ({ ...c, q: c.q + q, r: c.r + r }));
        if (!fits(cells)) continue;
        const pl = { id: p.id, rot: v.rot, flip: v.flip, q, r };
        put(pl, cells);
        if (crocOk()) rec(i + 1);
        take(cells);
        if (solutions.length >= limit || aborted) return;
      }
    }
  };
  rec(0);
  return { solutions, nodes, aborted };
}

// 盤面圖樣簽章（忽略拼塊邊界，只看每格圖案與方向）
export function pictureSig(placements) {
  const out = [];
  for (const pl of placements) for (const c of placedCells(pl)) if (c.icon !== 'none') out.push(`${c.q},${c.r}:${c.icon}:${c.dir ?? ''}`);
  return out.sort().join('|');
}

export function samePlacement(a, b) {
  if (a.id !== b.id) return false;
  const s = (x) => placedCells(x).map((c) => `${c.q},${c.r},${c.icon},${c.dir ?? ''}`).sort().join('|');
  return s(a) === s(b);
}
