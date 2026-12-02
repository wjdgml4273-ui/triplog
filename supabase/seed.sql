-- 샘플 참고 데이터 (schema.sql 다음에 실행).
-- trips.destination_id 가 destinations 를 참조하므로, Supabase 모드에서 "이 일정으로 계획 시작"을 하려면
-- 해당 여행지 행이 있어야 한다. M1에서 자동 갱신 작업이 이 테이블들을 채우게 된다.
insert into public.countries (code, name, name_en, aliases, intro, facts) values
('VN','베트남','Vietnam','{vietnam,베트남,월남}','남북으로 길게 뻗은 나라라서 지역마다 우기가 달라요.','[{"label":"통화","value":"동 (VND)"},{"label":"시차","value":"한국보다 2시간 늦음"},{"label":"인천에서","value":"직항 4~6시간"},{"label":"입국","value":"무비자 45일"}]'),
('JP','일본','Japan','{japan,일본}','사계절이 뚜렷하고 비행이 짧아요.','[]'),
('TH','태국','Thailand','{thailand,태국}','11월부터 2월까지가 건기예요.','[]')
on conflict (code) do nothing;

insert into public.destinations (id, country, name, name_en, region, airport, good_months, lat, lng, popularity) values
('vn-pqc','VN','푸꾸옥','Phu Quoc','남부 섬','PQC','{11,12,1,2,3,4}',10.227,103.967,1),
('vn-dad','VN','다낭','Da Nang','중부','DAD','{2,3,4,5,6,7,8}',16.054,108.202,2),
('vn-cxr','VN','나트랑','Nha Trang','중남부','CXR','{1,2,3,4,5,6,7,8}',12.238,109.196,3),
('vn-han','VN','하노이','Hanoi','북부','HAN','{3,4,10,11}',21.028,105.854,4),
('vn-sgn','VN','호치민','Ho Chi Minh City','남부','SGN','{12,1,2,3,4}',10.776,106.701,5),
('jp-fuk','JP','후쿠오카','Fukuoka','규슈','FUK','{3,4,5,10,11}',33.59,130.401,1),
('jp-oka','JP','오키나와','Okinawa','남부 섬','OKA','{4,5,6,10,11}',26.212,127.681,2),
('th-bkk','TH','방콕','Bangkok','중부','BKK','{11,12,1,2}',13.756,100.502,1)
on conflict (id) do nothing;
