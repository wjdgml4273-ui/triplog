-- Trip Log 추가 업데이트 (2026-12-02 오후): 숙소 여러 곳 (몇 박째에 묵는지)
-- Supabase > SQL Editor에 붙여 넣고 Run. 여러 번 실행해도 괜찮아요. 아무것도 지우지 않아요.
alter table public.stays add column if not exists night_from int;
alter table public.stays add column if not exists night_to int;
