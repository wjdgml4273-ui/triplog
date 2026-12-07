-- 로그인 없이 보는 '보기 전용 링크' (2026-12)
-- Supabase → SQL Editor에 붙여 넣고 Run 한 번. 여러 번 실행해도 괜찮아요.
-- 여행마다 share_token(무작위 긴 값)을 만들면, 그 값을 아는 사람만 shared_trip()으로 그 여행 하나를 읽을 수 있어요.
-- 기록(journal_entries)·서류(documents)는 넣지 않아요.

alter table public.trips add column if not exists share_token uuid unique;

create or replace function public.shared_trip(tok uuid)
returns json
language sql
security definer
set search_path = public
stable
as $$
  select json_build_object(
    'trip', row_to_json(t),
    'itinerary_items', coalesce((select json_agg(x order by x.day, x.sort) from itinerary_items x where x.trip_id = t.id), '[]'::json),
    'stays',           coalesce((select json_agg(x) from stays x where x.trip_id = t.id), '[]'::json),
    'flight_prices',   coalesce((select json_agg(x) from flight_prices x where x.trip_id = t.id), '[]'::json),
    'bookings',        coalesce((select json_agg(x) from bookings x where x.trip_id = t.id), '[]'::json),
    'budgets',         coalesce((select json_agg(x) from budgets x where x.trip_id = t.id), '[]'::json),
    'expenses',        coalesce((select json_agg(x) from expenses x where x.trip_id = t.id), '[]'::json),
    'tasks',           coalesce((select json_agg(x order by x.sort) from tasks x where x.trip_id = t.id), '[]'::json),
    'places',          coalesce((select json_agg(x) from places x where x.trip_id = t.id), '[]'::json),
    'date_options',    coalesce((select json_agg(x) from date_options x where x.trip_id = t.id), '[]'::json)
  )
  from trips t
  where tok is not null and t.share_token = tok;
$$;

revoke all on function public.shared_trip(uuid) from public;
grant execute on function public.shared_trip(uuid) to anon, authenticated;
