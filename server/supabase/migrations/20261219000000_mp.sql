-- \LaTeX\text{type} backend, schema mp-1: server-authoritative multiplayer for the three disciplines Speed, Endurance
-- and Arena (rules in mp.js). Rooms, lobbies, ready checks, ranked matchmaking queues, matches, submissions with the
-- server's receipt time, Arena drafts, discipline ratings. Applies on top of 20261218100000_tcr3.sql.
--
-- Same principles as before: clients never write tables. Every change goes through the `game` Edge Function and the
-- SECURITY DEFINER functions below, executable by the service role only. One function is callable by signed-in users
-- directly through the database API: mp_view(room), the live state of a room the caller belongs to (or a public room
-- they watch). It checks membership itself, never returns an expression's source before the match is over, never
-- returns an expression to a spectator or an eliminated player of a ranked match while it runs, and advances
-- time-based states (countdown → active, Endurance rounds, end of time) so polling it is what keeps a room moving.

-- ---------------------------------------------------------------- tables
create table public.mp_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z2-9]{6,8}$'),
  name text not null check (length(name) between 1 and 40),
  disc text not null check (disc in ('speed', 'endurance', 'arena')),
  ranked boolean not null default false,
  vis text not null default 'public' check (vis in ('public', 'private')),
  cfg jsonb not null default '{}',
  host uuid references auth.users (id) on delete set null,      -- null for ranked rooms (run by the server)
  status text not null default 'lobby' check (status in ('lobby', 'ready', 'countdown', 'active', 'finalizing', 'results', 'cancelled', 'failed', 'closed')),
  ready_until timestamptz, note text,
  match_id uuid,
  ver bigint not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index mp_rooms_public on public.mp_rooms (status) where vis = 'public' and status <> 'closed';

create table public.mp_members (
  room uuid not null references public.mp_rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'player' check (role in ('player', 'spectator')),
  ready boolean not null default false,
  joined_at timestamptz not null default clock_timestamp(), seen_at timestamptz not null default now(), rtt integer,
  primary key (room, user_id));
create index mp_members_user on public.mp_members (user_id);

create table public.mp_matches (
  id uuid primary key default gen_random_uuid(),
  room uuid references public.mp_rooms (id) on delete set null,
  disc text not null, ranked boolean not null, cfg jsonb not null, rules text not null, versions jsonb not null default '{}',
  items jsonb not null,                 -- SECRET until revealed: [{sid, src, html, t, pts | credit, h}]
  salt text not null,                   -- for the answer pre-check hashes h (not a secret: the expression is on screen)
  status text not null default 'pending' check (status in ('pending', 'countdown', 'active', 'finalizing', 'results', 'cancelled', 'failed')),
  start_at timestamptz, end_at timestamptz,
  round integer not null default 0, round_item integer not null default -1, round_at timestamptz, round_deadline timestamptz,
  result jsonb, rated boolean not null default false, note text,
  created_at timestamptz not null default now(), finished_at timestamptz);
create index mp_matches_room on public.mp_matches (room, created_at desc);

create table public.mp_players (
  match uuid not null references public.mp_matches (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null, rank text, tcr integer, mu integer,
  k integer not null default 0, k_at timestamptz,                         -- Speed: expression on screen, shown at
  score integer not null default 0, solved integer not null default 0, reached_ms integer, voids integer not null default 0,
  alive boolean not null default true, out_round integer, cum_ms integer not null default 0, elim_reason text,
  obs jsonb not null default '[]',                                        -- per-expression record for the tcr-3 likelihood
  left_at timestamptz, place integer,
  primary key (match, user_id));
create index mp_players_user on public.mp_players (user_id);

-- every complete submission, stamped with the database clock when it ARRIVED (before it is judged)
create table public.mp_subs (
  id bigint generated always as identity primary key,
  match uuid not null references public.mp_matches (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  idx integer not null,
  recv timestamptz not null default clock_timestamp(),
  state text not null default 'pending' check (state in ('pending', 'accept', 'reject', 'ambiguous', 'void', 'late', 'stale')),
  ms integer, len integer, judged_at timestamptz);
create unique index mp_subs_one_solve on public.mp_subs (match, user_id, idx) where state = 'accept';
create index mp_subs_match on public.mp_subs (match, idx, recv);

create table public.mp_drafts (
  match uuid not null references public.mp_matches (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  idx integer not null, body text not null check (length(body) <= 2000), updated_at timestamptz not null default now(),
  primary key (match, user_id, idx));

create table public.mp_ratings (
  user_id uuid not null references auth.users (id) on delete cascade,
  disc text not null check (disc in ('speed', 'endurance', 'arena')),
  mu numeric not null, sigma numeric not null, n integer not null default 0, peak numeric, last_at timestamptz,
  version integer not null default 0,
  primary key (user_id, disc));
create table public.mp_rating_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  disc text not null, match uuid not null, place integer, n integer, before jsonb, after jsonb, rules text,
  created_at timestamptz not null default now(),
  unique (user_id, disc, match));

create table public.mp_queue (
  user_id uuid primary key references auth.users (id) on delete cascade,
  disc text not null check (disc in ('speed', 'endurance', 'arena')),
  rating numeric not null, joined_at timestamptz not null default now(), seen_at timestamptz not null default now(),
  room uuid);
create index mp_queue_disc on public.mp_queue (disc, joined_at);

alter table public.mp_rooms enable row level security;
alter table public.mp_members enable row level security;
alter table public.mp_matches enable row level security;
alter table public.mp_players enable row level security;
alter table public.mp_subs enable row level security;
alter table public.mp_drafts enable row level security;
alter table public.mp_ratings enable row level security;
alter table public.mp_rating_events enable row level security;
alter table public.mp_queue enable row level security;
revoke all on public.mp_rooms, public.mp_members, public.mp_matches, public.mp_players, public.mp_subs, public.mp_drafts,
  public.mp_ratings, public.mp_rating_events, public.mp_queue from anon, authenticated;

-- ---------------------------------------------------------------- helpers
create function public.mp_name(p_user uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select username from public.profiles where id = p_user), 'player') $$;
create function public.mp_us(t timestamptz) returns double precision language sql immutable as $$ select extract(epoch from t) * 1000000 $$;
-- Endurance deadline in milliseconds (same formula as mp.js enduranceDeadline; parity checked by server_unit)
create function public.mp_end_lim(p_t double precision, p_r integer, p_cfg jsonb) returns integer language sql immutable as $$
  select round(1000 * greatest((p_cfg ->> 'm')::double precision * (p_t + 1.5),
    (p_cfg ->> 'a')::double precision * (p_t + 1.5) * power((p_cfg ->> 'v')::double precision, p_r - 1)))::integer $$;
create function public.mp_bump(p_room uuid) returns void language sql security definer set search_path = public as $$
  update public.mp_rooms set ver = ver + 1, updated_at = now() where id = p_room $$;

-- ---------------------------------------------------------------- rooms
create function public.mp_room_create(p_user uuid, p_code text, p_name text, p_disc text, p_ranked boolean, p_vis text, p_cfg jsonb, p_users uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; u uuid;
begin
  perform public.require_verified(p_user);
  if not p_ranked then
    -- one casual room membership at a time keeps presence honest
    delete from public.mp_members m using public.mp_rooms r where m.room = r.id and m.user_id = p_user and r.status in ('lobby', 'results', 'cancelled', 'failed');
  end if;
  insert into public.mp_rooms (code, name, disc, ranked, vis, cfg, host, status, ready_until)
    values (p_code, p_name, p_disc, p_ranked, p_vis, p_cfg, case when p_ranked then null else p_user end,
            case when p_ranked then 'ready' else 'lobby' end, case when p_ranked then now() + interval '20 seconds' end)
    returning id into v_id;
  if p_ranked then foreach u in array p_users loop insert into public.mp_members (room, user_id) values (v_id, u); end loop;
  else insert into public.mp_members (room, user_id) values (v_id, p_user); end if;
  return v_id;
end $$;

create function public.mp_room_join(p_user uuid, p_code text, p_spectate boolean, p_cap integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.mp_rooms; v_n integer; v_role text := 'player';
begin
  perform public.require_verified(p_user);
  select * into r from public.mp_rooms where code = upper(p_code) and status <> 'closed' for update;
  if not found then raise exception 'no_room' using errcode = 'P0001'; end if;
  if exists (select 1 from public.mp_members where room = r.id and user_id = p_user) then
    update public.mp_members set seen_at = now() where room = r.id and user_id = p_user;
    return jsonb_build_object('room', r.id, 'rejoined', true);
  end if;
  if r.ranked then
    -- ranked rooms are formed by matchmaking: others may only watch, never play
    if not coalesce((r.cfg ->> 'spectators')::boolean, true) then raise exception 'room_closed' using errcode = 'P0001'; end if;
    v_role := 'spectator';
  elsif p_spectate or r.status not in ('lobby', 'results', 'cancelled', 'failed') then
    if not coalesce((r.cfg ->> 'spectators')::boolean, true) and not (r.status in ('lobby', 'results', 'cancelled', 'failed')) then raise exception 'room_busy' using errcode = 'P0001'; end if;
    v_role := 'spectator';
  else
    select count(*) into v_n from public.mp_members where room = r.id and role = 'player';
    if v_n >= least(p_cap, coalesce((r.cfg ->> 'cap')::integer, p_cap)) then
      if not coalesce((r.cfg ->> 'spectators')::boolean, true) then raise exception 'room_full' using errcode = 'P0001'; end if;
      v_role := 'spectator';
    end if;
  end if;
  if not r.ranked then
    delete from public.mp_members m using public.mp_rooms x where m.room = x.id and m.user_id = p_user and x.id <> r.id and x.status in ('lobby', 'results', 'cancelled', 'failed');
  end if;
  insert into public.mp_members (room, user_id, role) values (r.id, p_user, v_role);
  perform public.mp_bump(r.id);
  return jsonb_build_object('room', r.id, 'role', v_role);
end $$;

create function public.mp_room_leave(p_user uuid, p_room uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.mp_rooms; v_next uuid;
begin
  select * into r from public.mp_rooms where id = p_room for update;
  if not found then return jsonb_build_object('ok', true); end if;
  -- leaving during a match: the player stays in the standings with what they had (abandonment), never removed
  update public.mp_players set left_at = coalesce(left_at, now()) where match = r.match_id and user_id = p_user
    and exists (select 1 from public.mp_matches m where m.id = r.match_id and m.status in ('countdown', 'active'));
  delete from public.mp_members where room = p_room and user_id = p_user;
  delete from public.mp_queue where user_id = p_user and room = p_room;
  if r.host = p_user then
    select user_id into v_next from public.mp_members where room = p_room order by (seen_at > now() - interval '20 seconds') desc, joined_at limit 1;
    update public.mp_rooms set host = v_next where id = p_room;
  end if;
  if not exists (select 1 from public.mp_members where room = p_room) and r.status in ('lobby', 'ready', 'results', 'cancelled', 'failed') then
    update public.mp_rooms set status = 'closed' where id = p_room;
  end if;
  perform public.mp_bump(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- host-only changes, lobby only. Ranked rooms have no host and no settings to change.
create function public.mp_room_config(p_user uuid, p_room uuid, p_disc text, p_name text, p_vis text, p_cfg jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.mp_rooms;
begin
  select * into r from public.mp_rooms where id = p_room for update;
  if not found then raise exception 'no_room' using errcode = 'P0001'; end if;
  if r.ranked or r.host is distinct from p_user then raise exception 'not_host' using errcode = 'P0001'; end if;
  if r.status not in ('lobby', 'results', 'cancelled', 'failed') then raise exception 'room_busy' using errcode = 'P0001'; end if;
  update public.mp_rooms set disc = coalesce(p_disc, disc), name = coalesce(p_name, name), vis = coalesce(p_vis, vis), cfg = coalesce(p_cfg, cfg), status = 'lobby' where id = p_room;
  update public.mp_members set ready = false where room = p_room;
  perform public.mp_bump(p_room);
  return jsonb_build_object('ok', true);
end $$;

create function public.mp_member_set(p_user uuid, p_room uuid, p_target uuid, p_role text, p_kick boolean, p_host boolean, p_cap integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.mp_rooms; v_n integer;
begin
  select * into r from public.mp_rooms where id = p_room for update;
  if not found then raise exception 'no_room' using errcode = 'P0001'; end if;
  if r.ranked then raise exception 'not_host' using errcode = 'P0001'; end if;
  if p_target <> p_user and r.host is distinct from p_user then raise exception 'not_host' using errcode = 'P0001'; end if;
  if r.status not in ('lobby', 'results', 'cancelled', 'failed') then raise exception 'room_busy' using errcode = 'P0001'; end if;
  if p_kick then delete from public.mp_members where room = p_room and user_id = p_target and p_target <> p_user;
  elsif p_host then update public.mp_rooms set host = p_target where id = p_room and exists (select 1 from public.mp_members where room = p_room and user_id = p_target);
  elsif p_role is not null then
    if p_role = 'player' then
      select count(*) into v_n from public.mp_members where room = p_room and role = 'player' and user_id <> p_target;
      if v_n >= least(p_cap, coalesce((r.cfg ->> 'cap')::integer, p_cap)) then raise exception 'room_full' using errcode = 'P0001'; end if;
    end if;
    update public.mp_members set role = p_role, ready = false where room = p_room and user_id = p_target;
  end if;
  perform public.mp_bump(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- ready check and match creation
-- the host starts a ready check: the match (secret items) is prepared now; every player must confirm before ready_until
create function public.mp_ready_check(p_user uuid, p_room uuid, p_min integer, p_items jsonb, p_salt text, p_cfg jsonb, p_rules text, p_versions jsonb, p_secs integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.mp_rooms; v_n integer; v_id uuid;
begin
  select * into r from public.mp_rooms where id = p_room for update;
  if not found then raise exception 'no_room' using errcode = 'P0001'; end if;
  if not r.ranked and r.host is distinct from p_user then raise exception 'not_host' using errcode = 'P0001'; end if;
  if r.status not in ('lobby', 'results', 'cancelled', 'failed') and not (r.ranked and r.status = 'ready' and r.match_id is null) then raise exception 'room_busy' using errcode = 'P0001'; end if;
  select count(*) into v_n from public.mp_members where room = p_room and role = 'player' and seen_at > now() - interval '30 seconds';
  if v_n < p_min then raise exception 'not_enough_players' using errcode = 'P0001'; end if;
  insert into public.mp_matches (room, disc, ranked, cfg, rules, versions, items, salt) values (p_room, r.disc, r.ranked, p_cfg, p_rules, p_versions, p_items, p_salt) returning id into v_id;
  update public.mp_members set ready = (user_id = p_user and not r.ranked) where room = p_room;
  update public.mp_rooms set status = 'ready', match_id = v_id, ready_until = now() + make_interval(secs => p_secs), note = null where id = p_room;
  perform public.mp_bump(p_room);
  return v_id;
end $$;

create function public.mp_set_ready(p_user uuid, p_room uuid, p_ready boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update public.mp_members set ready = p_ready, seen_at = now() where room = p_room and user_id = p_user and role = 'player';
  if not found then raise exception 'not_member' using errcode = 'P0001'; end if;
  perform public.mp_bump(p_room);
  perform public.mp_tick(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- the clock: advances every time-based state
-- Called by mp_view (polling) and by every operation. Only one caller at a time advances a room (advisory lock);
-- the others just read. Endurance rounds may be resolved several at once if nobody polled for a while.
create function public.mp_tick(p_room uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.mp_rooms; m public.mp_matches; v_min integer; v_n integer; v_alive integer; v_ok integer; v_pend integer; v_lim integer;
  v_now timestamptz := now(); v_guard integer := 0; v_reprieve boolean; v_cap integer;
begin
  if not pg_try_advisory_xact_lock(hashtextextended(p_room::text, 11)) then return; end if;
  select * into r from public.mp_rooms where id = p_room for update;
  if not found or r.status = 'closed' then return; end if;
  -- host migration: a host silent for 20 s hands over to the longest-present active member
  if not r.ranked and r.host is not null and not exists (select 1 from public.mp_members where room = p_room and user_id = r.host and seen_at > v_now - interval '20 seconds') then
    update public.mp_rooms set host = coalesce((select user_id from public.mp_members where room = p_room and seen_at > v_now - interval '20 seconds' order by joined_at limit 1), host) where id = p_room;
  end if;
  -- lobby members silent for 90 s leave; an empty room closes
  if r.status in ('lobby', 'results', 'cancelled', 'failed') then
    delete from public.mp_members where room = p_room and seen_at < v_now - interval '90 seconds';
    if not exists (select 1 from public.mp_members where room = p_room) then update public.mp_rooms set status = 'closed' where id = p_room; return; end if;
  end if;
  if r.match_id is null then
    -- a ranked room whose match was never prepared (the server failed while forming it): close it, players re-queue
    if r.ranked and r.status = 'ready' and v_now >= r.ready_until then
      update public.mp_rooms set status = 'closed', note = 'match could not be prepared' where id = p_room;
      delete from public.mp_queue where room = p_room;
      perform public.mp_bump(p_room);
    end if;
    return;
  end if;
  select * into m from public.mp_matches where id = r.match_id for update;
  v_min := coalesce((m.cfg ->> 'min')::integer, 2);

  if r.status = 'ready' then
    select count(*) into v_n from public.mp_members where room = p_room and role = 'player' and ready;
    if v_n = (select count(*) from public.mp_members where room = p_room and role = 'player') and v_n >= v_min or (v_now >= r.ready_until and v_n >= v_min) then
      -- countdown: players who confirmed take part; the rest watch (casual) or leave the room (ranked)
      if r.ranked then delete from public.mp_members where room = p_room and role = 'player' and not ready;
      else update public.mp_members set role = 'spectator' where room = p_room and role = 'player' and not ready; end if;
      insert into public.mp_players (match, user_id, name, rank, tcr, mu)
        select m.id, mb.user_id, public.mp_name(mb.user_id), r3.rank, round(r3.tcr), (select round(mr.mu) from public.mp_ratings mr where mr.user_id = mb.user_id and mr.disc = m.disc)
        from public.mp_members mb left join public.ratings3 r3 on r3.user_id = mb.user_id where mb.room = p_room and mb.role = 'player';
      update public.mp_matches set status = 'countdown', start_at = v_now + make_interval(secs => coalesce((cfg ->> 'countdown')::integer, 5)) where id = m.id;
      update public.mp_rooms set status = 'countdown', note = null where id = p_room;
      perform public.mp_bump(p_room);
    elsif v_now >= r.ready_until then
      update public.mp_matches set status = 'cancelled', note = 'ready check failed', finished_at = v_now where id = m.id;
      update public.mp_rooms set status = case when r.ranked then 'closed' else 'lobby' end, note = 'not enough players confirmed in time' where id = p_room;
      update public.mp_members set ready = false where room = p_room;
      perform public.mp_bump(p_room);
    end if;
    return;
  end if;

  if r.status = 'countdown' and m.status = 'countdown' and v_now >= m.start_at then
    update public.mp_matches set status = 'active',
      end_at = case when disc in ('speed', 'arena') then start_at + make_interval(secs => (cfg ->> 'dur')::integer) end,
      round = case when disc = 'endurance' then 1 else 0 end, round_item = case when disc = 'endurance' then 0 else -1 end,
      round_at = case when disc = 'endurance' then start_at end,
      round_deadline = case when disc = 'endurance' then start_at + make_interval(secs => public.mp_end_lim((items -> 0 ->> 't')::double precision, 1, cfg -> 'sched') / 1000.0) end
      where id = m.id returning * into m;
    update public.mp_players set k_at = m.start_at where match = m.id;
    update public.mp_rooms set status = 'active' where id = p_room;
    perform public.mp_bump(p_room);
  end if;

  if m.status = 'active' then
    -- pending submissions older than 10 s were lost (the server failed between receiving and judging): they stop holding places
    update public.mp_subs set state = 'stale' where match = m.id and state = 'pending' and recv < v_now - interval '10 seconds';
    if m.disc in ('speed', 'arena') then
      if v_now >= m.end_at
         or (m.disc = 'arena' and (select count(*) from (select idx from public.mp_subs where match = m.id and state = 'accept' group by idx having count(*) >= 3) x) >= jsonb_array_length(m.items))
         or not exists (select 1 from public.mp_players where match = m.id and left_at is null) then
        if not exists (select 1 from public.mp_subs where match = m.id and state = 'pending') then
          update public.mp_matches set status = 'finalizing', end_at = least(end_at, v_now) where id = m.id;
          update public.mp_rooms set status = 'finalizing' where id = p_room;
          perform public.mp_bump(p_room);
        end if;
      end if;
    else
      v_cap := coalesce((m.cfg ->> 'maxRounds')::integer, 40);
      loop
        v_guard := v_guard + 1; exit when v_guard > 60;
        select count(*) into v_alive from public.mp_players where match = m.id and alive;
        select count(*) into v_ok from public.mp_players p where p.match = m.id and p.alive
          and exists (select 1 from public.mp_subs s where s.match = m.id and s.user_id = p.user_id and s.idx = m.round_item and s.state in ('accept', 'void'));
        select count(*) into v_pend from public.mp_subs where match = m.id and idx = m.round_item and state = 'pending';
        exit when v_pend > 0;                                     -- a submission received in time is still being judged
        exit when not (v_now >= m.round_deadline or (v_ok = v_alive and v_alive > 0));
        -- resolve the round: who solved before the deadline (receipt time, 250 ms network grace equal for everyone)
        v_lim := round(public.mp_us(m.round_deadline) / 1000 - public.mp_us(m.round_at) / 1000)::integer;
        v_reprieve := v_ok = 0 and v_alive > 1 and coalesce(m.cfg ->> 'rule', 'reprieve') = 'reprieve';
        update public.mp_players p set obs = p.obs || jsonb_build_array(jsonb_build_object('sid', m.items -> m.round_item ->> 'sid', 'T', (m.items -> m.round_item ->> 't')::real,
            'kind', coalesce((select case s.state when 'accept' then 'solved' else 'void' end from public.mp_subs s where s.match = m.id and s.user_id = p.user_id and s.idx = m.round_item and s.state in ('accept', 'void') limit 1), 'miss'),
            'ms', (select s.ms from public.mp_subs s where s.match = m.id and s.user_id = p.user_id and s.idx = m.round_item and s.state = 'accept' limit 1), 'lim', v_lim, 'r', m.round)),
          cum_ms = p.cum_ms + coalesce((select s.ms from public.mp_subs s where s.match = m.id and s.user_id = p.user_id and s.idx = m.round_item and s.state = 'accept' limit 1), 0),
          solved = p.solved + (select count(*) from public.mp_subs s where s.match = m.id and s.user_id = p.user_id and s.idx = m.round_item and s.state = 'accept')::integer
          where p.match = m.id and p.alive;
        if not v_reprieve then
          update public.mp_players p set alive = false, out_round = m.round, elim_reason = case when p.left_at is not null then 'left' else 'deadline' end
            where p.match = m.id and p.alive
              and not exists (select 1 from public.mp_subs s where s.match = m.id and s.user_id = p.user_id and s.idx = m.round_item and s.state in ('accept', 'void'));
        end if;
        select count(*) into v_alive from public.mp_players where match = m.id and alive;
        if v_alive <= 1 or m.round >= v_cap or m.round_item + 1 >= jsonb_array_length(m.items) then
          update public.mp_matches set status = 'finalizing', end_at = v_now, note = case when v_alive > 1 then 'round cap' end where id = m.id;
          update public.mp_rooms set status = 'finalizing' where id = p_room;
          perform public.mp_bump(p_room);
          exit;
        end if;
        update public.mp_matches set round = round + case when v_reprieve then 0 else 1 end, round_item = round_item + 1,
          round_at = least(round_deadline, v_now) + make_interval(secs => coalesce((cfg ->> 'gap')::integer, 3))
          where id = m.id returning * into m;
        update public.mp_matches set round_deadline = round_at + make_interval(secs => public.mp_end_lim((items -> round_item ->> 't')::double precision, round, cfg -> 'sched') / 1000.0)
          where id = m.id returning * into m;
        perform public.mp_bump(p_room);
      end loop;
    end if;
  end if;

  -- results stay up for 60 s, then a casual room goes back to its lobby (membership kept) and a ranked room closes
  if r.status = 'results' and r.updated_at < v_now - interval '60 seconds' then
    update public.mp_rooms set status = case when r.ranked then 'closed' else 'lobby' end where id = p_room;
    update public.mp_members set ready = false where room = p_room;
    perform public.mp_bump(p_room);
  end if;
end $$;

-- ---------------------------------------------------------------- submissions (called by the Edge Function)
-- step 1: stamp the receipt time and return what is needed to judge (the source never leaves the server)
create function public.mp_sub_begin(p_user uuid, p_match uuid, p_idx integer, p_len integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.mp_matches; p public.mp_players; v_id bigint; v_recv timestamptz := clock_timestamp();
begin
  perform public.mp_tick((select room from public.mp_matches where id = p_match));
  select * into m from public.mp_matches where id = p_match;
  if not found then raise exception 'no_match' using errcode = 'P0001'; end if;
  select * into p from public.mp_players where match = p_match and user_id = p_user;
  if not found then raise exception 'not_player' using errcode = 'P0001'; end if;
  if m.status <> 'active' or v_recv < m.start_at then raise exception 'not_active' using errcode = 'P0001'; end if;
  if m.end_at is not null and v_recv > m.end_at then raise exception 'time_up' using errcode = 'P0001'; end if;
  if p.left_at is not null then raise exception 'not_player' using errcode = 'P0001'; end if;
  if m.disc = 'speed' and p_idx <> p.k then raise exception 'not_pending' using errcode = 'P0001'; end if;
  if m.disc = 'endurance' and (not p.alive or p_idx <> m.round_item or v_recv < m.round_at) then raise exception 'not_pending' using errcode = 'P0001'; end if;
  if m.disc = 'endurance' and v_recv > m.round_deadline + interval '250 milliseconds' then raise exception 'time_up' using errcode = 'P0001'; end if;
  if p_idx < 0 or p_idx >= jsonb_array_length(m.items) then raise exception 'bad_claim' using errcode = 'P0001'; end if;
  if exists (select 1 from public.mp_subs where match = p_match and user_id = p_user and idx = p_idx and state in ('accept', 'void')) then raise exception 'already_solved' using errcode = 'P0001'; end if;
  insert into public.mp_subs (match, user_id, idx, recv, len) values (p_match, p_user, p_idx, v_recv, p_len) returning id into v_id;
  return jsonb_build_object('sub', v_id, 'disc', m.disc, 'src', m.items -> p_idx ->> 'src', 'sid', m.items -> p_idx ->> 'sid', 'voids', p.voids, 'ranked', m.ranked);
end $$;

-- step 2: record the verdict. Arena places are never stored: they are derived from receipt times (mp_claims),
-- so a slow judgement cannot reorder them and no counter can race.
create function public.mp_sub_end(p_user uuid, p_sub bigint, p_verdict text, p_max_voids integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.mp_subs; m public.mp_matches; p public.mp_players; v_ms integer; v_state text := p_verdict; v_pts integer;
begin
  select * into s from public.mp_subs where id = p_sub and user_id = p_user for update;
  if not found or s.state <> 'pending' then raise exception 'not_pending' using errcode = 'P0001'; end if;
  select * into m from public.mp_matches where id = s.match for update;
  select * into p from public.mp_players where match = s.match and user_id = p_user for update;
  if v_state = 'ambiguous' and m.disc <> 'arena' and p.voids < p_max_voids then v_state := 'void'; end if;
  v_ms := round(public.mp_us(s.recv) / 1000 - public.mp_us(case m.disc when 'speed' then p.k_at when 'endurance' then m.round_at else m.start_at end) / 1000)::integer;
  begin
    update public.mp_subs set state = v_state, ms = v_ms, judged_at = clock_timestamp() where id = p_sub;
  exception when unique_violation then
    update public.mp_subs set state = 'reject', judged_at = clock_timestamp() where id = p_sub; v_state := 'reject';
  end;
  if m.disc = 'speed' and v_state in ('accept', 'void') and s.idx = p.k then
    v_pts := case when v_state = 'accept' then coalesce((m.items -> s.idx ->> 'pts')::integer, 0) else 0 end;
    update public.mp_players set score = score + v_pts, solved = solved + (v_state = 'accept')::integer,
      reached_ms = case when v_pts > 0 then round(public.mp_us(s.recv) / 1000 - public.mp_us(m.start_at) / 1000)::integer else reached_ms end,
      voids = voids + (v_state = 'void')::integer, k = k + 1, k_at = clock_timestamp(),
      obs = obs || jsonb_build_array(jsonb_build_object('sid', m.items -> s.idx ->> 'sid', 'T', (m.items -> s.idx ->> 't')::real,
        'kind', case when v_state = 'accept' then 'solved' else 'void' end, 'ms', v_ms))
      where match = s.match and user_id = p_user;
  elsif m.disc = 'endurance' and v_state = 'void' then
    update public.mp_players set voids = voids + 1 where match = s.match and user_id = p_user;
  end if;
  perform public.mp_bump(m.room);
  perform public.mp_tick(m.room);
  select * into p from public.mp_players where match = s.match and user_id = p_user;
  return jsonb_build_object('state', v_state, 'ms', v_ms, 'k', p.k,
    'next', case when m.disc = 'speed' and m.status = 'active' then jsonb_build_object('k', p.k, 'html', m.items -> p.k -> 'html', 'h', m.items -> p.k -> 'h', 'pts', m.items -> p.k -> 'pts', 'shown', public.mp_us(p.k_at) / 1000) end);
end $$;

-- Speed: skip the expression on screen (no points; counted like a timeout for the TCR)
create function public.mp_skip(p_user uuid, p_match uuid, p_k integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.mp_matches; p public.mp_players;
begin
  select * into m from public.mp_matches where id = p_match;
  select * into p from public.mp_players where match = p_match and user_id = p_user for update;
  if not found or m.disc <> 'speed' or m.status <> 'active' or now() > m.end_at or p.k <> p_k then raise exception 'not_pending' using errcode = 'P0001'; end if;
  update public.mp_players set k = k + 1, k_at = clock_timestamp(),
    obs = obs || jsonb_build_array(jsonb_build_object('sid', m.items -> p.k ->> 'sid', 'T', (m.items -> p.k ->> 't')::real, 'kind', 'skip',
      'lim', round(1000 * (2.5 + 2.4 * (m.items -> p.k ->> 't')::double precision))::integer))
    where match = p_match and user_id = p_user;
  perform public.mp_bump(m.room);
  select * into p from public.mp_players where match = p_match and user_id = p_user;
  return jsonb_build_object('k', p.k, 'next', jsonb_build_object('k', p.k, 'html', m.items -> p.k -> 'html', 'h', m.items -> p.k -> 'h', 'pts', m.items -> p.k -> 'pts', 'shown', public.mp_us(p.k_at) / 1000));
end $$;

create function public.mp_draft_save(p_user uuid, p_match uuid, p_drafts jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text; v text;
begin
  if not exists (select 1 from public.mp_players p join public.mp_matches m on m.id = p.match where p.match = p_match and p.user_id = p_user and m.status in ('active', 'countdown')) then
    raise exception 'not_player' using errcode = 'P0001'; end if;
  for k, v in select * from jsonb_each_text(p_drafts) loop
    if k ~ '^[0-9]$' then
      insert into public.mp_drafts (match, user_id, idx, body) values (p_match, p_user, k::integer, left(v, 2000))
        on conflict (match, user_id, idx) do update set body = excluded.body, updated_at = now();
    end if;
  end loop;
end $$;

-- Arena claims: the first three distinct accepted submissions per problem by receipt time, then submission id.
-- provisional = a submission received earlier on that problem is still being judged.
create function public.mp_claims(p_match uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with acc as (
    select s.idx, s.user_id, s.recv, s.id, row_number() over (partition by s.idx order by s.recv, s.id) - 1 as place
    from public.mp_subs s where s.match = p_match and s.state = 'accept')
  select coalesce(jsonb_agg(jsonb_build_object('idx', a.idx, 'uid', a.user_id, 'name', public.mp_name(a.user_id), 'place', a.place, 'recv', public.mp_us(a.recv), 'id', a.id,
      'provisional', exists (select 1 from public.mp_subs q where q.match = p_match and q.idx = a.idx and q.state = 'pending' and q.recv < a.recv)) order by a.idx, a.place), '[]')
  from acc a where a.place < 3
$$;

-- ---------------------------------------------------------------- live state (callable by signed-in users)
create function public.mp_view(p_room uuid, p_rtt integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid(); r public.mp_rooms; m public.mp_matches; me public.mp_members; p public.mp_players;
  v_play boolean; v_over boolean; v_items jsonb; v_out jsonb;
begin
  if v_user is null then raise exception 'signed_out' using errcode = 'P0001'; end if;
  select * into r from public.mp_rooms where id = p_room;
  if not found then raise exception 'no_room' using errcode = 'P0001'; end if;
  select * into me from public.mp_members where room = p_room and user_id = v_user;
  if not found and not exists (select 1 from public.mp_players pp where pp.match = r.match_id and pp.user_id = v_user) then
    raise exception 'not_member' using errcode = 'P0001'; end if;
  update public.mp_members set seen_at = now(), rtt = coalesce(p_rtt, rtt) where room = p_room and user_id = v_user;
  perform public.mp_tick(p_room);
  select * into r from public.mp_rooms where id = p_room;
  select * into m from public.mp_matches where id = r.match_id;
  select * into p from public.mp_players where match = m.id and user_id = v_user;
  v_over := m.status in ('finalizing', 'results', 'cancelled', 'failed');
  -- who may see expressions while the match runs: players still in it; in casual rooms, everyone in the room
  v_play := p.user_id is not null and p.left_at is null and (m.disc <> 'endurance' or p.alive);
  if m.id is not null and m.status = 'active' then
    if m.disc = 'speed' then
      v_items := case when v_play then jsonb_build_array(jsonb_build_object('k', p.k, 'html', m.items -> p.k -> 'html', 'h', m.items -> p.k -> 'h', 'pts', m.items -> p.k -> 'pts', 'shown', public.mp_us(p.k_at) / 1000)) end;
    elsif m.disc = 'endurance' then
      v_items := case when now() >= m.round_at and (v_play or not m.ranked) then jsonb_build_array(jsonb_build_object('k', m.round_item, 'html', m.items -> m.round_item -> 'html', 'h', m.items -> m.round_item -> 'h')) end;
    else
      v_items := (select jsonb_agg(jsonb_build_object('k', i - 1, 'credit', x -> 'credit', 'html', case when v_play or not m.ranked then x -> 'html' end, 'h', case when v_play then x -> 'h' end) order by i)
                  from jsonb_array_elements(m.items) with ordinality t(x, i));
    end if;
  elsif m.id is not null and m.disc = 'arena' and m.status in ('pending', 'countdown') then
    v_items := (select jsonb_agg(jsonb_build_object('k', i - 1, 'credit', x -> 'credit') order by i) from jsonb_array_elements(m.items) with ordinality t(x, i));
  end if;
  select jsonb_build_object(
    'now', public.mp_us(clock_timestamp()) / 1000, 'me', v_user,
    'room', jsonb_build_object('id', r.id, 'code', r.code, 'name', r.name, 'disc', r.disc, 'ranked', r.ranked, 'vis', r.vis, 'cfg', r.cfg,
      'host', r.host, 'status', r.status, 'ready_until', public.mp_us(r.ready_until) / 1000, 'note', r.note, 'ver', r.ver),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('uid', mb.user_id, 'name', public.mp_name(mb.user_id), 'role', mb.role, 'ready', mb.ready,
        'online', mb.seen_at > now() - interval '12 seconds', 'rtt', mb.rtt, 'rank', r3.rank, 'tcr', round(r3.tcr), 'tstatus', r3.status,
        'dr', (select jsonb_build_object('mu', round(mr.mu), 'sigma', round(mr.sigma), 'n', mr.n) from public.mp_ratings mr where mr.user_id = mb.user_id and mr.disc = r.disc))
        order by mb.joined_at), '[]')
      from public.mp_members mb left join public.ratings3 r3 on r3.user_id = mb.user_id where mb.room = r.id),
    'match', case when m.id is null then null else jsonb_build_object('id', m.id, 'status', m.status, 'disc', m.disc, 'ranked', m.ranked, 'cfg', m.cfg, 'rules', m.rules,
      'start', public.mp_us(m.start_at) / 1000, 'end', public.mp_us(m.end_at) / 1000, 'salt', m.salt,
      'round', m.round, 'round_item', m.round_item, 'round_at', public.mp_us(m.round_at) / 1000, 'deadline', public.mp_us(m.round_deadline) / 1000,
      'next_lims', case when m.disc = 'endurance' and m.status = 'active' then (select jsonb_agg(public.mp_end_lim(13.0, m.round + g, m.cfg -> 'sched')) from generate_series(0, 4) g) end,
      'items', v_items,
      'players', (select coalesce(jsonb_agg(jsonb_build_object('uid', pl.user_id, 'name', pl.name, 'rank', pl.rank, 'tcr', pl.tcr, 'score', pl.score, 'solved', pl.solved,
          'k', pl.k, 'reached', pl.reached_ms, 'alive', pl.alive, 'out', pl.out_round, 'cum', pl.cum_ms, 'why', pl.elim_reason, 'left', pl.left_at is not null, 'place', pl.place,
          'online', exists (select 1 from public.mp_members mb where mb.room = r.id and mb.user_id = pl.user_id and mb.seen_at > now() - interval '12 seconds'),
          'done_round', m.disc = 'endurance' and exists (select 1 from public.mp_subs s where s.match = m.id and s.user_id = pl.user_id and s.idx = m.round_item and s.state in ('accept', 'void')),
          'pending', exists (select 1 from public.mp_subs s where s.match = m.id and s.user_id = pl.user_id and s.state = 'pending'))
          order by pl.score desc, pl.solved desc, pl.reached_ms nulls last), '[]') from public.mp_players pl where pl.match = m.id),
      'claims', case when m.disc = 'arena' and m.status <> 'pending' then public.mp_claims(m.id) end,
      'mine', case when p.user_id is not null then jsonb_build_object('solved', (select coalesce(jsonb_agg(distinct s.idx), '[]') from public.mp_subs s where s.match = m.id and s.user_id = v_user and s.state in ('accept', 'void')),
          'tried', (select coalesce(jsonb_agg(distinct s.idx), '[]') from public.mp_subs s where s.match = m.id and s.user_id = v_user),
          'drafts', case when m.disc = 'arena' then (select coalesce(jsonb_object_agg(d.idx, d.body), '{}') from public.mp_drafts d where d.match = m.id and d.user_id = v_user) end) end,
      'result', case when v_over then m.result end,
      -- after the match, every source and its citation can be inspected
      'review', case when m.status in ('results', 'cancelled') then (select jsonb_agg(jsonb_build_object('k', i - 1, 'src', x ->> 'src', 'html', x -> 'html', 'pts', x -> 'pts', 'credit', x -> 'credit',
          'cite', (select jsonb_build_object('aid', ri.aid, 'title', ri.title, 'au', ri.au, 'lic', ri.lic) from public.rated_items ri where ri.sid = x ->> 'sid')) order by i)
          from jsonb_array_elements(m.items) with ordinality t(x, i)
          where case m.disc when 'speed' then (i - 1) <= coalesce((select max(k) from public.mp_players where match = m.id), 0)
            when 'endurance' then (i - 1) <= m.round_item else true end) end) end)
  into v_out;
  return v_out;
end $$;

-- public rooms and real activity counts (no personal data beyond usernames)
create function public.mp_public() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rooms', (select coalesce(jsonb_agg(x order by x ->> 'status' = 'lobby' desc, x ->> 'created' desc), '[]') from (
      select jsonb_build_object('code', r.code, 'name', r.name, 'disc', r.disc, 'cfg', r.cfg, 'status', r.status, 'host', public.mp_name(r.host), 'created', r.created_at,
        'players', (select count(*) from public.mp_members m where m.room = r.id and m.role = 'player' and m.seen_at > now() - interval '30 seconds'),
        'spectators', (select count(*) from public.mp_members m where m.room = r.id and m.role = 'spectator' and m.seen_at > now() - interval '30 seconds')) x
      from public.mp_rooms r where r.vis = 'public' and not r.ranked and r.status not in ('closed') and r.updated_at > now() - interval '30 minutes'
        and exists (select 1 from public.mp_members m where m.room = r.id and m.seen_at > now() - interval '30 seconds') limit 100) t),
    'queue', (select coalesce(jsonb_object_agg(disc, n), '{}') from (select disc, count(*) n from public.mp_queue where seen_at > now() - interval '20 seconds' group by disc) q),
    'playing', (select count(distinct p.user_id) from public.mp_players p join public.mp_matches m on m.id = p.match where m.status in ('countdown', 'active')),
    'online', (select count(distinct user_id) from public.mp_members where seen_at > now() - interval '30 seconds'))
$$;

-- ---------------------------------------------------------------- finalizing (the Edge Function computes, this stores)
create function public.mp_final_get(p_match uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare m public.mp_matches;
begin
  select * into m from public.mp_matches where id = p_match for update;
  if not found then raise exception 'no_match' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', m.id, 'status', m.status, 'disc', m.disc, 'ranked', m.ranked, 'rated', m.rated, 'room', m.room, 'cfg', m.cfg, 'rules', m.rules,
    'start', public.mp_us(m.start_at) / 1000, 'end', public.mp_us(m.end_at) / 1000,
    'items', (select jsonb_agg(jsonb_build_object('sid', x ->> 'sid', 't', (x ->> 't')::real, 'pts', x -> 'pts', 'credit', x -> 'credit', 'field', coalesce(ri.field, ''), 'b', ip.b, 'vb', ip.vb) order by i)
              from jsonb_array_elements(m.items) with ordinality t(x, i) left join public.rated_items ri on ri.sid = x ->> 'sid' left join public.item_params ip on ip.sid = x ->> 'sid'),
    'players', (select jsonb_agg(jsonb_build_object('uid', p.user_id, 'name', p.name, 'score', p.score, 'solved', p.solved, 'reached', p.reached_ms, 'alive', p.alive,
        'out', p.out_round, 'cum', p.cum_ms, 'why', p.elim_reason, 'left', p.left_at is not null, 'k', p.k, 'k_at', public.mp_us(p.k_at) / 1000, 'obs', p.obs,
        'dr', (select jsonb_build_object('mu', mr.mu, 'sigma', mr.sigma, 'n', mr.n, 'version', mr.version, 'peak', mr.peak) from public.mp_ratings mr where mr.user_id = p.user_id and mr.disc = m.disc)))
      from public.mp_players p where p.match = m.id),
    'accepted', (select coalesce(jsonb_agg(jsonb_build_object('uid', s.user_id, 'idx', s.idx, 'recv', public.mp_us(s.recv), 'id', s.id, 'ms', s.ms)), '[]') from public.mp_subs s where s.match = m.id and s.state = 'accept'),
    'subs', (select coalesce(jsonb_agg(jsonb_build_object('uid', s.user_id, 'idx', s.idx, 'state', s.state, 'recv', public.mp_us(s.recv))), '[]') from public.mp_subs s where s.match = m.id));
end $$;

-- store standings and discipline ratings atomically; a match is rated at most once (unique events, rated flag)
create function public.mp_final_put(p_match uuid, p_result jsonb, p_places jsonb, p_ratings jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.mp_matches; x jsonb;
begin
  select * into m from public.mp_matches where id = p_match for update;
  if m.status <> 'finalizing' then return jsonb_build_object('applied', false, 'status', m.status); end if;
  for x in select * from jsonb_array_elements(p_places) loop
    update public.mp_players set place = (x ->> 'place')::integer where match = p_match and user_id = (x ->> 'uid')::uuid;
  end loop;
  if m.ranked and not m.rated then
    for x in select * from jsonb_array_elements(coalesce(p_ratings, '[]')) loop
      insert into public.mp_rating_events (user_id, disc, match, place, n, before, after, rules)
        values ((x ->> 'uid')::uuid, m.disc, p_match, (x ->> 'place')::integer, (x ->> 'n')::integer, x -> 'before', x -> 'after', m.rules);
      insert into public.mp_ratings as r (user_id, disc, mu, sigma, n, peak, last_at, version)
        values ((x ->> 'uid')::uuid, m.disc, (x -> 'after' ->> 'mu')::numeric, (x -> 'after' ->> 'sigma')::numeric, 1, (x -> 'after' ->> 'mu')::numeric, now(), 1)
        on conflict (user_id, disc) do update set mu = excluded.mu, sigma = excluded.sigma, n = r.n + 1,
          peak = greatest(coalesce(r.peak, excluded.mu), excluded.mu), last_at = now(), version = r.version + 1;
    end loop;
  end if;
  update public.mp_matches set status = 'results', result = p_result, rated = rated or ranked, finished_at = now() where id = p_match;
  update public.mp_rooms set status = 'results', updated_at = now() where id = m.room and match_id = p_match;
  perform public.mp_bump(m.room);
  return jsonb_build_object('applied', true);
end $$;

create function public.mp_my_finalizing(p_user uuid) returns setof uuid language sql stable security definer set search_path = public as $$
  select m.id from public.mp_matches m join public.mp_players p on p.match = m.id where p.user_id = p_user and m.status = 'finalizing'
  union select m.id from public.mp_matches m join public.mp_players p on p.match = m.id join public.mp_rooms r on r.id = m.room
    where p.user_id = p_user and m.status = 'active' and r.status = 'active' and (m.end_at < now() - interval '15 seconds' or m.round_deadline < now() - interval '15 seconds')
$$;

-- recent expressions of these players (exposure control: avoid repeats across their last matches and attempts)
create function public.mp_recent_sids(p_users uuid[]) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct s), '{}') from (
    select x ->> 'sid' s from (select m.items from public.mp_matches m join public.mp_players p on p.match = m.id where p.user_id = any (p_users) order by m.created_at desc limit 60) a,
      jsonb_array_elements(a.items) x
    union all select unnest(public.recent_sids(u, 10)) from unnest(p_users) u) t
$$;

-- ---------------------------------------------------------------- ranked matchmaking queues
-- join or refresh; then try to form a group around the longest-waiting player: everyone within each other's window
-- (base + rate·wait, capped), enough players for the discipline's ranked minimum, up to its maximum. Never mixes
-- in casual players, never invents opponents. For two-player groups the repeated-opponent cap applies.
create function public.mp_queue_step(p_user uuid, p_disc text, p_rating numeric, p_min integer, p_max integer, p_base numeric, p_rate numeric, p_wide numeric,
  p_wait_full integer, p_stale_s integer, p_cap integer, p_code text, p_cfg jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.mp_queue; v_group uuid[]; v_w numeric; v_n integer; v_room uuid;
begin
  perform public.require_verified(p_user);
  perform pg_advisory_xact_lock(4343);
  delete from public.mp_queue where seen_at < now() - make_interval(secs => p_stale_s) and room is null;
  select * into a from public.mp_queue where user_id = p_user;
  if found and a.room is not null then return jsonb_build_object('room', a.room); end if;
  insert into public.mp_queue (user_id, disc, rating) values (p_user, p_disc, p_rating)
    on conflict (user_id) do update set seen_at = now(), disc = excluded.disc, rating = excluded.rating,
      joined_at = case when mp_queue.disc = excluded.disc then mp_queue.joined_at else now() end;
  -- anchor: the longest-waiting player of this discipline
  select * into a from public.mp_queue where disc = p_disc and room is null order by joined_at limit 1;
  v_w := least(p_wide, p_base + p_rate * extract(epoch from now() - a.joined_at));
  select array_agg(user_id order by abs(rating - a.rating), joined_at) into v_group from (
    select q2.user_id, q2.rating, q2.joined_at from public.mp_queue q2
    where q2.disc = p_disc and q2.room is null and abs(q2.rating - a.rating) <= v_w
      and abs(q2.rating - a.rating) <= least(p_wide, p_base + p_rate * extract(epoch from now() - q2.joined_at))
    order by abs(q2.rating - a.rating), q2.joined_at limit p_max) t;
  v_n := coalesce(array_length(v_group, 1), 0);
  if v_n = 2 and p_cap is not null and (select count(*) from public.mp_players x join public.mp_players y on x.match = y.match join public.mp_matches mm on mm.id = x.match
      where x.user_id = v_group[1] and y.user_id = v_group[2] and mm.ranked and mm.created_at > now() - interval '7 days') >= p_cap then v_n := 0; end if;
  -- form now if the group is full, or big enough and the anchor has waited long enough for more to arrive
  if v_n >= p_min and (v_n >= p_max or extract(epoch from now() - a.joined_at) >= p_wait_full) then
    v_room := public.mp_room_create(p_user, p_code, 'Ranked ' || p_disc, p_disc, true, 'private', p_cfg, v_group);
    update public.mp_queue set room = v_room where user_id = any (v_group);
    return jsonb_build_object('room', v_room, 'formed', true, 'users', to_jsonb(v_group));
  end if;
  return jsonb_build_object('queued', true, 'waiting', (select count(*) from public.mp_queue where disc = p_disc and room is null),
    'in_range', v_n, 'need', greatest(0, p_min - v_n), 'window', round(v_w), 'wait_s', round(extract(epoch from now() - (select joined_at from public.mp_queue where user_id = p_user))));
end $$;
create function public.mp_room_get(p_room uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'disc', r.disc, 'ranked', r.ranked, 'cfg', r.cfg, 'host', r.host, 'status', r.status, 'match', r.match_id,
    'players', (select coalesce(jsonb_agg(m.user_id), '[]') from public.mp_members m where m.room = r.id and m.role = 'player'),
    'members', (select coalesce(jsonb_agg(m.user_id), '[]') from public.mp_members m where m.room = r.id))
  from public.mp_rooms r where r.id = p_room $$;
-- back to the lobby after results (any member); membership is kept
create function public.mp_room_reset(p_user uuid, p_room uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.mp_members where room = p_room and user_id = p_user) then raise exception 'not_member' using errcode = 'P0001'; end if;
  update public.mp_rooms set status = 'lobby', note = null where id = p_room and not ranked and status in ('results', 'cancelled', 'failed');
  update public.mp_members set ready = false where room = p_room;
  perform public.mp_bump(p_room);
  return jsonb_build_object('ok', true);
end $$;
-- a player's own rating changes from one match (official TCR and discipline rating)
create function public.mp_my_result(p_user uuid, p_match uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tcr', (select jsonb_build_object('before', e.before, 'after', e.after, 'detail', e.detail) from public.rating_events e where e.user_id = p_user and e.source = 'mp:' || p_match::text),
    'dr', (select jsonb_build_object('before', e.before, 'after', e.after, 'place', e.place, 'n', e.n) from public.mp_rating_events e where e.user_id = p_user and e.match = p_match)) $$;
create function public.mp_queue_leave(p_user uuid) returns void language sql security definer set search_path = public as $$
  delete from public.mp_queue where user_id = p_user $$;

create function public.mp_ratings_get(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(disc, jsonb_build_object('mu', round(mu), 'sigma', round(sigma), 'n', n, 'peak', round(peak), 'cons', round(mu - 2 * sigma), 'last', last_at)), '{}')
  from public.mp_ratings where user_id = p_user $$;

create function public.mp_history(p_user uuid, p_limit integer) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x ->> 'at' desc), '[]') from (
    select jsonb_build_object('match', m.id, 'disc', m.disc, 'ranked', m.ranked, 'at', m.created_at, 'status', m.status, 'place', p.place,
      'n', (select count(*) from public.mp_players q where q.match = m.id), 'score', p.score, 'solved', p.solved, 'out', p.out_round,
      'dr', (select jsonb_build_object('before', e.before, 'after', e.after) from public.mp_rating_events e where e.match = m.id and e.user_id = p_user)) x
    from public.mp_players p join public.mp_matches m on m.id = p.match where p.user_id = p_user order by m.created_at desc limit p_limit) t $$;

-- discipline leaderboards (conservative rating μ − 2σ, established = σ ≤ 110 and at least 5 matches)
create function public.mp_leaderboard(p_user uuid, p_disc text, p_scope text, p_value text, p_limit integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mu numeric; v_country text; v_aff text; out jsonb;
begin
  select mu into v_mu from public.mp_ratings where user_id = p_user and disc = p_disc;
  select p.country, case when p.affiliation_verified then p.affiliation end into v_country, v_aff from public.profiles p where p.id = p_user;
  with base as (
    select r.user_id, pp.username, round(r.mu) mu, round(r.sigma) sigma, round(r.mu - 2 * r.sigma) cons, r.n, pp.country, pp.affiliation,
      r.sigma <= 110 and r.n >= 5 established, r.last_at < now() - interval '60 days' inactive
    from public.mp_ratings r join public.public_profiles pp on pp.id = r.user_id where r.disc = p_disc),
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

-- account export includes multiplayer records; deletion cascades through every table above
create or replace function public.export_account_mp(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('mp_ratings', (select coalesce(jsonb_agg(to_jsonb(r) - 'user_id'), '[]') from public.mp_ratings r where r.user_id = p_user),
    'mp_matches', public.mp_history(p_user, 1000),
    'mp_rating_events', (select coalesce(jsonb_agg(to_jsonb(e) - 'user_id'), '[]') from public.mp_rating_events e where e.user_id = p_user)) $$;

-- ---------------------------------------------------------------- permissions
do $$ declare f text; begin
  foreach f in array array['mp_name(uuid)', 'mp_bump(uuid)', 'mp_room_create(uuid,text,text,text,boolean,text,jsonb,uuid[])', 'mp_room_join(uuid,text,boolean,integer)',
    'mp_room_leave(uuid,uuid)', 'mp_room_config(uuid,uuid,text,text,text,jsonb)', 'mp_member_set(uuid,uuid,uuid,text,boolean,boolean,integer)',
    'mp_ready_check(uuid,uuid,integer,jsonb,text,jsonb,text,jsonb,integer)', 'mp_set_ready(uuid,uuid,boolean)', 'mp_tick(uuid)',
    'mp_sub_begin(uuid,uuid,integer,integer)', 'mp_sub_end(uuid,bigint,text,integer)', 'mp_skip(uuid,uuid,integer)', 'mp_draft_save(uuid,uuid,jsonb)',
    'mp_claims(uuid)', 'mp_public()', 'mp_final_get(uuid)', 'mp_final_put(uuid,jsonb,jsonb,jsonb)', 'mp_my_finalizing(uuid)', 'mp_recent_sids(uuid[])',
    'mp_queue_step(uuid,text,numeric,integer,integer,numeric,numeric,numeric,integer,integer,integer,text,jsonb)', 'mp_room_get(uuid)', 'mp_room_reset(uuid,uuid)',
    'mp_my_result(uuid,uuid)', 'mp_queue_leave(uuid)',
    'mp_ratings_get(uuid)', 'mp_history(uuid,integer)', 'mp_leaderboard(uuid,text,text,text,integer)', 'export_account_mp(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
revoke all on function public.mp_view(uuid, integer) from public, anon;
grant execute on function public.mp_view(uuid, integer) to authenticated, service_role;
grant execute on function public.mp_us(timestamptz), public.mp_end_lim(double precision, integer, jsonb) to authenticated, service_role;
