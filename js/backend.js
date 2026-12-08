// 帳號與排行榜：有設定 Supabase 就走線上，否則用本機 localStorage
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js?v=2';

const TOKEN_KEY = 'crocpond.session';
const ERR = {
  BAD_USERNAME: '暱稱需要 2～16 個字，不能有空白或特殊符號',
  BAD_PASSWORD: '密碼需要 4～72 個字元',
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

// ---------- 線上（Supabase RPC） ----------
class OnlineBackend {
  constructor() { this.mode = 'online'; this.session = store.get(TOKEN_KEY, null); }
  async rpc(fn, args) {
    const res = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(friendly(data?.message || res.status));
    return data;
  }
  async restore() {
    if (!this.session) return null;
    try {
      const me = await this.rpc('whoami', { p_token: this.session.token });
      if (!me) { this.session = null; store.del(TOKEN_KEY); return null; }
      this.session.username = me.username;
      this.session.guest = !!me.guest;
      store.set(TOKEN_KEY, this.session);
      return { username: me.username, guest: !!me.guest };
    } catch { return this.session ? { username: this.session.username, guest: !!this.session.guest } : null; }
  }
  async register(username, password) { return this.#start(await this.rpc('register', { p_username: username, p_password: password })); }
  async login(username, password) { return this.#start(await this.rpc('login', { p_username: username, p_password: password })); }
  async guest(username) { return this.#start(await this.rpc('guest_login', { p_username: username })); }
  #start(r) { this.session = r; store.set(TOKEN_KEY, r); return { username: r.username, guest: !!r.guest }; }
  async logout() {
    const t = this.session?.token;
    this.session = null; store.del(TOKEN_KEY);
    if (t) try { await this.rpc('logout', { p_token: t }); } catch { /* ignore */ }
  }
  async progress() {
    const rows = await this.rpc('my_scores', { p_token: this.session.token });
    return Object.fromEntries((rows || []).map((r) => [r.level, { best_ms: r.best_ms, stars: r.stars }]));
  }
  async submit(level, ms, stars) {
    return this.rpc('submit_score', { p_token: this.session.token, p_level: level, p_ms: ms, p_stars: stars });
  }
  async leaderboard() { return this.rpc('leaderboard', { p_limit: 50 }); }
  async levelBoard(level) { return this.rpc('level_leaderboard', { p_level: level, p_limit: 10 }); }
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
    if (password.length < 4 || password.length > 72) throw new Error(ERR.BAD_PASSWORD);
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
    const name = this.check(username, 'xxxx');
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

export const backend = SUPABASE_URL && SUPABASE_ANON_KEY ? new OnlineBackend() : new LocalBackend();
