-- 鱷魚池塘：帳號與排行榜後端（Supabase / PostgreSQL）
-- 用法：Supabase 專案 → SQL Editor → 貼上整份 → Run。可重複執行。
-- 設計：資料表全部鎖起來（RLS 開啟且不給任何 policy），前端只能透過下面的 RPC 函式存取。

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  username_key text not null unique,
  pass_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.sessions (
  token_hash text primary key,
  player_id uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 days'
);

create table if not exists public.scores (
  player_id uuid not null references public.players(id) on delete cascade,
  level int not null check (level between 1 and 60),
  best_ms int not null check (best_ms > 0),
  stars int not null check (stars between 1 and 3),
  plays int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (player_id, level)
);

-- 訪客帳號：沒有密碼（升級舊版資料庫時也能重複執行）
alter table public.players add column if not exists is_guest boolean not null default false;
alter table public.players alter column pass_hash drop not null;

alter table public.players enable row level security;
alter table public.sessions enable row level security;
alter table public.scores enable row level security;
revoke all on public.players, public.sessions, public.scores from anon, authenticated;

-- 內部：由 token 找玩家
create or replace function public._player_from_token(p_token text)
returns uuid language sql stable security definer set search_path = public, extensions as $$
  select player_id from public.sessions
  where token_hash = encode(digest(p_token, 'sha256'), 'hex') and expires_at > now();
$$;
revoke all on function public._player_from_token(text) from public, anon, authenticated;

create or replace function public._new_session(p_player uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_token text := encode(gen_random_bytes(32), 'hex');
begin
  insert into public.sessions(token_hash, player_id) values (encode(digest(v_token, 'sha256'), 'hex'), p_player);
  delete from public.sessions where expires_at < now();
  return v_token;
end $$;
revoke all on function public._new_session(uuid) from public, anon, authenticated;

-- 暱稱檢查
create or replace function public._check_username(p_username text)
returns text language plpgsql immutable as $$
declare v_name text := btrim(p_username);
begin
  if char_length(v_name) < 2 or char_length(v_name) > 16 or v_name ~ '[[:space:][:cntrl:]<>&"''/\\]' then
    raise exception 'BAD_USERNAME';
  end if;
  return v_name;
end $$;

-- 訪客登入：只要暱稱
create or replace function public.guest_login(p_username text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_name text := public._check_username(p_username); v_id uuid;
begin
  begin
    insert into public.players(username, username_key, pass_hash, is_guest)
    values (v_name, lower(v_name), null, true)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'USERNAME_TAKEN';
  end;
  return json_build_object('token', public._new_session(v_id), 'username', v_name, 'guest', true);
end $$;

-- 註冊
create or replace function public.register(p_username text, p_password text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_name text := public._check_username(p_username); v_id uuid;
begin
  if char_length(p_password) < 4 or char_length(p_password) > 72 then
    raise exception 'BAD_PASSWORD';
  end if;
  begin
    insert into public.players(username, username_key, pass_hash)
    values (v_name, lower(v_name), crypt(p_password, gen_salt('bf', 8)))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'USERNAME_TAKEN';
  end;
  return json_build_object('token', public._new_session(v_id), 'username', v_name, 'guest', false);
end $$;

-- 登入
create or replace function public.login(p_username text, p_password text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_row public.players;
begin
  select * into v_row from public.players where username_key = lower(btrim(p_username));
  if v_row.id is null or v_row.pass_hash is null or v_row.pass_hash <> crypt(p_password, v_row.pass_hash) then
    perform pg_sleep(0.4);
    raise exception 'BAD_LOGIN';
  end if;
  return json_build_object('token', public._new_session(v_row.id), 'username', v_row.username, 'guest', false);
end $$;

create or replace function public.whoami(p_token text)
returns json language sql security definer set search_path = public, extensions as $$
  select json_build_object('username', p.username, 'guest', p.is_guest)
  from public.players p where p.id = public._player_from_token(p_token);
$$;

create or replace function public.logout(p_token text)
returns void language sql security definer set search_path = public, extensions as $$
  delete from public.sessions where token_hash = encode(digest(p_token, 'sha256'), 'hex');
$$;

-- 送出成績：保留最快時間與最多星星
create or replace function public.submit_score(p_token text, p_level int, p_ms int, p_stars int)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_player uuid := public._player_from_token(p_token);
begin
  if v_player is null then raise exception 'NOT_LOGGED_IN'; end if;
  if p_level not between 1 and 60 or p_stars not between 1 and 3 or p_ms < 1500 or p_ms > 86400000 then
    raise exception 'BAD_SCORE';
  end if;
  insert into public.scores(player_id, level, best_ms, stars)
  values (v_player, p_level, p_ms, p_stars)
  on conflict (player_id, level) do update
    set best_ms = least(public.scores.best_ms, excluded.best_ms),
        stars = greatest(public.scores.stars, excluded.stars),
        plays = public.scores.plays + 1,
        updated_at = now();
  return json_build_object('ok', true);
end $$;

create or replace function public.my_scores(p_token text)
returns table(level int, best_ms int, stars int) language sql security definer set search_path = public, extensions as $$
  select s.level, s.best_ms, s.stars from public.scores s where s.player_id = public._player_from_token(p_token);
$$;

-- 總排行：過關數 → 星星數 → 總時間（回傳欄位有變，先刪舊版）
drop function if exists public.leaderboard(int);
create function public.leaderboard(p_limit int default 50)
returns table(rank bigint, username text, guest boolean, cleared bigint, stars bigint, total_ms bigint)
language sql security definer set search_path = public, extensions as $$
  select rank() over (order by count(*) desc, sum(s.stars) desc, sum(s.best_ms) asc),
         p.username, p.is_guest, count(*), sum(s.stars), sum(s.best_ms)
  from public.scores s join public.players p on p.id = s.player_id
  group by p.id, p.username, p.is_guest
  order by 1
  limit least(greatest(p_limit, 1), 200);
$$;

-- 單關最快
drop function if exists public.level_leaderboard(int, int);
create function public.level_leaderboard(p_level int, p_limit int default 10)
returns table(rank bigint, username text, guest boolean, best_ms int, stars int)
language sql security definer set search_path = public, extensions as $$
  select rank() over (order by s.best_ms), p.username, p.is_guest, s.best_ms, s.stars
  from public.scores s join public.players p on p.id = s.player_id
  where s.level = p_level
  order by s.best_ms
  limit least(greatest(p_limit, 1), 100);
$$;

grant execute on function public.register(text, text), public.login(text, text), public.guest_login(text), public.whoami(text),
  public.logout(text), public.submit_score(text, int, int, int), public.my_scores(text),
  public.leaderboard(int), public.level_leaderboard(int, int) to anon, authenticated;
