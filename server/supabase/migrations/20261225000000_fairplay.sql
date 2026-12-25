-- fair play (fair-1): typing records of rated answers, runs held for review, decisions, appeals, one rated account per
-- mailbox. Nothing here is readable by clients: every access goes through the game function.
create table public.key_tapes (
  user_id uuid not null references auth.users (id) on delete cascade, ref uuid not null, k integer not null,
  sig text[] not null default '{}', feat jsonb not null default '{}', tape jsonb, created_at timestamptz not null default now(),
  primary key (user_id, ref, k));
create index key_tapes_age on public.key_tapes (created_at);
create table public.fair_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade, ref uuid not null, mode text not null,
  level text not null check (level in ('watch', 'hold')), why text[] not null default '{}', sum jsonb,
  held jsonb,                                       -- what was withheld: {obs, mode, detail, disc, dmu, expected}
  state text not null default 'open' check (state in ('open', 'cleared', 'confirmed')),
  appeal text, appeal_at timestamptz, note text, decided_by uuid, decided_at timestamptz, created_at timestamptz not null default now(),
  unique (user_id, ref));
create index fair_cases_open on public.fair_cases (state, created_at desc);
create table public.fair_status (
  user_id uuid primary key references auth.users (id) on delete cascade, state text not null default 'ok' check (state in ('ok', 'restricted')),
  appeal text, appeal_at timestamptz, updated_at timestamptz not null default now());
create table public.fair_refunds (
  match uuid not null, user_id uuid not null references auth.users (id) on delete cascade, disc text not null, dmu numeric not null,
  created_at timestamptz not null default now(), primary key (match, user_id));
create table public.staff (user_id uuid primary key references auth.users (id) on delete cascade);
create table public.rated_identity (mail_key text primary key, user_id uuid not null unique references auth.users (id) on delete cascade);
create table public.disposable_domains (domain text primary key);
-- mail_key is a hash of the normalised address; the hash of a closed account stays, so deleting it does not reopen rated play
create table public.closed_mailboxes (mail_key text primary key, created_at timestamptz not null default now());
do $$ declare t text; begin
  foreach t in array array['key_tapes', 'fair_cases', 'fair_status', 'fair_refunds', 'staff', 'rated_identity', 'disposable_domains', 'closed_mailboxes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- may this account start a rated run? (restricted or paused accounts, throwaway addresses, a second account for one mailbox)
create function public.fp_gate(p_user uuid, p_key text, p_domain text, p_pause_runs integer, p_pause_days integer) returns text
language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  if exists (select 1 from public.fair_status s where s.user_id = p_user and s.state = 'restricted')
    or exists (select 1 from public.closed_mailboxes m where m.mail_key = p_key) then return 'restricted'; end if;
  if p_pause_runs is not null and (select count(*) from public.fair_cases c where c.user_id = p_user and c.level = 'hold' and c.state = 'open'
      and c.created_at > now() - make_interval(days => coalesce(p_pause_days, 7))) >= p_pause_runs then return 'under_review'; end if;
  select user_id into v_owner from public.rated_identity where mail_key = p_key;
  if v_owner = p_user then return 'ok'; end if;
  if v_owner is not null then return 'second_account'; end if;
  if exists (select 1 from public.disposable_domains d where d.domain = p_domain or p_domain like '%.' || d.domain) then return 'throwaway_email'; end if;
  if p_key is not null then
    insert into public.rated_identity (mail_key, user_id) values (p_key, p_user)
      on conflict (user_id) do update set mail_key = excluded.mail_key;                        -- the account changed its address
  end if;
  return 'ok';
exception when unique_violation then return 'second_account';
end $$;

create function public.fp_tape_put(p_user uuid, p_ref uuid, p_k integer, p_sig text[], p_feat jsonb, p_tape jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.key_tapes (user_id, ref, k, sig, feat, tape) values (p_user, p_ref, p_k, p_sig, p_feat, p_tape) on conflict do nothing $$;
create function public.fp_tapes(p_user uuid, p_ref uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('k', k, 'sig', sig, 'feat', feat, 'tape', tape) order by k), '[]') from public.key_tapes where user_id = p_user and ref = p_ref $$;
create function public.fp_past(p_user uuid, p_ref uuid, p_runs integer) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(tape), '[]') from public.key_tapes where user_id = p_user and tape is not null and ref in
    (select ref from public.key_tapes where user_id = p_user and ref <> p_ref group by ref order by max(created_at) desc limit p_runs) $$;
-- typing records are kept 14 days, and only for the last few runs; those of an open case stay until it is decided
create function public.fp_purge(p_user uuid, p_keep integer) returns void language sql security definer set search_path = public as $$
  delete from public.key_tapes t where (t.user_id = p_user or t.created_at < now() - interval '14 days')
    and not exists (select 1 from public.fair_cases c where c.user_id = t.user_id and c.ref = t.ref and c.state = 'open')
    and (t.created_at < now() - interval '14 days'
      or t.ref not in (select ref from public.key_tapes where user_id = p_user group by ref order by max(created_at) desc limit p_keep)) $$;

create function public.fp_open(p_user uuid, p_ref uuid, p_mode text, p_level text, p_why text[], p_sum jsonb, p_held jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  insert into public.fair_cases (user_id, ref, mode, level, why, sum, held) values (p_user, p_ref, p_mode, p_level, p_why, p_sum, p_held)
    on conflict (user_id, ref) do nothing returning id into v;
  return v;
end $$;
create function public.fp_ref(p_user uuid, p_ref uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'level', level, 'state', state, 'held', held is not null) from public.fair_cases where user_id = p_user and ref = p_ref $$;
-- runs whose result does not count: held and not (yet) cleared
create function public.fp_out(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(ref), '[]') from public.fair_cases where user_id = p_user and held is not null and state <> 'cleared' $$;

-- what the player sees: that a run is held and what was decided, never how it was found
create function public.fp_mine(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('state', coalesce((select state from public.fair_status where user_id = p_user), 'ok'),
    'appealed', exists (select 1 from public.fair_status where user_id = p_user and appeal is not null),
    'staff', exists (select 1 from public.staff where user_id = p_user),
    'waiting', case when exists (select 1 from public.staff where user_id = p_user) then (select count(*) from public.fair_cases where state = 'open' and level = 'hold') end,
    'runs', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'mode', mode, 'at', created_at, 'state', state, 'appealed', appeal is not null) order by created_at desc), '[]')
      from (select * from public.fair_cases where user_id = p_user and level = 'hold' order by created_at desc limit 10) c)) $$;
create function public.fp_appeal(p_user uuid, p_case uuid, p_text text) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_case is null then
    update public.fair_status set appeal = left(p_text, 1000), appeal_at = now() where user_id = p_user and state = 'restricted' and appeal is null;
  else
    update public.fair_cases set appeal = left(p_text, 1000), appeal_at = now(), state = 'open' where id = p_case and user_id = p_user and level = 'hold' and state <> 'cleared' and appeal is null;
  end if;
  if not found then raise exception 'no_case' using errcode = 'P0001'; end if;
end $$;

-- review (staff only)
create function public.fp_staff(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = p_user) $$;
create function public.fp_queue(p_level text, p_state text) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'username', p.username, 'mode', c.mode, 'level', c.level, 'why', c.why, 'state', c.state, 'at', c.created_at, 'appeal', c.appeal,
      'account', coalesce(s.state, 'ok'), 'account_appeal', s.appeal) order by c.appeal is null, c.created_at desc), '[]')
  from (select * from public.fair_cases where (p_level is null or level = p_level) and state = p_state order by appeal is null, created_at desc limit 100) c
  left join public.profiles p on p.id = c.user_id left join public.fair_status s on s.user_id = c.user_id $$;
create function public.fp_case(p_case uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'user', c.user_id, 'username', p.username, 'ref', c.ref, 'mode', c.mode, 'level', c.level, 'why', c.why, 'sum', c.sum, 'held', c.held, 'state', c.state,
      'at', c.created_at, 'appeal', c.appeal, 'note', c.note, 'account', coalesce(s.state, 'ok'), 'account_appeal', s.appeal, 'tcr', round(r.tcr), 'tapes', public.fp_tapes(c.user_id, c.ref),
      'others', (select jsonb_object_agg(k, n) from (select level || ' ' || state k, count(*) n from public.fair_cases x where x.user_id = c.user_id group by 1) t))
  from public.fair_cases c left join public.profiles p on p.id = c.user_id left join public.fair_status s on s.user_id = c.user_id left join public.ratings3 r on r.user_id = c.user_id
  where c.id = p_case $$;
-- close a case once; returns what was held (to be applied when cleared), or null when it was already decided
create function public.fp_decide(p_case uuid, p_by uuid, p_state text, p_note text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.fair_cases;
begin
  if p_state not in ('cleared', 'confirmed') then raise exception 'bad_claim' using errcode = 'P0001'; end if;
  update public.fair_cases set state = p_state, decided_by = p_by, decided_at = now(), note = left(p_note, 1000) where id = p_case and state = 'open' returning * into c;
  if not found then return null; end if;
  if p_state = 'cleared' and c.held ->> 'disc' is not null and (c.held ->> 'dmu')::numeric > 0 then
    update public.mp_ratings set mu = mu + (c.held ->> 'dmu')::numeric, peak = greatest(coalesce(peak, 0), mu + (c.held ->> 'dmu')::numeric), version = version + 1
      where user_id = c.user_id and disc = c.held ->> 'disc';
  end if;
  return jsonb_build_object('user', c.user_id, 'ref', c.ref, 'mode', c.mode, 'held', c.held);
end $$;
-- close or reopen an account for rated play. Closing gives back the points opponents lost to it in the last 30 days.
create function public.fp_account(p_user uuid, p_state text) returns integer language plpgsql security definer set search_path = public as $$
declare x record; n integer := 0;
begin
  insert into public.fair_status (user_id, state) values (p_user, p_state) on conflict (user_id) do update set state = p_state, updated_at = now(),
    appeal = case when p_state = 'ok' then null else fair_status.appeal end;
  if p_state <> 'restricted' then
    delete from public.closed_mailboxes where mail_key = (select mail_key from public.rated_identity where user_id = p_user); return 0;
  end if;
  insert into public.closed_mailboxes (mail_key) select mail_key from public.rated_identity where user_id = p_user on conflict do nothing;
  delete from public.match_queue where user_id = p_user; delete from public.mp_queue where user_id = p_user;
  for x in select e.match, e.user_id, e.disc, (e.before ->> 'mu')::numeric - (e.after ->> 'mu')::numeric lost
      from public.mp_rating_events e where e.user_id <> p_user and e.created_at > now() - interval '30 days' and (e.before ->> 'mu')::numeric > (e.after ->> 'mu')::numeric
        and exists (select 1 from public.mp_rating_events c where c.match = e.match and c.user_id = p_user and c.place < e.place) loop
    insert into public.fair_refunds (match, user_id, disc, dmu) values (x.match, x.user_id, x.disc, x.lost) on conflict do nothing;
    if found then update public.mp_ratings set mu = mu + x.lost, version = version + 1 where user_id = x.user_id and disc = x.disc; n := n + 1; end if;
  end loop;
  return n;
end $$;
create function public.fp_export(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('fair_play', public.fp_mine(p_user) - 'staff' - 'waiting', 'typing_records', (select coalesce(jsonb_agg(jsonb_build_object('run', ref, 'k', k, 'at', created_at, 'record', tape) order by created_at), '[]')
    from public.key_tapes where user_id = p_user)) $$;

-- personal bests leave out runs that do not count (otherwise unchanged)
create or replace function public.my_records(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object(
    -- rated survival records are kept per timing rules: surv-2 runs are never compared with runs under older rules
    'best_surv', (select max(a.k - a.miss) from public.rated_attempts a where a.user_id = p_user and a.mode = 'surv' and a.state in ('completed', 'abandoned') and not (public.fp_out(p_user) ? a.id::text)
                  and a.versions ->> 'limits' = 'surv-2'),
    'best_surv_v1', (select max(a.k - a.miss) from public.rated_attempts a where a.user_id = p_user and a.mode = 'surv' and a.state in ('completed', 'abandoned') and not (public.fp_out(p_user) ? a.id::text)
                  and coalesce(a.versions ->> 'limits', '') <> 'surv-2'),
    'surv_rules', 'surv-2',
    'best_timed', (select max((select count(*) from jsonb_array_elements(a.obs) o where o ->> 'kind' = 'solved')) from public.rated_attempts a
                   where a.user_id = p_user and a.mode = 'timed' and a.state in ('completed', 'abandoned') and not (public.fp_out(p_user) ? a.id::text)),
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

-- leaderboards leave out accounts closed for rated play (otherwise unchanged)
create or replace function public.leaderboard(p_user uuid, p_scope text, p_value text, p_limit integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tcr numeric; v_country text; v_aff text; out jsonb;
begin
  select r.tcr into v_tcr from public.ratings3 r where r.user_id = p_user;
  select p.country, case when p.affiliation_verified then p.affiliation end into v_country, v_aff from public.profiles p where p.id = p_user;
  with base as (
    select r.user_id, pp.username, round(r.tcr) tcr, round(r.rd) rd, r.status, r.rank, r.n, r.last_at, pp.country, pp.affiliation,
      r.last_at < now() - interval '60 days' inactive
    from public.ratings3 r join public.public_profiles pp on pp.id = r.user_id
    where r.status <> 'unrated' and not exists (select 1 from public.fair_status f where f.user_id = r.user_id and f.state = 'restricted')),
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

create or replace function public.mp_leaderboard(p_user uuid, p_disc text, p_scope text, p_value text, p_limit integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mu numeric; v_country text; v_aff text; out jsonb;
begin
  select mu into v_mu from public.mp_ratings where user_id = p_user and disc = p_disc;
  select p.country, case when p.affiliation_verified then p.affiliation end into v_country, v_aff from public.profiles p where p.id = p_user;
  with base as (
    select r.user_id, pp.username, round(r.mu) mu, round(r.sigma) sigma, round(r.mu - 2 * r.sigma) cons, r.n, pp.country, pp.affiliation,
      r.sigma <= 110 and r.n >= 5 established, r.last_at < now() - interval '60 days' inactive
    from public.mp_ratings r join public.public_profiles pp on pp.id = r.user_id where r.disc = p_disc and not exists (select 1 from public.fair_status f where f.user_id = r.user_id and f.state = 'restricted')),
  scoped as (select * from base where case p_scope
      when 'global' then established and not inactive
      when 'country' then established and not inactive and country = coalesce(nullif(p_value, ''), v_country)
      when 'university' then established and not inactive and affiliation = coalesce(nullif(p_value, ''), v_aff)
      when 'friends' then user_id = p_user or user_id in (select case when f.a = p_user then f.b else f.a end from public.friends f where (f.a = p_user or f.b = p_user) and f.state = 'accepted')
      when 'nearby' then not inactive and v_mu is not null and abs(mu - v_mu) <= 150
      else false end),
  ranked as (select *, rank() over (order by cons desc) pos from scoped)
  select jsonb_build_object('disc', p_disc, 'scope', p_scope,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('pos', pos, 'username', username, 'rating', mu, 'rd', sigma, 'cons', cons, 'n', n, 'established', established,
       'country', country, 'affiliation', affiliation, 'me', user_id = p_user) order by pos) from (select * from ranked order by pos limit p_limit) t), '[]'),
    'me', (select jsonb_build_object('pos', pos) from ranked where user_id = p_user), 'total', (select count(*) from scoped)) into out;
  return out;
end $$;


do $$ declare f record; begin
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'fp\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
