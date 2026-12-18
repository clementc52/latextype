-- \LaTeX\text{type} backend, schema acct-1: accounts, official TCR, server-authoritative rated survival, learning sync.
--
-- Principles
--  * Email addresses live only in Supabase Auth (auth.users). No table here stores or exposes one.
--  * Clients never write ratings, rating events or attempts. Every change goes through the `game` Edge Function,
--    which runs with the service role and calls the SECURITY DEFINER functions below; those functions are not
--    executable by anon or authenticated users.
--  * Official ratings change only through apply_rating(): one transaction, a row lock on the player's rating, an
--    optimistic version check and an append-only event whose (user, source) is unique, so a result can never be
--    applied twice (replay protection) and every rating has an audit trail that replays to the stored value.
--  * Guest results never enter this database: there is no function that imports a local result.

-- ---------------------------------------------------------------- tables
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  created_at timestamptz not null default now()
);
create unique index profiles_username_ci on public.profiles (lower(username));

-- private, per-user settings (only the owner can read them)
create table public.account_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sync_learning boolean not null default false,
  public_profile boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.ratings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  tcr_state jsonb not null,                  -- tcr.js state (S, rdS, nS, events summary): official, server-computed
  glicko jsonb not null default '{"rating":1500,"rd":350,"vol":0.06,"n":0}',
  tcr numeric,
  status text not null default 'unrated' check (status in ('unrated', 'provisional', 'established')),
  version integer not null default 0,
  updated_at timestamptz not null default now()
);

-- append-only audit log of every official rating change
create table public.rating_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null,                      -- 'surv:<attempt id>' (later: 'match:<id>')
  kind text not null check (kind in ('surv', 'void', 'mp')),
  before jsonb, after jsonb, detail jsonb,
  versions jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (user_id, source)
);

-- the bank of expressions rated play draws from (loaded by tools/server/load_items.js; only fully supported rows)
create table public.rated_items (
  sid text primary key,
  src text not null,
  t real not null,                           -- model completion time (s)
  d smallint not null,                       -- difficulty 1..99 (app.js diff(T))
  h text not null,                           -- canonical hash (canon-4)
  st text not null default ''                -- structure type (rated.js structType), for the no-long-runs rule
);
create index rated_items_d on public.rated_items (d);

create table public.rated_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null check (state in ('committed', 'active', 'completed', 'abandoned', 'invalidated')),
  seq jsonb not null,                        -- [{sid, src, t, h, lim}] secret: never returned whole (lim: time limit, ms)
  k integer not null default 0,              -- number of expressions revealed
  pending boolean not null default false,    -- the last revealed expression is waiting for its outcome
  shown_at timestamptz,                      -- server time the pending expression was revealed
  limit_ms integer,                          -- its time limit
  miss integer not null default 0,
  obs jsonb not null default '[]',
  end_reason text,
  rated boolean not null default false,      -- its rating event has been applied
  versions jsonb not null default '{}',
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  ended_at timestamptz
);
create index rated_attempts_user on public.rated_attempts (user_id, created_at desc);

create table public.learn_progress (
  user_id uuid primary key references auth.users (id) on delete cascade,
  doc jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table public.rate_limits (
  user_id uuid not null,
  bucket text not null,
  window_start timestamptz not null,
  n integer not null,
  primary key (user_id, bucket)
);

-- ---------------------------------------------------------------- row level security
alter table public.profiles enable row level security;
alter table public.account_settings enable row level security;
alter table public.ratings enable row level security;
alter table public.rating_events enable row level security;
alter table public.rated_items enable row level security;
alter table public.rated_attempts enable row level security;
alter table public.learn_progress enable row level security;
alter table public.rate_limits enable row level security;

-- usernames are public; nothing else about an account is
create policy profiles_read on public.profiles for select to anon, authenticated using (true);
create policy settings_own on public.account_settings for select to authenticated using (user_id = auth.uid());
-- ratings of public profiles are public (leaderboards); a private profile's rating is visible to its owner only
create policy ratings_read on public.ratings for select to anon, authenticated
  using (user_id = auth.uid() or exists (select 1 from public.account_settings s where s.user_id = ratings.user_id and s.public_profile)
         or not exists (select 1 from public.account_settings s where s.user_id = ratings.user_id));
create policy events_own on public.rating_events for select to authenticated using (user_id = auth.uid());
create policy learn_own_read on public.learn_progress for select to authenticated using (user_id = auth.uid());
-- rated_items, rated_attempts, rate_limits: no policy at all, so no client can read or write them

-- table privileges: read where a policy allows; no client writes anywhere (writes go through the Edge Function)
revoke all on public.profiles, public.account_settings, public.ratings, public.rating_events, public.rated_items,
  public.rated_attempts, public.learn_progress, public.rate_limits from anon, authenticated;
grant select on public.profiles, public.ratings to anon, authenticated;
grant select on public.account_settings, public.rating_events, public.learn_progress to authenticated;

-- ---------------------------------------------------------------- functions (service role only)
-- rate limiting: true when the call is allowed (fixed window, atomic)
create function public.rl_hit(p_user uuid, p_bucket text, p_window_s integer, p_max integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.rate_limits;
begin
  insert into public.rate_limits as x (user_id, bucket, window_start, n) values (p_user, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update
    set n = case when x.window_start < now() - make_interval(secs => p_window_s) then 1 else x.n + 1 end,
        window_start = case when x.window_start < now() - make_interval(secs => p_window_s) then now() else x.window_start end
  returning * into r;
  return r.n <= p_max;
end $$;

-- the caller must be a confirmed (verified email) user
create function public.require_verified(p_user uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not exists (select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null) then
    raise exception 'not_verified' using errcode = 'P0001';
  end if;
end $$;

create function public.set_username(p_user uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_verified(p_user);
  if p_name !~ '^[A-Za-z0-9_]{3,20}$' then raise exception 'bad_username' using errcode = 'P0001'; end if;
  begin
    insert into public.profiles (id, username) values (p_user, p_name)
    on conflict (id) do update set username = excluded.username;
  exception when unique_violation then raise exception 'username_taken' using errcode = 'P0001';
  end;
  insert into public.account_settings (user_id) values (p_user) on conflict do nothing;
  return p_name;
end $$;

-- candidate expressions for one rated sequence: for each target difficulty, a random sample around it
create function public.rated_candidates(p_targets integer[], p_band integer, p_per integer, p_exclude text[])
returns setof public.rated_items language sql security definer set search_path = public as $$
  select distinct on (i.sid) i.* from unnest(p_targets) as t(d)
  cross join lateral (select * from public.rated_items r where r.d between t.d - p_band and t.d + p_band
                      and not (r.sid = any (p_exclude)) order by random() limit p_per) i
$$;

-- commit an attempt: one per user at a time, at most p_per_day per UTC day (invalidated ones do not count)
create function public.start_attempt(p_user uuid, p_seq jsonb, p_per_day integer, p_stale_s integer, p_versions jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_n integer;
begin
  perform public.require_verified(p_user);
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 7));          -- serialize this user's starts
  if exists (select 1 from public.rated_attempts a where a.user_id = p_user and a.state in ('committed', 'active')
             and a.last_seen > now() - make_interval(secs => p_stale_s)) then
    raise exception 'attempt_running' using errcode = 'P0001';
  end if;
  select count(*) into v_n from public.rated_attempts a where a.user_id = p_user and a.state <> 'invalidated'
    and (a.created_at at time zone 'utc')::date = (now() at time zone 'utc')::date;
  if v_n >= p_per_day then raise exception 'daily_limit' using errcode = 'P0001'; end if;
  insert into public.rated_attempts (user_id, state, seq, versions) values (p_user, 'committed', p_seq, p_versions) returning id into v_id;
  return v_id;
end $$;

-- live attempts of a user that went quiet: the Edge Function finalizes them (as abandoned) before anything else
create function public.stale_attempts(p_user uuid, p_stale_s integer) returns setof uuid
language sql security definer set search_path = public as $$
  select id from public.rated_attempts where user_id = p_user and state in ('committed', 'active')
    and last_seen <= now() - make_interval(secs => p_stale_s)
  union all
  select id from public.rated_attempts where user_id = p_user and state in ('completed', 'abandoned') and not rated
$$;

-- reveal the next expression (server time starts now). A repeated call while one is pending returns the same one
-- with its original reveal time, so reloading never resets a clock.
create function public.reveal(p_user uuid, p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.rated_attempts; it jsonb;
begin
  select * into a from public.rated_attempts where id = p_attempt and user_id = p_user for update;
  if not found then raise exception 'no_attempt' using errcode = 'P0001'; end if;
  if a.state not in ('committed', 'active') then raise exception 'attempt_over' using errcode = 'P0001'; end if;
  if a.pending then
    update public.rated_attempts set last_seen = now() where id = a.id;
    it := a.seq -> (a.k - 1);
    return jsonb_build_object('k', a.k - 1, 'src', it ->> 'src', 't', (it ->> 't')::real, 'limit_ms', a.limit_ms,
      'elapsed_ms', floor(extract(epoch from now() - a.shown_at) * 1000), 'again', true);
  end if;
  if a.k >= jsonb_array_length(a.seq) then raise exception 'sequence_done' using errcode = 'P0001'; end if;
  it := a.seq -> a.k;
  update public.rated_attempts set state = 'active', k = a.k + 1, pending = true, shown_at = now(), limit_ms = (it ->> 'lim')::integer, last_seen = now()
    where id = a.id;
  return jsonb_build_object('k', a.k, 'src', it ->> 'src', 't', (it ->> 't')::real, 'limit_ms', (it ->> 'lim')::integer, 'elapsed_ms', 0, 'again', false);
end $$;

-- the outcome of the pending expression. p_ok: the Edge Function's equivalence check accepted the answer.
-- Time is measured here, by the database clock: solved only if accepted within limit + grace.
create function public.settle(p_user uuid, p_attempt uuid, p_k integer, p_claim text, p_ok boolean, p_grace_ms integer, p_lives integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.rated_attempts; v_ms integer; v_kind text; it jsonb;
begin
  select * into a from public.rated_attempts where id = p_attempt and user_id = p_user for update;
  if not found then raise exception 'no_attempt' using errcode = 'P0001'; end if;
  if a.state not in ('committed', 'active') then raise exception 'attempt_over' using errcode = 'P0001'; end if;
  if not a.pending or p_k <> a.k - 1 then raise exception 'not_pending' using errcode = 'P0001'; end if;   -- replays and stale answers
  v_ms := floor(extract(epoch from now() - a.shown_at) * 1000);
  if p_claim = 'answer' then
    if not p_ok then
      if v_ms <= a.limit_ms + p_grace_ms then
        update public.rated_attempts set last_seen = now() where id = a.id;
        return jsonb_build_object('settled', false, 'ms', v_ms);                -- wrong answer: keep typing
      end if;
      v_kind := 'timeout';
    elsif v_ms <= a.limit_ms + p_grace_ms then v_kind := 'solved';
    else v_kind := 'timeout';
    end if;
  elsif p_claim = 'skip' then v_kind := 'skipped';
  elsif p_claim = 'timeout' then
    if v_ms < a.limit_ms then
      update public.rated_attempts set last_seen = now() where id = a.id;
      return jsonb_build_object('settled', false, 'ms', v_ms, 'early', true);   -- the client's clock ran ahead
    end if;
    v_kind := 'timeout';
  else raise exception 'bad_claim' using errcode = 'P0001';
  end if;
  it := a.seq -> (a.k - 1);
  update public.rated_attempts set pending = false, last_seen = now(),
    miss = a.miss + case when v_kind = 'solved' then 0 else 1 end,
    obs = a.obs || jsonb_build_array(jsonb_build_object('T', (it ->> 't')::real, 'ms', least(v_ms, a.limit_ms), 'kind', v_kind, 'lim', a.limit_ms, 'sid', it ->> 'sid'))
    where id = a.id returning * into a;
  return jsonb_build_object('settled', true, 'kind', v_kind, 'ms', v_ms, 'miss', a.miss, 'over', a.miss > p_lives or a.k >= jsonb_array_length(a.seq));
end $$;

-- end an attempt (terminal), returning what the rating needs. An abandoned run counts the expression on screen as
-- a timeout (added by the Edge Function from seq_t and k, exactly as in the browser engine).
create function public.end_attempt(p_user uuid, p_attempt uuid, p_end text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.rated_attempts;
begin
  select * into a from public.rated_attempts where id = p_attempt and user_id = p_user for update;
  if not found then raise exception 'no_attempt' using errcode = 'P0001'; end if;
  if a.state in ('committed', 'active') then
    update public.rated_attempts set state = case when p_end = 'abandoned' then 'abandoned' else 'completed' end,
      end_reason = coalesce(p_reason, p_end), ended_at = now(), pending = false where id = a.id returning * into a;
  end if;
  return jsonb_build_object('id', a.id, 'state', a.state, 'end', a.end_reason, 'rated', a.rated, 'k', a.k, 'miss', a.miss, 'obs', a.obs,
    'seq_t', (select coalesce(jsonb_agg((x ->> 't')::real), '[]') from jsonb_array_elements(a.seq) x), 'versions', a.versions, 'pending_was', a.pending);
end $$;

-- the only way an official rating changes
create function public.apply_rating(p_user uuid, p_source text, p_kind text, p_expect integer, p_state jsonb, p_tcr numeric,
  p_status text, p_before jsonb, p_after jsonb, p_detail jsonb, p_versions jsonb, p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.ratings;
begin
  insert into public.ratings (user_id, tcr_state) values (p_user, '{}') on conflict do nothing;
  select * into r from public.ratings where user_id = p_user for update;
  if exists (select 1 from public.rating_events e where e.user_id = p_user and e.source = p_source) then
    if p_attempt is not null then update public.rated_attempts set rated = true where id = p_attempt and user_id = p_user; end if;
    return jsonb_build_object('applied', false, 'reason', 'duplicate');
  end if;
  if r.version <> p_expect then raise exception 'version_conflict' using errcode = 'P0001'; end if;
  insert into public.rating_events (user_id, source, kind, before, after, detail, versions)
    values (p_user, p_source, p_kind, p_before, p_after, p_detail, p_versions);
  update public.ratings set tcr_state = p_state, tcr = p_tcr, status = p_status, version = r.version + 1, updated_at = now() where user_id = p_user;
  if p_attempt is not null then update public.rated_attempts set rated = true where id = p_attempt and user_id = p_user; end if;
  return jsonb_build_object('applied', true, 'version', r.version + 1);
end $$;

create function public.save_learning(p_user uuid, p_doc jsonb, p_expect integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if pg_column_size(p_doc) > 512000 then raise exception 'too_large' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.account_settings s where s.user_id = p_user and s.sync_learning) then
    raise exception 'sync_off' using errcode = 'P0001';
  end if;
  insert into public.learn_progress as l (user_id, doc) values (p_user, p_doc)
    on conflict (user_id) do update set doc = excluded.doc, version = l.version + 1, updated_at = now()
    where l.version = p_expect
  returning version into v;
  if v is null then raise exception 'version_conflict' using errcode = 'P0001'; end if;
  return v;
end $$;

create function public.set_settings(p_user uuid, p_sync boolean, p_public boolean) returns void
language sql security definer set search_path = public as $$
  insert into public.account_settings (user_id, sync_learning, public_profile) values (p_user, coalesce(p_sync, false), coalesce(p_public, true))
  on conflict (user_id) do update set sync_learning = coalesce(p_sync, account_settings.sync_learning),
    public_profile = coalesce(p_public, account_settings.public_profile), updated_at = now();
$$;

-- personal data export: everything stored about the user (the email address comes from Auth, shown only to them)
create function public.export_account(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = p_user),
    'settings', (select to_jsonb(s) from public.account_settings s where s.user_id = p_user),
    'rating', (select to_jsonb(r) from public.ratings r where r.user_id = p_user),
    'rating_events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]') from public.rating_events e where e.user_id = p_user),
    'rated_attempts', (select coalesce(jsonb_agg(to_jsonb(a) - 'seq' order by a.created_at), '[]') from public.rated_attempts a where a.user_id = p_user),
    'learning', (select l.doc from public.learn_progress l where l.user_id = p_user))
$$;

create function public.my_account(p_user uuid) returns jsonb
language sql security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'verified', (select u.email_confirmed_at is not null from auth.users u where u.id = p_user),
    'username', (select p.username from public.profiles p where p.id = p_user),
    'settings', (select jsonb_build_object('sync_learning', s.sync_learning, 'public_profile', s.public_profile) from public.account_settings s where s.user_id = p_user),
    'rating', (select jsonb_build_object('tcr', r.tcr, 'status', r.status, 'version', r.version, 'state', r.tcr_state, 'glicko', r.glicko) from public.ratings r where r.user_id = p_user),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', e.created_at, 'kind', e.kind, 'after', e.after) order by e.id), '[]')
                from (select * from public.rating_events where user_id = p_user order by id desc limit 200) e),
    'attempts_today', (select count(*) from public.rated_attempts a where a.user_id = p_user and a.state <> 'invalidated'
                       and (a.created_at at time zone 'utc')::date = (now() at time zone 'utc')::date),
    'learning_version', (select l.version from public.learn_progress l where l.user_id = p_user))
$$;

create function public.recent_sids(p_user uuid, p_attempts integer) returns text[]
language sql security definer set search_path = public as $$
  select coalesce(array_agg(x ->> 'sid'), '{}') from (select seq from public.rated_attempts where user_id = p_user order by created_at desc limit p_attempts) a,
    jsonb_array_elements(a.seq) x
$$;

do $$ declare f text; begin
  foreach f in array array['rl_hit(uuid,text,integer,integer)', 'require_verified(uuid)', 'set_username(uuid,text)',
    'rated_candidates(integer[],integer,integer,text[])', 'start_attempt(uuid,jsonb,integer,integer,jsonb)', 'stale_attempts(uuid,integer)',
    'reveal(uuid,uuid)', 'settle(uuid,uuid,integer,text,boolean,integer,integer)', 'end_attempt(uuid,uuid,text,text)',
    'apply_rating(uuid,text,text,integer,jsonb,numeric,text,jsonb,jsonb,jsonb,jsonb,uuid)', 'save_learning(uuid,jsonb,integer)',
    'set_settings(uuid,boolean,boolean)', 'export_account(uuid)', 'my_account(uuid)', 'recent_sids(uuid,integer)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
