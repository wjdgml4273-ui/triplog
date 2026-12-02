-- Trip Log 업데이트 (2026-12): 출발 공항, 예약한 항공편의 편명·시각
-- Supabase > SQL Editor에 붙여 넣고 Run. 여러 번 실행해도 괜찮아요.
alter table public.trips add column if not exists origin_airport text;
alter table public.flight_prices add column if not exists from_airport text;
alter table public.flight_prices add column if not exists to_airport text;
alter table public.flight_prices add column if not exists confirmation text;
alter table public.flight_prices add column if not exists out_flight_no text;
alter table public.flight_prices add column if not exists out_depart_time text;
alter table public.flight_prices add column if not exists out_arrive_time text;
alter table public.flight_prices add column if not exists ret_flight_no text;
alter table public.flight_prices add column if not exists ret_depart_time text;
alter table public.flight_prices add column if not exists ret_arrive_time text;
alter table public.stays add column if not exists lat double precision;
alter table public.stays add column if not exists lng double precision;
-- 가고 싶은 곳(찜) 목록: 구글 장소 정보
alter table public.places add column if not exists place_type text;
alter table public.places add column if not exists g_rating numeric;
alter table public.places add column if not exists g_reviews int;
alter table public.places add column if not exists hours jsonb;

-- 예약 서류·여행 사진을 계정에 올리기 (파일 저장소)
alter table public.documents add column if not exists name text;
alter table public.documents add column if not exists mime text;
alter table public.documents add column if not exists size int;
alter table public.documents add column if not exists is_photo boolean not null default false;
alter table public.documents add column if not exists taken_on date;
alter table public.documents add column if not exists best boolean not null default false;

insert into storage.buckets (id, name, public) values ('trip-files', 'trip-files', false) on conflict (id) do nothing;
drop policy if exists "trip-files own read" on storage.objects;
drop policy if exists "trip-files own write" on storage.objects;
drop policy if exists "trip-files own update" on storage.objects;
drop policy if exists "trip-files own delete" on storage.objects;
create policy "trip-files own read" on storage.objects for select to authenticated
  using (bucket_id = 'trip-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "trip-files own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "trip-files own update" on storage.objects for update to authenticated
  using (bucket_id = 'trip-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "trip-files own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'trip-files' and (storage.foldername(name))[1] = auth.uid()::text);

-- 예약 모음 (항공·숙소·투어·보험·교통)
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  kind text not null,
  title text not null,
  status text not null default '예약함',
  price_krw int,
  confirmation text,
  on_date date,
  at_time text,
  place_name text,
  lat double precision,
  lng double precision,
  url text,
  memo text,
  ref text,                 -- flight:<id> / stay:<id> (항공권·숙소 화면과 연결)
  expense_id uuid           -- 결제 완료일 때 경비에 넣은 줄
);
alter table public.bookings enable row level security;
drop policy if exists bookings_read on public.bookings;
drop policy if exists bookings_write on public.bookings;
create policy bookings_read on public.bookings for select to authenticated using (public.can_read(owner_id, visibility));
create policy bookings_write on public.bookings for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.bookings to authenticated;

-- 숙소 여러 곳: 몇 박째부터 몇 박째까지 묵는지
alter table public.stays add column if not exists night_from int;
alter table public.stays add column if not exists night_to int;
