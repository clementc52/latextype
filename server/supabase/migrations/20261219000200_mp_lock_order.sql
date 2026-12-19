-- mp-1 follow-up: a live test with four players answering the same Arena problem at the same instant hit a deadlock
-- (one answer failed). Submissions locked the match before the room while mp_tick locks the room first. Both
-- functions now take the room lock first, so every path locks room, then match, then players and submissions.
create or replace function public.mp_sub_end(p_user uuid, p_sub bigint, p_verdict text, p_max_voids integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.mp_subs; m public.mp_matches; p public.mp_players; v_ms integer; v_state text := p_verdict; v_pts integer;
begin
  -- lock order everywhere: room, then match, then players and submissions (mp_tick takes the room first too)
  perform 1 from public.mp_rooms where id = (select m2.room from public.mp_matches m2 join public.mp_subs s2 on s2.match = m2.id where s2.id = p_sub) for update;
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

create or replace function public.mp_skip(p_user uuid, p_match uuid, p_k integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.mp_matches; p public.mp_players;
begin
  perform 1 from public.mp_rooms where id = (select room from public.mp_matches where id = p_match) for update;   -- lock order: room first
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
