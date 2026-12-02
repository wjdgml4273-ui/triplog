-- Trip Log · 권한 주기 (Supabase SQL Editor에 붙여 넣고 Run)
-- 로그인한 사용자(authenticated)가 표를 읽고 쓸 수 있게 한다.
-- 누가 어떤 행을 볼 수 있는지는 schema.sql의 행 단위 보안(RLS)이 따로 지킨다.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.countries, public.destinations to anon;
grant execute on function public.can_read(uuid, text) to authenticated;
-- 앞으로 새로 만드는 표도 같은 권한을 갖게
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
