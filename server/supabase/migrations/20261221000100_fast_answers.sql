-- Fast answers (fast-1): no checking time on the clock, and instant local feedback.
-- 1. reveal also returns the expression's canonical hash with a per-sequence salt (hc, salt), as multiplayer does, so the
--    page can tell at once that the typed answer is right; the server still decides.
-- 2. settle(..., p_recv): an answer is timed at the moment the game function received it, not after signing in and
--    checking. The 7-argument settle stays for older callers.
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
      'elapsed_ms', floor(extract(epoch from now() - a.shown_at) * 1000), 'again', true, 'n', jsonb_array_length(a.seq), 'mode', a.mode,
      'hc', it ->> 'hc', 'salt', it ->> 'salt');
  end if;
  if a.k >= jsonb_array_length(a.seq) then raise exception 'sequence_done' using errcode = 'P0001'; end if;
  it := a.seq -> a.k;
  update public.rated_attempts set state = 'active', k = a.k + 1, pending = true, shown_at = now(), limit_ms = (it ->> 'lim')::integer, last_seen = now()
    where id = a.id;
  return jsonb_build_object('k', a.k, 'src', it ->> 'src', 'sid', it ->> 'sid', 't', (it ->> 't')::real, 'limit_ms', (it ->> 'lim')::integer,
    'elapsed_ms', 0, 'again', false, 'n', jsonb_array_length(a.seq), 'mode', a.mode, 'hc', it ->> 'hc', 'salt', it ->> 'salt');
end $$;

create or replace function public.settle(p_user uuid, p_attempt uuid, p_k integer, p_claim text, p_ok boolean, p_grace_ms integer, p_lives integer, p_recv timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.rated_attempts; v_ms integer; v_kind text; it jsonb;
begin
  select * into a from public.rated_attempts where id = p_attempt and user_id = p_user for update;
  if not found then raise exception 'no_attempt' using errcode = 'P0001'; end if;
  if a.state not in ('committed', 'active') then raise exception 'attempt_over' using errcode = 'P0001'; end if;
  if not a.pending or p_k <> a.k - 1 then raise exception 'not_pending' using errcode = 'P0001'; end if;
  -- an answer is timed at the moment the game function received it (stamped before signing in, checking and judging),
  -- never later than now and never more than 30 s earlier, so checking time never counts against the player
  v_ms := floor(extract(epoch from (case when p_claim = 'answer' and p_recv is not null
    then least(now(), greatest(p_recv, now() - interval '30 seconds', a.shown_at)) else now() end) - a.shown_at) * 1000);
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
revoke all on function public.settle(uuid, uuid, integer, text, boolean, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.settle(uuid, uuid, integer, text, boolean, integer, integer, timestamptz) to service_role;
