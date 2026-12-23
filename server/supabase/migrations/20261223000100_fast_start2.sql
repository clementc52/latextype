-- fast-start 2: a random-key scan still read thousands of scattered pages for the rare difficulties. Rows are now
-- stored in (difficulty, random key) order and each difficulty of a band is read as one short contiguous run.
drop index if exists public.rated_items_rk;
create index if not exists rated_items_d_rk on public.rated_items (d, rk);
cluster public.rated_items using rated_items_d_rk;
analyze public.rated_items;

create or replace function public.rated_candidates(p_targets integer[], p_band integer, p_per integer, p_exclude text[])
returns setof public.rated_items language sql security definer set search_path = public as $$
  select distinct on (i.sid) i.sid, i.src, i.t, i.d, i.h, i.st, i.aid, i.field, i.kind, i.title, i.au, i.lic, i.rk
  from unnest(p_targets) as t(d)
  cross join lateral generate_series(greatest(1, t.d - p_band), least(99, t.d + p_band)) as g(dd)
  cross join lateral (select random() + 0 * g.dd as v) s
  cross join lateral (
    select u.* from (
      (select r.*, 0 as part from public.rated_items r
        where r.d = g.dd and r.rk >= s.v and not (r.sid = any (p_exclude))
        order by r.rk limit ceil(p_per::numeric / (2 * p_band + 1))::int + 1)
      union all
      (select r.*, 1 as part from public.rated_items r
        where r.d = g.dd and r.rk < s.v and not (r.sid = any (p_exclude))
        order by r.rk limit ceil(p_per::numeric / (2 * p_band + 1))::int + 1)
    ) u order by u.part, u.rk limit ceil(p_per::numeric / (2 * p_band + 1))::int + 1
  ) i
  order by i.sid
$$;
revoke all on function public.rated_candidates(integer[], integer, integer, text[]) from public, anon, authenticated;
grant execute on function public.rated_candidates(integer[], integer, integer, text[]) to service_role;
