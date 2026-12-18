-- \LaTeX\text{type} backend, schema tcr3-1: TCR-3 ratings, ranked timed sets, ranked matches and tournaments,
-- leaderboards (global, country, university, friends, nearby), affiliations, integrity flags, checker corrections.
-- Applies on top of 20261218000000_accounts_rated.sql. Same principles: clients never write; every change goes
-- through the `game` Edge Function and these SECURITY DEFINER functions, executable by the service role only.

-- ---------------------------------------------------------------- rated pool: citation and field per expression
alter table public.rated_items add column if not exists aid text not null default '';      -- arXiv id
alter table public.rated_items add column if not exists field text not null default '';
alter table public.rated_items add column if not exists kind text not null default '';
alter table public.rated_items add column if not exists title text not null default '';
alter table public.rated_items add column if not exists au text not null default '';
alter table public.rated_items add column if not exists lic text not null default '';

-- calibrated item residuals (items-1). Empty = every expression uses its corpus-model prior (b = 0, vb = 0.0625).
create table public.item_params (
  sid text primary key, b real not null, vb real not null, n integer not null default 0, version text not null, updated_at timestamptz not null default now());

-- ---------------------------------------------------------------- attempts of every rated mode
alter table public.rated_attempts add column if not exists mode text not null default 'surv' check (mode in ('surv', 'timed', 'match'));
alter table public.rated_attempts add column if not exists match_id uuid;
create index if not exists rated_attempts_match on public.rated_attempts (match_id);
alter table public.rating_events drop constraint if exists rating_events_kind_check;
alter table public.rating_events add constraint rating_events_kind_check check (kind in ('surv', 'void', 'mp', 'timed', 'match', 'recompute'));

-- ---------------------------------------------------------------- official rating (tcr-3)
create table public.ratings3 (
  user_id uuid primary key references auth.users (id) on delete cascade,
  state jsonb not null,                      -- tcr3.js posterior (mean, covariance, counts): server-computed
  tcr numeric, rd numeric, cons numeric,     -- TCR, RD, conservative rating TCR − 2·RD
  status text not null default 'unrated' check (status in ('unrated', 'provisional', 'established')),
  rank text not null default 'finite',
  fields jsonb not null default '[]', modes jsonb not null default '{}',
  n integer not null default 0, peak numeric, last_at timestamptz,
  version integer not null default 0, updated_at timestamptz not null default now());
create index ratings3_tcr on public.ratings3 (tcr desc) where status = 'established';

-- ---------------------------------------------------------------- profiles: country, affiliation, privacy
alter table public.profiles add column if not exists country text check (country is null or country ~ '^[A-Z]{2}$');
alter table public.profiles add column if not exists affiliation text;
alter table public.profiles add column if not exists affiliation_verified boolean not null default false;
alter table public.account_settings add column if not exists show_country boolean not null default true;
alter table public.account_settings add column if not exists show_affiliation boolean not null default true;

create table public.university_domains (domain text primary key, name text not null, country text);

create table public.friends (
  a uuid not null references auth.users (id) on delete cascade,     -- requester
  b uuid not null references auth.users (id) on delete cascade,
  state text not null default 'pending' check (state in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (a, b), check (a <> b));

-- ---------------------------------------------------------------- matches and tournaments
create table public.matches (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('duel', 'tournament')),
  state text not null default 'scheduled' check (state in ('scheduled', 'done', 'void')),
  title text, seq jsonb not null,            -- identical sequence for every player: secret until revealed one by one
  start_at timestamptz not null, join_until timestamptz not null, deadline timestamptz not null,
  max_players integer not null default 2, rematch_of uuid, created_at timestamptz not null default now());
create index matches_start on public.matches (kind, start_at);
create table public.match_players (
  match_id uuid not null references public.matches (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  attempt_id uuid, joined_at timestamptz not null default now(), place integer, solved integer, total_ms integer,
  rematch boolean not null default false,
  primary key (match_id, user_id));
create index match_players_user on public.match_players (user_id, joined_at desc);
create table public.match_queue (
  user_id uuid primary key references auth.users (id) on delete cascade,
  tcr numeric not null, only_with uuid, joined_at timestamptz not null default now(), seen_at timestamptz not null default now());

-- ---------------------------------------------------------------- integrity
create table public.integrity_params (key text primary key, value jsonb not null);      -- never readable by clients
create table public.integrity_flags (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade, attempt_id uuid, k integer,
  kind text not null, detail jsonb, state text not null default 'open' check (state in ('open', 'cleared', 'voided')),
  created_at timestamptz not null default now());
-- confirmed checker errors: an answer wrongly rejected becomes 'solved' at the given time; 'void' leaves the item out.
-- After inserting a correction, the player's rating is recomputed from the stored attempts (see server/README.md).
create table public.checker_corrections (
  attempt_id uuid not null, k integer not null, decision text not null check (decision in ('solved', 'void')), ms integer,
  note text, created_at timestamptz not null default now(), primary key (attempt_id, k));

-- ---------------------------------------------------------------- row level security
alter table public.item_params enable row level security;
alter table public.ratings3 enable row level security;
alter table public.university_domains enable row level security;
alter table public.friends enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.match_queue enable row level security;
alter table public.integrity_params enable row level security;
alter table public.integrity_flags enable row level security;
alter table public.checker_corrections enable row level security;
create policy ratings3_read on public.ratings3 for select to anon, authenticated
  using (user_id = auth.uid() or exists (select 1 from public.account_settings s where s.user_id = ratings3.user_id and s.public_profile)
         or not exists (select 1 from public.account_settings s where s.user_id = ratings3.user_id));
create policy friends_own on public.friends for select to authenticated using (a = auth.uid() or b = auth.uid());
revoke all on public.item_params, public.ratings3, public.university_domains, public.friends, public.matches, public.match_players,
  public.match_queue, public.integrity_params, public.integrity_flags, public.checker_corrections from anon, authenticated;
grant select on public.ratings3 to anon, authenticated;
grant select on public.friends to authenticated;
-- profiles: country and affiliation follow the owner's privacy settings, so the public read goes through a view
revoke select on public.profiles from anon, authenticated;
create view public.public_profiles with (security_invoker = false) as
  select p.id, p.username, p.created_at,
    case when coalesce(s.show_country, true) then p.country end as country,
    case when coalesce(s.show_affiliation, true) and p.affiliation_verified then p.affiliation end as affiliation
  from public.profiles p left join public.account_settings s on s.user_id = p.id
  where coalesce(s.public_profile, true);
grant select on public.public_profiles to anon, authenticated;

-- ---------------------------------------------------------------- functions (service role only)
-- start an attempt of a mode: one live attempt per user, a daily allowance per mode (matches and tournaments: p_per_day)
create function public.start_attempt2(p_user uuid, p_mode text, p_seq jsonb, p_per_day integer, p_stale_s integer, p_versions jsonb, p_match uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_n integer;
begin
  perform public.require_verified(p_user);
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 7));
  if exists (select 1 from public.rated_attempts a where a.user_id = p_user and a.state in ('committed', 'active')
             and a.last_seen > now() - make_interval(secs => p_stale_s)) then
    raise exception 'attempt_running' using errcode = 'P0001';
  end if;
  if p_per_day is not null then
    select count(*) into v_n from public.rated_attempts a where a.user_id = p_user and a.mode = p_mode and a.state <> 'invalidated'
      and (a.created_at at time zone 'utc')::date = (now() at time zone 'utc')::date;
    if v_n >= p_per_day then raise exception 'daily_limit' using errcode = 'P0001'; end if;
  end if;
  insert into public.rated_attempts (user_id, state, seq, versions, mode, match_id) values (p_user, 'committed', p_seq, p_versions, p_mode, p_match)
    returning id into v_id;
  return v_id;
end $$;

-- reveal, as before, but a match expression is not shown before the match starts
create or replace function public.reveal(p_user uuid, p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.rated_attempts; it jsonb; v_start timestamptz;
begin
  select * into a from public.rated_attempts where id = p_attempt and user_id = p_user for update;
  if not found then raise exception 'no_attempt' using errcode = 'P0001'; end if;
  if a.state not in ('committed', 'active') then raise exception 'attempt_over' using errcode = 'P0001'; end if;
  if a.match_id is not null then
    select start_at into v_start from public.matches where id = a.match_id;
    if v_start > now() then raise exception 'not_started' using errcode = 'P0001'; end if;
  end if;
  if a.pending then
    update public.rated_attempts set last_seen = now() where id = a.id;
    it := a.seq -> (a.k - 1);
    return jsonb_build_object('k', a.k - 1, 'src', it ->> 'src', 'sid', it ->> 'sid', 't', (it ->> 't')::real, 'limit_ms', a.limit_ms,
      'elapsed_ms', floor(extract(epoch from now() - a.shown_at) * 1000), 'again', true, 'n', jsonb_array_length(a.seq), 'mode', a.mode);
  end if;
  if a.k >= jsonb_array_length(a.seq) then raise exception 'sequence_done' using errcode = 'P0001'; end if;
  it := a.seq -> a.k;
  update public.rated_attempts set state = 'active', k = a.k + 1, pending = true, shown_at = now(), limit_ms = (it ->> 'lim')::integer, last_seen = now()
    where id = a.id;
  return jsonb_build_object('k', a.k, 'src', it ->> 'src', 'sid', it ->> 'sid', 't', (it ->> 't')::real, 'limit_ms', (it ->> 'lim')::integer,
    'elapsed_ms', 0, 'again', false, 'n', jsonb_array_length(a.seq), 'mode', a.mode);
end $$;

-- settle, as before, plus the claim 'void' (ambiguous checker result: the expression is left out, no miss)
create or replace function public.settle(p_user uuid, p_attempt uuid, p_k integer, p_claim text, p_ok boolean, p_grace_ms integer, p_lives integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.rated_attempts; v_ms integer; v_kind text; it jsonb;
begin
  select * into a from public.rated_attempts where id = p_attempt and user_id = p_user for update;
  if not found then raise exception 'no_attempt' using errcode = 'P0001'; end if;
  if a.state not in ('committed', 'active') then raise exception 'attempt_over' using errcode = 'P0001'; end if;
  if not a.pending or p_k <> a.k - 1 then raise exception 'not_pending' using errcode = 'P0001'; end if;
  v_ms := floor(extract(epoch from now() - a.shown_at) * 1000);
  if p_claim = 'answer' then
    if not p_ok then
      if v_ms <= a.limit_ms + p_grace_ms then
        update public.rated_attempts set last_seen = now() where id = a.id;
        return jsonb_build_object('settled', false, 'ms', v_ms);
      end if;
      v_kind := 'timeout';
    elsif v_ms <= a.limit_ms + p_grace_ms then v_kind := 'solved';
    else v_kind := 'timeout';
    end if;
  elsif p_claim = 'skip' then v_kind := 'skipped';
  elsif p_claim = 'void' then
    -- at most two expressions per attempt can be left out as ambiguous; past that the form simply does not count yet
    if (select count(*) from jsonb_array_elements(a.obs) o where o ->> 'kind' = 'void') >= 2 then
      update public.rated_attempts set last_seen = now() where id = a.id;
      return jsonb_build_object('settled', false, 'ms', v_ms, 'void_cap', true);
    end if;
    v_kind := 'void';
  elsif p_claim = 'timeout' then
    if v_ms < a.limit_ms then
      update public.rated_attempts set last_seen = now() where id = a.id;
      return jsonb_build_object('settled', false, 'ms', v_ms, 'early', true);
    end if;
    v_kind := 'timeout';
  else raise exception 'bad_claim' using errcode = 'P0001';
  end if;
  it := a.seq -> (a.k - 1);
  update public.rated_attempts set pending = false, last_seen = now(),
    miss = a.miss + case when v_kind in ('solved', 'void') then 0 else 1 end,
    obs = a.obs || jsonb_build_array(jsonb_build_object('T', (it ->> 't')::real, 'ms', least(v_ms, a.limit_ms), 'kind', v_kind, 'lim', a.limit_ms, 'sid', it ->> 'sid'))
    where id = a.id returning * into a;
  return jsonb_build_object('settled', true, 'kind', v_kind, 'ms', v_ms, 'miss', a.miss, 'k', a.k,
    'over', a.miss > p_lives or a.k >= jsonb_array_length(a.seq));
end $$;

-- the only way a tcr-3 rating changes: row lock, optimistic version, append-only event with a unique source
create function public.apply_rating3(p_user uuid, p_source text, p_kind text, p_expect integer, p_state jsonb, p_sum jsonb,
  p_before jsonb, p_after jsonb, p_detail jsonb, p_versions jsonb, p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.ratings3;
begin
  insert into public.ratings3 (user_id, state) values (p_user, '{}') on conflict do nothing;
  select * into r from public.ratings3 where user_id = p_user for update;
  if exists (select 1 from public.rating_events e where e.user_id = p_user and e.source = p_source) then
    if p_attempt is not null then update public.rated_attempts set rated = true where id = p_attempt and user_id = p_user; end if;
    return jsonb_build_object('applied', false, 'reason', 'duplicate');
  end if;
  if r.version <> p_expect then raise exception 'version_conflict' using errcode = 'P0001'; end if;
  insert into public.rating_events (user_id, source, kind, before, after, detail, versions)
    values (p_user, p_source, p_kind, p_before, p_after, p_detail, p_versions);
  update public.ratings3 set state = p_state, tcr = (p_sum ->> 'tcr')::numeric, rd = (p_sum ->> 'rd')::numeric, cons = (p_sum ->> 'cons')::numeric,
    status = p_sum ->> 'status', rank = coalesce(p_sum ->> 'rank', 'finite'), fields = coalesce(p_sum -> 'fields', '[]'), modes = coalesce(p_sum -> 'modes', '{}'),
    n = coalesce((p_sum ->> 'n')::integer, 0), peak = (p_sum ->> 'peak')::numeric, last_at = case when p_kind = 'void' then r.last_at else now() end,
    version = r.version + 1, updated_at = now() where user_id = p_user;
  if p_attempt is not null then update public.rated_attempts set rated = true where id = p_attempt and user_id = p_user; end if;
  return jsonb_build_object('applied', true, 'version', r.version + 1);
end $$;

-- everything needed to compute a rating event or to recompute a rating from scratch: ended attempts in order, with the
-- field of every expression, calibrated item residuals and confirmed checker corrections
create function public.attempt_obs(p_user uuid, p_attempt uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'mode', a.mode, 'state', a.state, 'end', a.end_reason, 'k', a.k, 'miss', a.miss,
      'at', a.ended_at, 'created', a.created_at, 'match', a.match_id,
      'seq', (select jsonb_agg(jsonb_build_object('t', (x ->> 't')::real, 'lim', (x ->> 'lim')::integer, 'sid', x ->> 'sid', 'field', coalesce(ri.field, '')))
               from jsonb_array_elements(a.seq) with ordinality s(x, i) left join public.rated_items ri on ri.sid = x ->> 'sid'),
      'obs', (select coalesce(jsonb_agg(o.x || jsonb_build_object('field', coalesce(ri.field, ''), 'b', ip.b, 'vb', ip.vb, 'fix', cc.decision, 'fix_ms', cc.ms) order by o.i), '[]')
               from jsonb_array_elements(a.obs) with ordinality o(x, i)
               left join public.rated_items ri on ri.sid = o.x ->> 'sid'
               left join public.item_params ip on ip.sid = o.x ->> 'sid'
               left join public.checker_corrections cc on cc.attempt_id = a.id and cc.k = o.i - 1)) order by a.created_at), '[]')
  from public.rated_attempts a
  where a.user_id = p_user and (p_attempt is null and a.state in ('completed', 'abandoned') or a.id = p_attempt)
$$;

create function public.end_attempt2(p_user uuid, p_attempt uuid, p_end text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.rated_attempts;
begin
  select * into a from public.rated_attempts where id = p_attempt and user_id = p_user for update;
  if not found then raise exception 'no_attempt' using errcode = 'P0001'; end if;
  if a.state in ('committed', 'active') then
    update public.rated_attempts set state = case when p_end = 'abandoned' then 'abandoned' else 'completed' end,
      end_reason = coalesce(p_reason, p_end), ended_at = now(), pending = false where id = a.id returning * into a;
  end if;
  return jsonb_build_object('id', a.id, 'state', a.state, 'end', a.end_reason, 'rated', a.rated, 'k', a.k, 'miss', a.miss, 'mode', a.mode,
    'match', a.match_id, 'versions', a.versions, 'pending_was', a.pending);
end $$;

create function public.rating3_get(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('state', r.state, 'version', r.version, 'tcr', r.tcr, 'rd', r.rd, 'status', r.status, 'rank', r.rank, 'peak', r.peak)
  from public.ratings3 r where r.user_id = p_user
$$;

-- recompute: replace the state (used for the tcr-1 → tcr-3 migration and after checker corrections). Audit event kept.
create function public.set_rating3(p_user uuid, p_state jsonb, p_sum jsonb, p_detail jsonb, p_versions jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.ratings3 (user_id, state) values (p_user, '{}') on conflict do nothing;
  insert into public.rating_events (user_id, source, kind, before, after, detail, versions)
    select p_user, 'recompute:' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'), 'recompute',
      jsonb_build_object('tcr', r.tcr, 'rd', r.rd, 'status', r.status), p_sum, p_detail, p_versions from public.ratings3 r where r.user_id = p_user;
  update public.ratings3 set state = p_state, tcr = (p_sum ->> 'tcr')::numeric, rd = (p_sum ->> 'rd')::numeric, cons = (p_sum ->> 'cons')::numeric,
    status = p_sum ->> 'status', rank = coalesce(p_sum ->> 'rank', 'finite'), fields = coalesce(p_sum -> 'fields', '[]'), modes = coalesce(p_sum -> 'modes', '{}'),
    n = coalesce((p_sum ->> 'n')::integer, 0), peak = (p_sum ->> 'peak')::numeric, version = version + 1, updated_at = now() where user_id = p_user;
end $$;

-- matchmaking (one transaction, serialized): pair with the closest waiting player inside the widening window, never more
-- than p_cap rated matches against the same opponent in 7 days; otherwise wait in the queue. Returns the opponent or null.
create function public.pair_or_enqueue(p_user uuid, p_tcr numeric, p_base numeric, p_rate numeric, p_cap integer, p_only uuid, p_stale_s integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_opp uuid;
begin
  perform public.require_verified(p_user);
  perform pg_advisory_xact_lock(4242);
  delete from public.match_queue where seen_at < now() - make_interval(secs => p_stale_s);
  select q.user_id into v_opp from public.match_queue q
    where q.user_id <> p_user
      and (p_only is null or q.user_id = p_only) and (q.only_with is null or q.only_with = p_user)
      and (p_only is not null or abs(q.tcr - p_tcr) <= p_base + p_rate * extract(epoch from now() - least(q.joined_at, coalesce((select joined_at from public.match_queue where user_id = p_user), now()))))
      and (select count(*) from public.match_players m1 join public.match_players m2 on m1.match_id = m2.match_id
           join public.matches m on m.id = m1.match_id and m.kind = 'duel'
           where m1.user_id = p_user and m2.user_id = q.user_id and m.created_at > now() - interval '7 days') < p_cap
    order by abs(q.tcr - p_tcr), q.joined_at limit 1;
  if v_opp is not null then
    delete from public.match_queue where user_id in (v_opp, p_user);
    return v_opp;
  end if;
  insert into public.match_queue (user_id, tcr, only_with) values (p_user, p_tcr, p_only)
    on conflict (user_id) do update set tcr = excluded.tcr, only_with = excluded.only_with, seen_at = now();
  return null;
end $$;
create function public.queue_leave(p_user uuid) returns void language sql security definer set search_path = public as $$
  delete from public.match_queue where user_id = p_user $$;

create function public.create_match(p_kind text, p_users uuid[], p_seq jsonb, p_start timestamptz, p_join_until timestamptz, p_deadline timestamptz,
  p_title text, p_max integer, p_rematch uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; u uuid;
begin
  insert into public.matches (kind, seq, start_at, join_until, deadline, title, max_players, rematch_of)
    values (p_kind, p_seq, p_start, p_join_until, p_deadline, p_title, p_max, p_rematch) returning id into v_id;
  foreach u in array coalesce(p_users, '{}') loop insert into public.match_players (match_id, user_id) values (v_id, u); end loop;
  return v_id;
end $$;

-- join a match (a duel the player was paired into, or a tournament before join_until): creates the player's attempt
create function public.join_match(p_user uuid, p_match uuid, p_stale_s integer, p_versions jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare m public.matches; v_att uuid; v_n integer;
begin
  perform public.require_verified(p_user);
  select * into m from public.matches where id = p_match for update;
  if not found or m.state <> 'scheduled' then raise exception 'no_match' using errcode = 'P0001'; end if;
  select attempt_id into v_att from public.match_players where match_id = p_match and user_id = p_user;
  if v_att is not null then return v_att; end if;
  if not exists (select 1 from public.match_players where match_id = p_match and user_id = p_user) then
    if m.kind <> 'tournament' or now() > m.join_until then raise exception 'no_match' using errcode = 'P0001'; end if;
    select count(*) into v_n from public.match_players where match_id = p_match;
    if v_n >= m.max_players then raise exception 'match_full' using errcode = 'P0001'; end if;
    insert into public.match_players (match_id, user_id) values (p_match, p_user);
  end if;
  v_att := public.start_attempt2(p_user, 'match', m.seq, null, p_stale_s, p_versions, p_match);
  update public.match_players set attempt_id = v_att where match_id = p_match and user_id = p_user;
  return v_att;
end $$;

-- live state of a match: players' progress (from their attempts), never the sequence
create function public.match_view(p_user uuid, p_match uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'kind', m.kind, 'state', m.state, 'title', m.title, 'start_at', m.start_at, 'join_until', m.join_until,
    'deadline', m.deadline, 'n', jsonb_array_length(m.seq), 'now', now(), 'max', m.max_players, 'rematch_of', m.rematch_of,
    'me', exists (select 1 from public.match_players x where x.match_id = m.id and x.user_id = p_user),
    'players', (select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'me', mp.user_id = p_user, 'k', a.k, 'miss', a.miss,
        'solved', (select count(*) from jsonb_array_elements(a.obs) o where o ->> 'kind' = 'solved'), 'state', a.state, 'place', mp.place,
        'rematch', mp.rematch, 'tcr', (select round(r.tcr) from public.ratings3 r where r.user_id = mp.user_id and r.status <> 'unrated'))
        order by mp.place nulls last, mp.joined_at), '[]')
      from public.match_players mp left join public.profiles p on p.id = mp.user_id left join public.rated_attempts a on a.id = mp.attempt_id
      where mp.match_id = m.id))
  from public.matches m where m.id = p_match
$$;

create function public.my_matches(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x ->> 'start_at') desc), '[]') from (
    select jsonb_build_object('id', m.id, 'kind', m.kind, 'state', m.state, 'start_at', m.start_at, 'deadline', m.deadline, 'title', m.title,
      'attempt', mp.attempt_id, 'place', mp.place, 'players', (select count(*) from public.match_players z where z.match_id = m.id)) x
    from public.match_players mp join public.matches m on m.id = mp.match_id
    where mp.user_id = p_user and (m.state = 'scheduled' or m.created_at > now() - interval '30 days') order by m.start_at desc limit 30) t
$$;

-- unfinished attempts of a match whose deadline passed (the Edge Function ends and rates them as abandoned)
create function public.match_overdue(p_match uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('user', a.user_id, 'attempt', a.id)), '[]') from public.matches m
    join public.match_players mp on mp.match_id = m.id join public.rated_attempts a on a.id = mp.attempt_id
  where m.id = p_match and m.deadline < now() and a.state in ('committed', 'active')
$$;

-- close a match when every attempt has ended (or the deadline passed): places by solved count, then total time
create function public.finish_match(p_match uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if not found then raise exception 'no_match' using errcode = 'P0001'; end if;
  if m.state <> 'scheduled' then return jsonb_build_object('state', m.state); end if;
  if now() < m.deadline and exists (select 1 from public.match_players mp left join public.rated_attempts a on a.id = mp.attempt_id
      where mp.match_id = m.id and (a.id is null and now() <= m.join_until or a.state in ('committed', 'active'))) then
    return jsonb_build_object('state', 'scheduled');
  end if;
  if exists (select 1 from public.match_players mp join public.rated_attempts a on a.id = mp.attempt_id where mp.match_id = m.id and a.state in ('committed', 'active')) then
    return jsonb_build_object('state', 'scheduled', 'overdue', true);
  end if;
  with s as (select mp.user_id, (select count(*) from jsonb_array_elements(a.obs) o where o ->> 'kind' = 'solved') solved,
      (select coalesce(sum((o ->> 'ms')::integer), 0) from jsonb_array_elements(a.obs) o) + (jsonb_array_length(m.seq) - a.k) * 600000 total
    from public.match_players mp join public.rated_attempts a on a.id = mp.attempt_id where mp.match_id = m.id),
  r as (select user_id, solved, total, rank() over (order by solved desc, total asc) pl from s)
  update public.match_players mp set place = r.pl, solved = r.solved, total_ms = least(r.total, 2000000000) from r where mp.match_id = m.id and mp.user_id = r.user_id;
  update public.matches set state = case when exists (select 1 from public.match_players where match_id = m.id and attempt_id is not null) then 'done' else 'void' end where id = m.id;
  return jsonb_build_object('state', 'done');
end $$;

create function public.request_rematch(p_user uuid, p_match uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_all boolean;
begin
  update public.match_players set rematch = true where match_id = p_match and user_id = p_user;
  if not found then raise exception 'no_match' using errcode = 'P0001'; end if;
  select bool_and(rematch) into v_all from public.match_players where match_id = p_match;
  if v_all and not exists (select 1 from public.matches where rematch_of = p_match) then
    return jsonb_build_object('ready', true, 'users', (select jsonb_agg(user_id) from public.match_players where match_id = p_match));
  end if;
  return jsonb_build_object('ready', false, 'next', (select id from public.matches where rematch_of = p_match));
end $$;

create function public.tournaments_upcoming(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'start_at', m.start_at, 'join_until', m.join_until, 'deadline', m.deadline,
    'n', jsonb_array_length(m.seq), 'players', (select count(*) from public.match_players z where z.match_id = m.id),
    'joined', exists (select 1 from public.match_players z where z.match_id = m.id and z.user_id = p_user), 'state', m.state) order by m.start_at), '[]')
  from public.matches m where m.kind = 'tournament' and (m.state = 'scheduled' or m.deadline > now() - interval '7 days')
$$;

-- profile: country (self-declared), privacy switches
create function public.set_profile(p_user uuid, p_country text, p_show_country boolean, p_show_aff boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_country is not null and p_country <> '' and p_country !~ '^[A-Z]{2}$' then raise exception 'bad_country' using errcode = 'P0001'; end if;
  if p_country is not null then update public.profiles set country = nullif(p_country, '') where id = p_user; end if;   -- null = unchanged, '' = remove
  insert into public.account_settings (user_id) values (p_user) on conflict do nothing;
  update public.account_settings set show_country = coalesce(p_show_country, show_country), show_affiliation = coalesce(p_show_aff, show_affiliation), updated_at = now()
    where user_id = p_user;
end $$;

-- affiliation verified by the domain of the account's own (verified) email address; the address itself is not stored here
create function public.verify_affiliation(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare v_email text; v_dom text; v_name text;
begin
  select email into v_email from auth.users where id = p_user and email_confirmed_at is not null;
  if v_email is null then raise exception 'not_verified' using errcode = 'P0001'; end if;
  v_dom := lower(split_part(v_email, '@', 2));
  select d.name into v_name from public.university_domains d
    where v_dom = d.domain or v_dom like '%.' || d.domain order by length(d.domain) desc limit 1;
  if v_name is null then return jsonb_build_object('verified', false); end if;
  update public.profiles set affiliation = v_name, affiliation_verified = true where id = p_user;
  return jsonb_build_object('verified', true, 'affiliation', v_name);
end $$;
create function public.clear_affiliation(p_user uuid) returns void language sql security definer set search_path = public as $$
  update public.profiles set affiliation = null, affiliation_verified = false where id = p_user $$;

create function public.friend_request(p_user uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.profiles where lower(username) = lower(p_name);
  if v_id is null or v_id = p_user then raise exception 'no_user' using errcode = 'P0001'; end if;
  if exists (select 1 from public.friends where a = v_id and b = p_user) then
    update public.friends set state = 'accepted' where a = v_id and b = p_user;
    return jsonb_build_object('state', 'accepted');
  end if;
  insert into public.friends (a, b) values (p_user, v_id) on conflict do nothing;
  return jsonb_build_object('state', (select state from public.friends where a = p_user and b = v_id));
end $$;
create function public.friend_remove(p_user uuid, p_name text) returns void
language sql security definer set search_path = public as $$
  delete from public.friends where (a = p_user and b = (select id from public.profiles where lower(username) = lower(p_name)))
    or (b = p_user and a = (select id from public.profiles where lower(username) = lower(p_name))) $$;
create function public.friend_list(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'state', f.state, 'incoming', f.b = p_user,
    'tcr', (select round(r.tcr) from public.ratings3 r where r.user_id = p.id and r.status <> 'unrated')) order by p.username), '[]')
  from public.friends f join public.profiles p on p.id = case when f.a = p_user then f.b else f.a end
  where f.a = p_user or f.b = p_user
$$;

-- leaderboards. Established ratings only (provisional players are counted, not listed), public profiles only,
-- inactive players (no rated play in 60 days) left out of the lists but never re-rated. 'nearby' includes provisional.
create function public.leaderboard(p_user uuid, p_scope text, p_value text, p_limit integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tcr numeric; v_country text; v_aff text; out jsonb;
begin
  select r.tcr into v_tcr from public.ratings3 r where r.user_id = p_user;
  select p.country, case when p.affiliation_verified then p.affiliation end into v_country, v_aff from public.profiles p where p.id = p_user;
  with base as (
    select r.user_id, pp.username, round(r.tcr) tcr, round(r.rd) rd, r.status, r.rank, r.n, r.last_at, pp.country, pp.affiliation,
      r.last_at < now() - interval '60 days' inactive
    from public.ratings3 r join public.public_profiles pp on pp.id = r.user_id
    where r.status <> 'unrated'),
  scoped as (
    select * from base where
      case p_scope
        when 'global' then status = 'established' and not inactive
        when 'country' then status = 'established' and not inactive and country = coalesce(nullif(p_value, ''), v_country)
        when 'university' then status = 'established' and not inactive and affiliation = coalesce(nullif(p_value, ''), v_aff)
        when 'friends' then user_id = p_user or user_id in (select case when f.a = p_user then f.b else f.a end from public.friends f where (f.a = p_user or f.b = p_user) and f.state = 'accepted')
        when 'nearby' then not inactive and v_tcr is not null and abs(tcr - v_tcr) <= 150
        else false end),
  ranked as (select *, rank() over (order by tcr desc) pos from scoped)
  select jsonb_build_object('scope', p_scope, 'value', coalesce(nullif(p_value, ''), case p_scope when 'country' then v_country when 'university' then v_aff end),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('pos', pos, 'username', username, 'tcr', tcr, 'rd', rd, 'status', status, 'rank', rank, 'n', n,
        'country', country, 'affiliation', affiliation, 'me', user_id = p_user) order by pos) from (select * from ranked order by pos limit p_limit) t), '[]'),
    'me', (select jsonb_build_object('pos', pos) from ranked where user_id = p_user),
    'total', (select count(*) from scoped), 'provisional', (select count(*) from base where status = 'provisional'))
  into out;
  return out;
end $$;

create function public.integrity_get() returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}') from public.integrity_params $$;
create function public.flag(p_user uuid, p_attempt uuid, p_k integer, p_kind text, p_detail jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.integrity_flags (user_id, attempt_id, k, kind, detail) values (p_user, p_attempt, p_k, p_kind, p_detail) $$;

-- personal records for the profile
create function public.my_records(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'best_surv', (select max(a.k - a.miss) from public.rated_attempts a where a.user_id = p_user and a.mode = 'surv' and a.state in ('completed', 'abandoned')),
    'best_timed', (select max((select count(*) from jsonb_array_elements(a.obs) o where o ->> 'kind' = 'solved')) from public.rated_attempts a
                   where a.user_id = p_user and a.mode = 'timed' and a.state in ('completed', 'abandoned')),
    'matches', (select count(*) from public.match_players mp join public.matches m on m.id = mp.match_id where mp.user_id = p_user and m.state = 'done' and m.kind = 'duel'),
    'wins', (select count(*) from public.match_players mp join public.matches m on m.id = mp.match_id
             where mp.user_id = p_user and m.state = 'done' and m.kind = 'duel' and mp.place = 1
               and (select count(*) from public.match_players z where z.match_id = m.id and z.place = 1) = 1),
    'tournaments', (select count(*) from public.match_players mp join public.matches m on m.id = mp.match_id where mp.user_id = p_user and m.state = 'done' and m.kind = 'tournament'),
    'podiums', (select count(*) from public.match_players mp join public.matches m on m.id = mp.match_id where mp.user_id = p_user and m.state = 'done' and m.kind = 'tournament' and mp.place <= 3),
    'by_mode', (select coalesce(jsonb_object_agg(mode, c), '{}') from (select mode, count(*) c from public.rated_attempts where user_id = p_user and state in ('completed', 'abandoned') group by mode) t),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', e.created_at, 'kind', e.kind, 'after', e.after, 'detail', e.detail) order by e.id), '[]')
                from (select * from public.rating_events where user_id = p_user and kind in ('surv', 'timed', 'match', 'recompute', 'void') order by id desc limit 300) e))
$$;

create function public.attempts_count(p_user uuid) returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(mode, c), '{}') from (select mode, count(*) c from public.rated_attempts a where a.user_id = p_user and a.state <> 'invalidated'
    and (a.created_at at time zone 'utc')::date = (now() at time zone 'utc')::date group by mode) t $$;

do $$ declare f text; begin
  foreach f in array array['start_attempt2(uuid,text,jsonb,integer,integer,jsonb,uuid)', 'apply_rating3(uuid,text,text,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,uuid)',
    'attempt_obs(uuid,uuid)', 'end_attempt2(uuid,uuid,text,text)', 'rating3_get(uuid)', 'set_rating3(uuid,jsonb,jsonb,jsonb,jsonb)',
    'pair_or_enqueue(uuid,numeric,numeric,numeric,integer,uuid,integer)', 'queue_leave(uuid)',
    'create_match(text,uuid[],jsonb,timestamptz,timestamptz,timestamptz,text,integer,uuid)', 'join_match(uuid,uuid,integer,jsonb)', 'match_view(uuid,uuid)',
    'my_matches(uuid)', 'match_overdue(uuid)', 'finish_match(uuid)', 'request_rematch(uuid,uuid)', 'tournaments_upcoming(uuid)',
    'set_profile(uuid,text,boolean,boolean)', 'verify_affiliation(uuid)', 'clear_affiliation(uuid)', 'friend_request(uuid,text)', 'friend_remove(uuid,text)',
    'friend_list(uuid)', 'leaderboard(uuid,text,text,integer)', 'integrity_get()', 'flag(uuid,uuid,integer,text,jsonb)', 'my_records(uuid)',
    'attempts_count(uuid)', 'reveal(uuid,uuid)', 'settle(uuid,uuid,integer,text,boolean,integer,integer)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- citation of an expression (shown once it has been settled)
create function public.item_cite(p_sid text) returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('sid', r.sid, 'src', r.src, 'aid', r.aid, 'field', r.field, 'kind', r.kind, 'title', r.title, 'au', r.au, 'lic', r.lic)
  from public.rated_items r where r.sid = p_sid $$;
revoke all on function public.item_cite(text) from public, anon, authenticated;
grant execute on function public.item_cite(text) to service_role;

create function public.my_profile(p_user uuid) returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('country', p.country, 'affiliation', p.affiliation, 'affiliation_verified', p.affiliation_verified,
    'show_country', coalesce(s.show_country, true), 'show_affiliation', coalesce(s.show_affiliation, true), 'public_profile', coalesce(s.public_profile, true))
  from public.profiles p left join public.account_settings s on s.user_id = p.id where p.id = p_user $$;
create function public.user_id_by_name(p_name text) returns uuid language sql security definer set search_path = public as $$
  select id from public.profiles where lower(username) = lower(p_name) $$;
revoke all on function public.my_profile(uuid), public.user_id_by_name(text) from public, anon, authenticated;
grant execute on function public.my_profile(uuid), public.user_id_by_name(text) to service_role;

-- personal data export, extended with everything tcr-3 stores about the user (no rated sequences: other players'
-- future problems; integrity flags as kind and date only)
create or replace function public.export_account(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = p_user),
    'settings', (select to_jsonb(s) from public.account_settings s where s.user_id = p_user),
    'rating', (select to_jsonb(r) from public.ratings r where r.user_id = p_user),
    'rating3', (select to_jsonb(r) from public.ratings3 r where r.user_id = p_user),
    'rating_events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]') from public.rating_events e where e.user_id = p_user),
    'rated_attempts', (select coalesce(jsonb_agg(to_jsonb(a) - 'seq' order by a.created_at), '[]') from public.rated_attempts a where a.user_id = p_user),
    'matches', (select coalesce(jsonb_agg(jsonb_build_object('match', mp.match_id, 'kind', m.kind, 'start_at', m.start_at, 'place', mp.place) order by m.start_at), '[]')
                from public.match_players mp join public.matches m on m.id = mp.match_id where mp.user_id = p_user),
    'friends', (select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'state', f.state, 'since', f.created_at)), '[]')
                from public.friends f join public.profiles p on p.id = case when f.a = p_user then f.b else f.a end where f.a = p_user or f.b = p_user),
    'integrity_flags', (select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'at', x.created_at) order by x.created_at), '[]') from public.integrity_flags x where x.user_id = p_user),
    'learning', (select l.doc from public.learn_progress l where l.user_id = p_user))
$$;
revoke all on function public.export_account(uuid) from public, anon, authenticated;
grant execute on function public.export_account(uuid) to service_role;
