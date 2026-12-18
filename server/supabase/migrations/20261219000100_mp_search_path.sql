-- mp-1 follow-up (security advisor 0011): pin search_path on the two pure helper functions.
alter function public.mp_us(timestamptz) set search_path = public, pg_temp;
alter function public.mp_end_lim(double precision, integer, jsonb) set search_path = public, pg_temp;
