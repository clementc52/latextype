-- Survival surv-2: endless rated survival (no round cap) and records kept per timing rules.
-- 1. extend_attempt_seq: the game function appends more expressions to a live rated survival attempt before it runs
--    out, so a run ends only by mistakes. Only the next expressions are added; nothing already shown changes.
-- 2. my_records: best rated survival under surv-2 only; runs under the earlier rules are reported separately.
create or replace function public.extend_attempt_seq(p_user uuid, p_attempt uuid, p_more jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare a public.rated_attempts;
begin
  select * into a from public.rated_attempts where id = p_attempt and user_id = p_user for update;
  if not found then raise exception 'no_attempt' using errcode = 'P0001'; end if;
  if a.state not in ('committed', 'active') then raise exception 'attempt_over' using errcode = 'P0001'; end if;
  if a.mode <> 'surv' or jsonb_typeof(p_more) <> 'array' then raise exception 'bad_claim' using errcode = 'P0001'; end if;
  update public.rated_attempts set seq = a.seq || p_more where id = a.id;
  return jsonb_array_length(a.seq) + jsonb_array_length(p_more);
end $$;
revoke all on function public.extend_attempt_seq(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.extend_attempt_seq(uuid, uuid, jsonb) to service_role;

create or replace function public.my_records(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object(
    -- rated survival records are kept per timing rules: surv-2 runs are never compared with runs under older rules
    'best_surv', (select max(a.k - a.miss) from public.rated_attempts a where a.user_id = p_user and a.mode = 'surv' and a.state in ('completed', 'abandoned')
                  and a.versions ->> 'limits' = 'surv-2'),
    'best_surv_v1', (select max(a.k - a.miss) from public.rated_attempts a where a.user_id = p_user and a.mode = 'surv' and a.state in ('completed', 'abandoned')
                  and coalesce(a.versions ->> 'limits', '') <> 'surv-2'),
    'surv_rules', 'surv-2',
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
