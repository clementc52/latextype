-- fast-start: picking the expressions of a rated run no longer sorts every candidate by random()
-- (20 targets x ~20k rows each took 1.5 s on average and up to 8 s, so the page gave up and the
-- half-started attempt blocked the next start). Each item gets a fixed random key; a draw starts at a
-- random point of that key and reads the next rows in index order (wrapping around).
alter table public.rated_items add column if not exists rk double precision not null default random();
create index if not exists rated_items_rk on public.rated_items (rk);

create or replace function public.rated_candidates(p_targets integer[], p_band integer, p_per integer, p_exclude text[])
returns setof public.rated_items language sql security definer set search_path = public as $$
  select distinct on (i.sid) i.sid, i.src, i.t, i.d, i.h, i.st, i.aid, i.field, i.kind, i.title, i.au, i.lic, i.rk
  from unnest(p_targets) as t(d)
  cross join lateral (select random() + 0 * t.d as v) s
  cross join lateral (
    select u.* from (
      (select r.*, 0 as part from public.rated_items r
        where r.rk >= s.v and r.d between t.d - p_band and t.d + p_band and not (r.sid = any (p_exclude))
        order by r.rk limit p_per)
      union all
      (select r.*, 1 as part from public.rated_items r
        where r.rk < s.v and r.d between t.d - p_band and t.d + p_band and not (r.sid = any (p_exclude))
        order by r.rk limit p_per)
    ) u order by u.part, u.rk limit p_per
  ) i
  order by i.sid
$$;
revoke all on function public.rated_candidates(integer[], integer, integer, text[]) from public, anon, authenticated;

-- the attempt a user has open (any mode), so a start the page retried after a timeout can resume it
create or replace function public.open_attempt(p_user uuid, p_stale_s integer) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'mode', a.mode, 'cid', a.versions ->> 'cid', 'k', a.k,
                            'settled', jsonb_array_length(coalesce(a.obs, '[]'::jsonb)), 'match', a.match_id)
  from public.rated_attempts a
  where a.user_id = p_user and a.state in ('committed', 'active') and a.last_seen > now() - make_interval(secs => p_stale_s)
  order by a.created_at desc limit 1
$$;
revoke all on function public.open_attempt(uuid, integer) from public, anon, authenticated;
grant execute on function public.rated_candidates(integer[], integer, integer, text[]) to service_role;
grant execute on function public.open_attempt(uuid, integer) to service_role;
