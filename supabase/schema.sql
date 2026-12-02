-- =====================================================================
-- Trip Log · Supabase 스키마 (M0)
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여 넣고 Run.
-- 여러 번 실행해도 안전하게 if not exists / or replace 로 작성했다.
--
-- 원칙: 모든 사용자 데이터 테이블에 공통 칸 4개
--   id          고유번호
--   owner_id    작성자 (로그인한 사람으로 자동 입력)
--   visibility  공개 범위 ('private' 나만 / 'family' 가족)  ← 가족 앱 확장 대비
--   created_at  작성일
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 구성원 (지금은 나 1명. 가족 확장 때 family_id 로 묶는다)
-- ---------------------------------------------------------------------
create table if not exists public.members (
  id          uuid primary key references auth.users(id) on delete cascade,
  owner_id    uuid not null default auth.uid(),
  visibility  text not null default 'family' check (visibility in ('private','family')),
  created_at  timestamptz not null default now(),
  display_name text,
  role        text not null default 'owner',
  avatar_url  text,
  family_id   uuid
);

-- 처음 로그인하면 members 에 자동으로 한 줄 추가
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.members (id, owner_id, display_name, avatar_url)
  values (new.id, new.id,
          coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
          new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 읽기 권한: 내 것이거나, 가족 공개이고 같은 가족인 경우
create or replace function public.can_read(row_owner uuid, row_visibility text) returns boolean
language sql stable security definer set search_path = public as $$
  select row_owner = auth.uid()
      or (row_visibility = 'family' and exists (
            select 1 from public.members me, public.members them
            where me.id = auth.uid() and them.id = row_owner
              and me.family_id is not null and me.family_id = them.family_id));
$$;

-- ---------------------------------------------------------------------
-- 외부 API 캐시 (나라·여행지). 누구나 읽고, 쓰기는 서버(서비스 키)만.
-- 공용 데이터라 owner_id 대신 updated_at 으로 갱신 시점을 관리한다.
-- ---------------------------------------------------------------------
create table if not exists public.countries (
  code        text primary key,               -- 'VN'
  name        text not null,
  name_en     text,
  aliases     text[] default '{}',
  intro       text,
  facts       jsonb default '[]',             -- [{label, value}]
  climate     jsonb,                          -- 월별 기온·강수량
  image_url   text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.destinations (
  id          text primary key,               -- 'vn-pqc'
  country     text not null references public.countries(code) on delete cascade,
  name        text not null,
  name_en     text,
  region      text,
  airport     text,
  line        text,
  intro       text,
  good_months int[] default '{}',
  lat         double precision,
  lng         double precision,
  popularity  int,
  image_url   text,
  plan        jsonb,                          -- 추천 일정 (days[].items[])
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 사용자 데이터 (공통 칸 4개 + 각자 칸)
-- ---------------------------------------------------------------------
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  title text not null,
  destination_id text,                        -- 샘플·DB 여행지 id 또는 위키보이지 id (wv-…)
  destination jsonb,                          -- 여행지 정보 사본 (이름·공항·좌표 등)
  status text not null default 'explore' check (status in ('explore','plan','booked','done')),
  start_date date,
  end_date date,
  nights int,
  travelers int not null default 1
);

create table if not exists public.date_options (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  nights int,
  weather jsonb,
  leave_days numeric,                         -- 연차 소진
  is_peak boolean,
  price_krw int,                              -- 확인한 항공권 최저가 (1인)
  price_checked_at timestamptz,
  memo text
);


create table if not exists public.flight_prices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  depart_date date,
  return_date date,
  airline text,
  price_krw int,                              -- 1인 왕복 가격
  checked_at timestamptz not null default now(),
  url text,
  booked boolean not null default false,      -- 예약한 항공권
  memo text
);

create table if not exists public.stays (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null,
  price_krw int,                              -- 1박 가격
  area text,                                  -- 지역 (롱비치, 북부 등)
  location text,
  lat double precision,
  lng double precision,
  pros text,
  cons text,
  url text,
  photo_url text,
  picked boolean not null default false
);

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid references public.trips(id) on delete cascade,
  name text not null,
  category text,                              -- 관광/식사/숙소/이동
  lat double precision,
  lng double precision,
  google_place_id text,
  memo text,
  url text,
  photo_url text,
  rating int check (rating between 1 and 5),
  revisit boolean
);

create table if not exists public.itinerary_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  day int not null,
  sort int not null default 0,
  kind text not null default 'stop' check (kind in ('stop','leg')),
  start_time text,                            -- '09:30'
  place_id uuid references public.places(id) on delete set null,
  title text,
  category text,
  note text,
  lat double precision,
  lng double precision,
  travel_mode text,                           -- driving/walking/transit/boat
  travel_minutes int,
  travel_km numeric,
  rain_alt text,                              -- 비 오는 날 대안
  url text,                                   -- 장소 링크 (구글 지도·맛집 글 등)
  route_polyline text,                        -- 구글 경로 모양 (이동 구간)
  travel_estimated boolean not null default true  -- 이동 시간이 어림값인지
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  kind text not null,                         -- flight/stay/insurance/tour/etc
  title text,
  file_path text                              -- Storage 경로 (M4)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  content text not null,
  due_offset int,                             -- 출발 기준 D-n (예: -7)
  done boolean not null default false,
  is_packing boolean not null default false,  -- 체크리스트(준비물) 여부
  sort int not null default 0
);

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  category text not null,
  amount_krw int not null default 0
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  spent_on date not null default current_date,
  category text,
  amount numeric not null,
  currency text not null default 'KRW',
  amount_krw int,
  memo text
);

create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  trip_id uuid references public.trips(id) on delete cascade,  -- 비우면 가족 일기로 확장
  entry_date date not null default current_date,
  body text,
  photo_paths text[] default '{}'
);

-- 저장한 여행지 (도시 화면의 책갈피)
create table if not exists public.saved_places (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','family')),
  created_at timestamptz not null default now(),
  destination_id text,
  unique (owner_id, destination_id)
);

-- ---------------------------------------------------------------------
-- 나중에 추가된 칸 (예전 버전 스키마를 이미 실행했던 DB를 최신으로 맞춤)
-- 모든 테이블을 만든 다음에 실행되어야 해서 여기에 둔다
-- ---------------------------------------------------------------------
-- 예약 모음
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

alter table public.trips drop constraint if exists trips_destination_id_fkey;
alter table public.saved_places drop constraint if exists saved_places_destination_id_fkey;
alter table public.trips add column if not exists nights int;
alter table public.trips add column if not exists destination jsonb;
alter table public.trips add column if not exists airport text;
alter table public.trips add column if not exists emergency jsonb;
alter table public.trips add column if not exists prep_seeded boolean not null default false;
alter table public.date_options add column if not exists nights int;
alter table public.date_options add column if not exists price_krw int;
alter table public.date_options add column if not exists price_checked_at timestamptz;
alter table public.itinerary_items add column if not exists url text;
alter table public.itinerary_items add column if not exists route_polyline text;
alter table public.itinerary_items add column if not exists travel_estimated boolean not null default true;
alter table public.flight_prices add column if not exists booked boolean not null default false;
alter table public.flight_prices add column if not exists memo text;
alter table public.stays add column if not exists area text;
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
alter table public.places add column if not exists place_type text;
alter table public.places add column if not exists g_rating numeric;
alter table public.places add column if not exists g_reviews int;
alter table public.places add column if not exists hours jsonb;
alter table public.stays add column if not exists night_from int;
alter table public.stays add column if not exists night_to int;
alter table public.documents add column if not exists name text;
alter table public.documents add column if not exists mime text;
alter table public.documents add column if not exists size int;
alter table public.documents add column if not exists is_photo boolean not null default false;
alter table public.documents add column if not exists taken_on date;
alter table public.documents add column if not exists best boolean not null default false;
-- 여행 사진은 지금 이 기기(IndexedDB)에 저장. 여러 기기에서 보려면 이후 Supabase Storage를 쓸 예정.

-- 자주 찾는 칸에 색인
create index if not exists trips_owner_idx on public.trips(owner_id);
create index if not exists items_trip_idx on public.itinerary_items(trip_id, day, sort);
create index if not exists tasks_trip_idx on public.tasks(trip_id);
create index if not exists stays_trip_idx on public.stays(trip_id);
create index if not exists expenses_trip_idx on public.expenses(trip_id);

-- ---------------------------------------------------------------------
-- 행 단위 보안(RLS): 남의 데이터는 보이지도, 고쳐지지도 않게
-- ---------------------------------------------------------------------
alter table public.countries enable row level security;
alter table public.destinations enable row level security;
drop policy if exists "cache read" on public.countries;
create policy "cache read" on public.countries for select to authenticated, anon using (true);
drop policy if exists "cache read" on public.destinations;
create policy "cache read" on public.destinations for select to authenticated, anon using (true);

alter table public.members enable row level security;
drop policy if exists "members read" on public.members;
create policy "members read" on public.members for select to authenticated using (public.can_read(id, visibility));
drop policy if exists "members update self" on public.members;
create policy "members update self" on public.members for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['trips','date_options','flight_prices','stays','places','itinerary_items',
                           'documents','tasks','budgets','expenses','journal_entries','saved_places','bookings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('create policy "read" on public.%I for select to authenticated using (public.can_read(owner_id, visibility))', t);
    execute format('drop policy if exists "insert own" on public.%I', t);
    execute format('create policy "insert own" on public.%I for insert to authenticated with check (owner_id = auth.uid())', t);
    execute format('drop policy if exists "update own" on public.%I', t);
    execute format('create policy "update own" on public.%I for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t);
    execute format('drop policy if exists "delete own" on public.%I', t);
    execute format('create policy "delete own" on public.%I for delete to authenticated using (owner_id = auth.uid())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 권한: 로그인한 사용자가 표를 읽고 쓸 수 있게 (행별 보안은 위 RLS가 지킴)
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.countries, public.destinations to anon;
grant execute on function public.can_read(uuid, text) to authenticated;
-- 앞으로 새로 만드는 표도 같은 권한을 갖게
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

-- 예약 서류·여행 사진 파일 저장소 (내 폴더만)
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
