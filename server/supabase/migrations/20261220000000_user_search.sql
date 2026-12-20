-- Friends: search public usernames by prefix (redesign ux-2). Public profiles only, at least 2 characters, at most 8 rows.
-- Called only by the game function (service role); never exposed to the page directly.
create or replace function public.user_search(p_user uuid, p_q text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x ->> 'username'), '[]') from (
    select jsonb_build_object('username', pp.username,
      'tcr', (select round(r.tcr) from public.ratings3 r where r.user_id = pp.id and r.status <> 'unrated'),
      'status', (select r.status from public.ratings3 r where r.user_id = pp.id),
      'friend', (select f.state from public.friends f where (f.a = p_user and f.b = pp.id) or (f.b = p_user and f.a = pp.id) limit 1),
      'incoming', (select f.b = p_user from public.friends f where (f.a = p_user and f.b = pp.id) or (f.b = p_user and f.a = pp.id) limit 1)) x
    from public.public_profiles pp
    where pp.id <> p_user and length(btrim(p_q)) >= 2
      and lower(pp.username) like replace(replace(replace(lower(btrim(p_q)), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    order by lower(pp.username) limit 8) t
$$;
revoke all on function public.user_search(uuid, text) from public, anon, authenticated;
grant execute on function public.user_search(uuid, text) to service_role;
