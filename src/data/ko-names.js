// 한국 여행자들이 실제로 부르는 지명. 번역기에 보내기 전에 먼저 바꿔 둔다 (Canggu → 짱구).
// 긴 이름부터 바꾸도록 정렬해서 쓴다.
export const KO_NAMES = {
  // 발리
  Bali: '발리', Canggu: '짱구', Seminyak: '스미냑', Kuta: '꾸따', Legian: '르기안', Ubud: '우붓', Uluwatu: '울루와뚜',
  Jimbaran: '짐바란', Sanur: '사누르', 'Nusa Dua': '누사두아', 'Nusa Penida': '누사페니다', 'Nusa Lembongan': '누사렘봉안',
  'Nusa Ceningan': '누사체닝안', Kelingking: '껠링킹', 'Tanah Lot': '따나롯', Tegallalang: '뜨갈랄랑', Tegalalang: '뜨갈랄랑',
  'Monkey Forest': '몽키 포레스트', Kintamani: '낀따마니', Batur: '바뚜르', Lempuyang: '렘뿌양', Besakih: '브사끼',
  Bedugul: '브두굴', Bratan: '브라딴', Gangga: '강가',
  Amed: '아메드', Lovina: '로비나', Munduk: '문둑', Sidemen: '시드멘', Pererenan: '쁘레레난', Berawa: '브라와',
  Bingin: '빙인', Balangan: '발랑안', Melasti: '멜라스띠',
  Pandawa: '빤다와', Dreamland: '드림랜드', Suluban: '술루반', Kubu: '꾸부', Atuh: '아뚜',
  Tukad: '뚜깟', Cepung: '츠뿡', Tibumana: '띠부마나', Kanto: '깐또', Lampo: '람뽀',
  Sekumpul: '스꿈뿔', Gitgit: '깃깃', Wanagiri: '와나기리', Handara: '한다라', Gianyar: '기안야르', Denpasar: '덴파사르',
  Sawah: '사와', Kecak: '께짝', Garuda: '가루다', Wisnu: '위스누', Kencana: '끈짜나',
  Campuhan: '짬뿌한', Jatiluwih: '자띠루위',
  'Sacred Monkey Forest Sanctuary': '몽키 포레스트 (원숭이 사원)', 'Batu Bolong': '바뚜볼롱', 'Echo Beach': '에코 비치',
  'Crystal Bay': '크리스탈 베이', 'Diamond Beach': '다이아몬드 비치', 'Broken Beach': '브로큰 비치', 'Padang Padang': '빠당빠당',
  'Ulun Danu': '울룬 다누', 'Ngurah Rai': '응우라이', 'Goa Gajah': '고아 가자', 'Tirta Empul': '띠르따 엠뿔', 'Kata Beach': '까따 비치',
  // 베트남
  'Phu Quoc': '푸꾸옥', 'Da Nang': '다낭', Danang: '다낭', 'Hoi An': '호이안', 'Nha Trang': '나트랑', 'Ha Long': '하롱',
  Halong: '하롱', 'Ho Chi Minh': '호찌민', Hanoi: '하노이', 'Da Lat': '달랏', Dalat: '달랏', 'Mui Ne': '무이네', Sapa: '사파',
  'Ba Na': '바나', 'My Khe': '미케', 'Sao Beach': '사오 비치', 'Ong Lang': '옹랑', 'Duong Dong': '즈엉동', 'Hon Thom': '혼똠',
  'Vinpearl': '빈펄', 'Grand World': '그랜드 월드',
  // 태국·필리핀·말레이시아 등
  Phuket: '푸껫', Patong: '빠똥', Karon: '까론', Krabi: '끄라비', 'Ao Nang': '아오낭', 'Phi Phi': '피피',
  Pattaya: '파타야', 'Chiang Mai': '치앙마이', 'Chiang Rai': '치앙라이', 'Koh Samui': '코사무이', Bangkok: '방콕',
  Cebu: '세부', Boracay: '보라카이', Bohol: '보홀', 'Mactan': '막탄', Palawan: '팔라완', 'El Nido': '엘니도',
  'Kota Kinabalu': '코타키나발루', Langkawi: '랑카위', Penang: '페낭', Saipan: '사이판', Guam: '괌', Tumon: '투몬',
};
const keys = Object.keys(KO_NAMES).sort((a, b) => b.length - a.length);
const re = new RegExp(`\\b(${keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi');
const lower = Object.fromEntries(keys.map((k) => [k.toLowerCase(), KO_NAMES[k]]));
export const koNames = (s) => String(s).replace(re, (m) => lower[m.toLowerCase()] || m);
