-- fast-start 2: choosing expressions read tens of thousands of scattered table rows per call and passed the 8 s
-- statement timeout on a cold cache, so rated starts failed. The draw now reads one short run per difficulty from an
-- index that holds every column the server uses (index-only: the table itself is not touched).
-- One random point v is drawn per call; a band's candidates are the p_per rows whose key follows v most closely
-- (wrapping round), taken over all its difficulties together, so each row of the band is equally likely as before.
-- Only sid, src, t, d and h are filled in (the callers use nothing else); the other columns are null.
create index if not exists rated_items_draw on public.rated_items (d, rk) include (sid, src, t, h);

create or replace function public.rated_candidates(p_targets integer[], p_band integer, p_per integer, p_exclude text[])
returns setof public.rated_items language sql security definer set search_path = public as $$
  with s as materialized (select random() as v),
  ds as materialized (select distinct g.d from unnest(p_targets) as t(d) cross join lateral generate_series(t.d - p_band, t.d + p_band) as g(d)),
  c as materialized (
    select x.* from s cross join ds cross join lateral (
      (select r.sid, r.src, r.t, r.d, r.h, r.rk, r.rk - s.v as ord from public.rated_items r
        where r.d = ds.d and r.rk >= s.v and not (r.sid = any (p_exclude)) order by r.rk limit p_per)
      union all
      (select r.sid, r.src, r.t, r.d, r.h, r.rk, r.rk - s.v + 1 as ord from public.rated_items r
        where r.d = ds.d and r.rk < s.v and not (r.sid = any (p_exclude)) order by r.rk limit p_per)
    ) x
  )
  select distinct on (i.sid) jsonb_populate_record(null::public.rated_items,
    jsonb_build_object('sid', i.sid, 'src', i.src, 't', i.t, 'd', i.d, 'h', i.h, 'rk', i.rk))
  from unnest(p_targets) as t(d)
  cross join lateral (select * from c where c.d between t.d - p_band and t.d + p_band order by c.ord limit p_per) i
  order by i.sid
$$;
revoke all on function public.rated_candidates(integer[], integer, integer, text[]) from public, anon, authenticated;
grant execute on function public.rated_candidates(integer[], integer, integer, text[]) to service_role;
