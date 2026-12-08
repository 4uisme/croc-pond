// 帳號與排行榜：有設定 Firebase 就走線上，否則用本機 localStorage
import { FIREBASE_CONFIG } from './config.js?v=3';

const TOKEN_KEY = 'crocpond.session';
const ERR = {
  BAD_USERNAME: '暱稱需要 2～16 個字，不能有空白或特殊符號',
  BAD_PASSWORD: '密碼需要 6～72 個字元',
  USERNAME_TAKEN: '這個暱稱已經有人用了，換一個吧',
  BAD_LOGIN: '暱稱或密碼不對',
  NOT_LOGGED_IN: '登入已過期，請重新登入',
  BAD_SCORE: '成績格式不正確',
};
const friendly = (msg) => {
  for (const k of Object.keys(ERR)) if (String(msg).includes(k)) return ERR[k];
  return '連線失敗，請稍後再試';
};
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式等情況 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

// ---------- 線上（Firebase：Authentication + Firestore） ----------
const SDK = (m) => `https://www.gstatic.com/firebasejs/13.4.0/firebase-${m}.js`;
const NAMES = 'crocpond_names';
const PLAYERS = 'crocpond_players';
const LEVELS = 'crocpond_levels';
// 排行榜排序鍵：過關數 → 星星數 → 總時間（越短越好），合成一個數字就不需要複合索引
const rankKey = (cleared, stars, totalMs) => cleared * 1e13 + stars * 1e10 + Math.max(0, 1e10 - totalMs);

function checkName(username) {
  const name = String(username).trim();
  if (name.length < 2 || name.length > 16 || /[\s<>&"'/\\.#$[\]]/.test(name)) throw new Error(ERR.BAD_USERNAME);
  return name;
}
function checkPassword(password) {
  if (password.length < 6 || password.length > 72) throw new Error(ERR.BAD_PASSWORD);
}

class FirebaseBackend {
  constructor(cfg) { this.mode = 'online'; this.ready = this.#init(cfg); }
  async #init(cfg) {
    const [app, auth, fs] = await Promise.all([import(SDK('app')), import(SDK('auth')), import(SDK('firestore'))]);
    const fbApp = app.initializeApp(cfg, 'croc-pond');
    this.A = auth; this.F = fs;
    this.auth = auth.getAuth(fbApp);
    this.db = fs.getFirestore(fbApp);
    await new Promise((res) => { const un = auth.onAuthStateChanged(this.auth, () => { un(); res(); }); });
  }
  ref(...path) { return this.F.doc(this.db, ...path); }
  async emailFor(key) { return `${(await sha('crocpond:' + key)).slice(0, 40)}@crocpond.example.com`; }
  async #profile(uid) {
    const snap = await this.F.getDoc(this.ref(PLAYERS, uid));
    return snap.exists() ? snap.data() : null;
  }
  async #claim(uid, name, guest) {
    const { setDoc, serverTimestamp } = this.F;
    try {
      await setDoc(this.ref(NAMES, name.toLowerCase()), { uid, username: name, guest, createdAt: serverTimestamp() });
    } catch { throw new Error(ERR.USERNAME_TAKEN); }
    await setDoc(this.ref(PLAYERS, uid), {
      username: name, guest, cleared: 0, stars: 0, totalMs: 0, rankKey: rankKey(0, 0, 0), levels: {}, updatedAt: serverTimestamp(),
    });
    return { username: name, guest };
  }
  async #nameFree(key) {
    const snap = await this.F.getDoc(this.ref(NAMES, key));
    if (snap.exists()) throw new Error(ERR.USERNAME_TAKEN);
  }
  async restore() {
    await this.ready;
    const u = this.auth.currentUser;
    if (!u) return null;
    try {
      const p = await this.#profile(u.uid);
      return p ? { username: p.username, guest: !!p.guest } : null;
    } catch { return null; }
  }
  async register(username, password) {
    await this.ready;
    const name = checkName(username);
    checkPassword(password);
    await this.#nameFree(name.toLowerCase());
    let cred;
    try {
      cred = await this.A.createUserWithEmailAndPassword(this.auth, await this.emailFor(name.toLowerCase()), password);
    } catch (e) {
      if (e.code === 'auth/email-already-in-use') throw new Error(ERR.USERNAME_TAKEN);
      if (e.code === 'auth/weak-password') throw new Error(ERR.BAD_PASSWORD);
      throw new Error(friendly(e.code));
    }
    try { return await this.#claim(cred.user.uid, name, false); } catch (e) {
      try { await this.A.deleteUser(cred.user); } catch { /* ignore */ }
      throw e;
    }
  }
  async guest(username) {
    await this.ready;
    const name = checkName(username);
    await this.#nameFree(name.toLowerCase());
    let user = this.auth.currentUser;
    if (!user || !user.isAnonymous) user = (await this.A.signInAnonymously(this.auth)).user;
    return this.#claim(user.uid, name, true);
  }
  async login(username, password) {
    await this.ready;
    const key = String(username).trim().toLowerCase();
    try {
      const cred = await this.A.signInWithEmailAndPassword(this.auth, await this.emailFor(key), password);
      const p = await this.#profile(cred.user.uid);
      if (!p) throw new Error('BAD_LOGIN');
      return { username: p.username, guest: false };
    } catch (e) {
      if (e.code === 'auth/too-many-requests') throw new Error('嘗試太多次了，請稍後再試');
      if (e.code === 'auth/network-request-failed') throw new Error(friendly(''));
      throw new Error(ERR.BAD_LOGIN);
    }
  }
  async logout() { await this.ready; await this.A.signOut(this.auth); }
  async progress() {
    const p = await this.#profile(this.auth.currentUser.uid);
    return Object.fromEntries(Object.entries(p?.levels || {}).map(([n, v]) => [n, { best_ms: v.ms, stars: v.stars }]));
  }
  async submit(level, ms, stars) {
    const { runTransaction, serverTimestamp, getDoc, setDoc } = this.F;
    const uid = this.auth.currentUser?.uid;
    if (!uid) throw new Error(ERR.NOT_LOGGED_IN);
    const pref = this.ref(PLAYERS, uid);
    let me;
    try {
      me = await runTransaction(this.db, async (tx) => {
        const snap = await tx.get(pref);
        if (!snap.exists()) throw new Error(ERR.NOT_LOGGED_IN);
        const d = snap.data();
        const levels = { ...(d.levels || {}) };
        const old = levels[level];
        levels[level] = { ms: old ? Math.min(old.ms, ms) : ms, stars: old ? Math.max(old.stars, stars) : stars };
        const vals = Object.values(levels);
        const cleared = vals.length;
        const totalStars = vals.reduce((a, b) => a + b.stars, 0);
        const totalMs = vals.reduce((a, b) => a + b.ms, 0);
        tx.set(pref, { username: d.username, guest: !!d.guest, levels, cleared, stars: totalStars, totalMs,
          rankKey: rankKey(cleared, totalStars, totalMs), updatedAt: serverTimestamp() });
        return { username: d.username, guest: !!d.guest, best: levels[level] };
      });
      const lref = this.ref(LEVELS, String(level), 'scores', uid);
      const cur = await getDoc(lref);
      const c = cur.exists() ? cur.data() : null;
      if (!c || me.best.ms < c.ms || me.best.stars > c.stars) {
        await setDoc(lref, { username: me.username, guest: me.guest, ms: me.best.ms, stars: me.best.stars, updatedAt: serverTimestamp() });
      }
    } catch (e) { throw new Error(e.message?.length < 40 && !e.code ? e.message : friendly(e.code)); }
    return { ok: true };
  }
  async leaderboard() {
    const { getDocs, query, collection, orderBy, limit } = this.F;
    const snap = await getDocs(query(collection(this.db, PLAYERS), orderBy('rankKey', 'desc'), limit(80)));
    const rows = snap.docs.map((d) => d.data()).filter((r) => r.cleared > 0).slice(0, 50);
    let rank = 0, prev = null;
    return rows.map((r, i) => {
      if (r.rankKey !== prev) { rank = i + 1; prev = r.rankKey; }
      return { rank, username: r.username, guest: !!r.guest, cleared: r.cleared, stars: r.stars, total_ms: r.totalMs };
    });
  }
  async levelBoard(level) {
    const { getDocs, query, collection, orderBy, limit } = this.F;
    const snap = await getDocs(query(collection(this.db, LEVELS, String(level), 'scores'), orderBy('ms'), limit(10)));
    let rank = 0, prev = null;
    return snap.docs.map((d, i) => {
      const r = d.data();
      if (r.ms !== prev) { rank = i + 1; prev = r.ms; }
      return { rank, username: r.username, guest: !!r.guest, best_ms: r.ms, stars: r.stars };
    });
  }
}

// ---------- 本機（localStorage） ----------
const USERS_KEY = 'crocpond.local.users';
const SCORES_KEY = 'crocpond.local.scores';
async function sha(text) {
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0; for (const ch of text) h = (h * 31 + ch.codePointAt(0)) | 0; return String(h);
}
class LocalBackend {
  constructor() { this.mode = 'local'; this.session = store.get(TOKEN_KEY, null); }
  check(username, password) {
    const name = username.trim();
    if (name.length < 2 || name.length > 16 || /[\s<>&"'/\\]/.test(name)) throw new Error(ERR.BAD_USERNAME);
    if (password.length < 6 || password.length > 72) throw new Error(ERR.BAD_PASSWORD);
    return name;
  }
  async restore() { return this.session ? { username: this.session.username, guest: !!this.session.guest } : null; }
  async register(username, password) {
    const name = this.check(username, password);
    const users = store.get(USERS_KEY, {});
    if (users[name.toLowerCase()]) throw new Error(ERR.USERNAME_TAKEN);
    const salt = Math.random().toString(36).slice(2);
    users[name.toLowerCase()] = { username: name, salt, hash: await sha(salt + password) };
    store.set(USERS_KEY, users);
    return this.#start(name);
  }
  async guest(username) {
    const name = this.check(username, 'xxxxxx');
    const users = store.get(USERS_KEY, {});
    if (users[name.toLowerCase()]) throw new Error(ERR.USERNAME_TAKEN);
    users[name.toLowerCase()] = { username: name, guest: true };
    store.set(USERS_KEY, users);
    return this.#start(name, true);
  }
  async login(username, password) {
    const u = store.get(USERS_KEY, {})[username.trim().toLowerCase()];
    if (!u || u.guest || u.hash !== await sha(u.salt + password)) throw new Error(ERR.BAD_LOGIN);
    return this.#start(u.username);
  }
  #start(username, guest = false) { this.session = { username, guest }; store.set(TOKEN_KEY, this.session); return { username, guest }; }
  async logout() { this.session = null; store.del(TOKEN_KEY); }
  all() { return store.get(SCORES_KEY, {}); }
  async progress() { return this.all()[this.session.username.toLowerCase()] || {}; }
  async submit(level, ms, stars) {
    const all = this.all();
    const me = all[this.session.username.toLowerCase()] ||= {};
    const old = me[level];
    me[level] = { best_ms: old ? Math.min(old.best_ms, ms) : ms, stars: old ? Math.max(old.stars, stars) : stars };
    store.set(SCORES_KEY, all);
    return { ok: true };
  }
  names() { return Object.fromEntries(Object.entries(store.get(USERS_KEY, {})).map(([k, v]) => [k, v.username])); }
  guests() { return new Set(Object.entries(store.get(USERS_KEY, {})).filter(([, v]) => v.guest).map(([k]) => k)); }
  async leaderboard() {
    const names = this.names(), guests = this.guests();
    const rows = Object.entries(this.all()).map(([k, lv]) => {
      const v = Object.values(lv);
      return { username: names[k] || k, guest: guests.has(k), cleared: v.length, stars: v.reduce((a, b) => a + b.stars, 0), total_ms: v.reduce((a, b) => a + b.best_ms, 0) };
    }).filter((r) => r.cleared > 0)
      .sort((a, b) => b.cleared - a.cleared || b.stars - a.stars || a.total_ms - b.total_ms);
    return rows.map((r, i) => ({ rank: i + 1, ...r }));
  }
  async levelBoard(level) {
    const names = this.names(), guests = this.guests();
    return Object.entries(this.all()).filter(([, lv]) => lv[level])
      .map(([k, lv]) => ({ username: names[k] || k, guest: guests.has(k), ...lv[level] }))
      .sort((a, b) => a.best_ms - b.best_ms).slice(0, 10).map((r, i) => ({ rank: i + 1, ...r }));
  }
}

export const backend = FIREBASE_CONFIG ? new FirebaseBackend(FIREBASE_CONFIG) : new LocalBackend();
