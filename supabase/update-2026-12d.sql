-- 보기 전용 링크로 보이는 범위 줄이기 (2026-12-21)
-- Supabase → SQL Editor에 붙여 넣고 Run 한 번. 여러 번 실행해도 괜찮아요.
-- 링크로는 일정·숙소 이름과 위치·항공편 시각·찜한 곳만 보여요.
-- 비상 정보(혈액형·약·보험 번호), 예약번호, 가격, 예산·경비, 예약 모음, 할 일, 시기 후보는 보내지 않아요.

create or replace function public.shared_trip(tok uuid)
returns json
language sql
security definer
set search_path = public
stable
as $$
  select json_build_object(
    'trip', to_jsonb(t) - 'emergency' - 'share_token',
    'itinerary_items', coalesce((
      select json_agg(
        (to_jsonb(x) - 'owner_id')
        || jsonb_build_object('note', nullif(regexp_replace(coalesce(x.note, ''), '(\s*·\s*)?예약번호\s*[^·]*', '', 'g'), ''))
        order by x.day, x.sort)
      from itinerary_items x where x.trip_id = t.id), '[]'::json),
    'stays', coalesce((select json_agg(to_jsonb(x) - 'owner_id' - 'price_krw') from stays x where x.trip_id = t.id), '[]'::json),
    'flight_prices', coalesce((select json_agg(to_jsonb(x) - 'owner_id' - 'confirmation' - 'memo' - 'price_krw' - 'url')
      from flight_prices x where x.trip_id = t.id and x.booked), '[]'::json),
    'places', coalesce((select json_agg(to_jsonb(x) - 'owner_id') from places x where x.trip_id = t.id), '[]'::json),
    'bookings', '[]'::json,
    'budgets', '[]'::json,
    'expenses', '[]'::json,
    'tasks', '[]'::json,
    'date_options', '[]'::json
  )
  from trips t
  where tok is not null and t.share_token = tok;
$$;

revoke all on function public.shared_trip(uuid) from public;
grant execute on function public.shared_trip(uuid) to anon, authenticated;
