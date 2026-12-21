// 예약할 것 찾기: 일정에 들어간 장소를 보고 '미리 예약해야 하는 것'을 골라
//   예약 모음과 맞춰 본다 (예약함 / 아직 / 필요 없음).
//   항공·숙소는 각 탭에서 따로 다루므로 여기선 그 밖의 예약만 본다.
//   가격·예약처는 조사해 둔 값(2026년 12월 기준)이라 바뀔 수 있다 — 화면에 그렇게 적는다.

// 규칙 하나 = 예약이 필요한 것 한 종류
//   match: 일정 장소 이름(또는 메모)에서 찾을 말
//   booked: 예약 이름에서 찾을 말 (없으면 match로)
//   always: 일정과 상관없이 해외여행이면 항상 (보험·데이터)
//   where: 가장 싸고 관리하기 쉬운 예약 방법, price: 대략 금액, tip: 알아 둘 점
export const NEED_RULES = [
  {
    key: 'vin-combo', label: '빈원더스 + 빈펄 사파리 입장권', kind: '투어·입장권',
    match: /(vin\s?wonders|빈\s?원더스|vinpearl\s?safari|빈펄\s?사파리|safari\s?phu\s?quoc|사파리)/i,
    booked: /(vin\s?wonders|빈\s?원더스|safari|사파리)/i,
    where: '둘 다 가면 빈원더스 공식 사이트의 2일 콤보(빈원더스+사파리)가 따로 사는 것보다 싸요. 하나만 가면 클룩·와그 같은 예약 앱이 공식가보다 조금 싸고 QR로 바로 들어가요.',
    price: '콤보 1인 약 1,700,000동(약 8.7만 원) · 빈원더스만 약 1,050,000동 · 사파리만 약 850,000~950,000동',
    tip: '날짜 지정 티켓이 많아요. 키 100~140cm 아이는 할인, 100cm 미만은 무료인 곳이 많아요.',
    q: 'VinWonders Vinpearl Safari Phu Quoc combo ticket',
  },
  {
    key: 'hopping', label: '호핑 투어 (섬 투어)', kind: '투어·입장권',
    match: /(hopping|호핑|island\s?tour|섬\s?투어|snorkel|스노클)/i,
    where: '예약 앱(와그·클룩·KKday)에서 픽업 포함 상품을 고르면 가장 편해요. 전날 오후까지 무료 취소되는 상품을 고르면 날씨가 나빠도 걱정이 적어요.',
    price: '1인 약 6만~9만 원 (픽업·점심·스노클 장비 포함 상품 기준)',
    tip: '케이블카 포함 여부, 픽업 지역(즈엉동·안터이 등)을 꼭 보세요.',
    q: 'Phu Quoc island hopping tour pickup',
  },
  {
    key: 'cable', label: '혼똔섬 케이블카 (선월드)', kind: '투어·입장권',
    match: /(hon\s?thom|혼\s?똔|sun\s?world|선\s?월드|cable\s?car|케이블카|aquatopia|아쿠아토피아)/i,
    where: '호핑 투어에 케이블카가 들어 있는 상품이 많아요. 따로 가면 예약 앱의 날짜 지정 티켓이 현장보다 편해요.',
    price: '상품마다 달라요 — 예약 앱에서 날짜를 넣고 확인해 주세요',
    tip: '케이블카는 바람이 세면 멈출 수 있어요.',
    q: 'Sun World Hon Thom cable car ticket',
  },
  {
    key: 'kiss', label: '키스 오브 더 씨 (불꽃·물 쇼)', kind: '투어·입장권',
    match: /(kiss\s?of\s?the\s?sea|키스\s?오브\s?더\s?씨|키스오브더씨)/i,
    where: '좌석이 정해지는 쇼라 미리 예약해 두면 좋은 자리를 고를 수 있어요. 공식 사이트나 예약 앱 모두 돼요.',
    price: '1인 약 950,000동(약 4.9만 원)부터, 좌석에 따라 더 비싸요',
    tip: '쇼는 저녁에 한 번이라 시간을 꼭 맞춰 두세요.',
    q: 'Kiss of the Sea Phu Quoc ticket',
  },
  {
    key: 'show', label: '공연 (그랜드월드 쇼 등)', kind: '투어·입장권',
    match: /(quintessence|퀸테센스|tinh\s?hoa|띤호아|공연|\bshow\b|쇼(?=$|[\s)·,]))/i, exclude: /(kiss|키스)/i,
    where: '현장 구매도 되지만, 주말·연휴엔 예약 앱에서 미리 사 두면 줄을 안 서요.',
    price: '1인 약 300,000~450,000동(약 1.5만~2.3만 원)',
    tip: '공연 시작 시간이 하루 한두 번이라 일정 시간과 맞는지 확인해 주세요.',
    q: 'Phu Quoc show ticket',
  },
  {
    key: 'spa', label: '마사지·스파', kind: '투어·입장권', optional: true,
    match: /(\bspa\b|스파|massage|마사지)/i,
    where: '예약 앱의 쿠폰가가 현장가보다 싼 경우가 많아요. 저녁 늦게 가려면 마지막 시작 시간을 꼭 보고 예약해 두세요.',
    price: '60~90분 1인 약 2만~4만 원 (가게·코스마다 다름)',
    tip: '마지막 날 체크아웃 뒤라면 짐 보관·샤워되는 곳으로 고르세요.',
    q: 'Phu Quoc spa massage booking',
  },
  {
    key: 'insurance', label: '여행자 보험', kind: '보험', always: true,
    match: /$^/, booked: /(보험|insurance)/i,
    where: '보험사 앱·사이트에서 직접 가입(다이렉트)이 가장 싸고, 가족은 한 번에 같이 가입할 수 있어요. 출국 전날까지 가입해야 해요.',
    price: '1인 약 5,000~25,000원 (4~5일, 보장 범위에 따라)',
    tip: '휴대품 보상, 항공기 지연 보상이 있는지 보세요.',
    q: '해외여행자보험 다이렉트',
  },
  {
    key: 'data', label: '데이터 (eSIM·유심)', kind: '기타', always: true,
    match: /$^/, booked: /(esim|e-sim|유심|usim|sim\b|로밍|데이터)/i,
    where: '휴대폰이 eSIM을 지원하면 eSIM이 가장 싸고 공항에서 줄 설 일이 없어요. 출국 전에 설치만 해 두세요.',
    price: '5일 하루 1GB 기준 약 3천~1만 원',
    tip: '아이폰 XS 이후·최신 갤럭시는 대부분 eSIM이 돼요.',
    q: 'Vietnam eSIM 5 days',
  },
];

const textOf = (s) => [s.title, s.note].filter(Boolean).join(' ');

// 예약 이름이 어떤 규칙에 해당하는지 (자동으로 일정과 짝지을 때 씀)
export function needKeyOf(text) {
  const t = String(text || '');
  const r = NEED_RULES.find((x) => (x.booked || x.match).test(t) && !(x.exclude && x.exclude.test(t)));
  return r?.key || null;
}

// 일정 + 예약 → 예약할 것 목록
//   items: 일정 줄들, bookings: 예약 모음, skipped: '필요 없어요'로 뺀 key들
export function bookingNeeds({ items = [], bookings = [], trip = {}, skipped = [] }) {
  const stops = items.filter((i) => i.kind === 'stop');
  const live = bookings.filter((b) => b.status !== '취소');
  const out = [];
  for (const r of NEED_RULES) {
    const hits = stops.filter((s) => r.match.test(textOf(s)) && !(r.exclude && r.exclude.test(textOf(s))));
    if (!hits.length && !r.always) continue;
    // 같은 장소가 여러 날이면 첫날 기준
    const first = hits.slice().sort((a, b) => (a.day - b.day) || String(a.start_time || '').localeCompare(String(b.start_time || '')))[0];
    const re = r.booked || r.match;
    const done = live.filter((b) => (re.test(`${b.title} ${b.place_name || ''}`) && !(r.exclude && r.exclude.test(b.title))) || (r.always && b.kind === r.kind && r.kind === '보험'));
    out.push({
      ...r,
      day: first?.day || null,
      date: first && trip.start_date ? addDaysIso(trip.start_date, first.day - 1) : null,
      time: first?.start_time || null,
      stops: hits.map((s) => ({ day: s.day, time: s.start_time, title: s.title })),
      bookings: done,
      state: done.length ? 'done' : skipped.includes(r.key) ? 'skip' : 'todo',
    });
  }
  return out;
}

function addDaysIso(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 예약처 찾기 링크 (검색 결과로 연다 — 상품 주소는 자주 바뀐다)
export function needLinks(r) {
  const q = encodeURIComponent(r.q || r.label);
  if (r.kind === '보험') return [{ name: '보험 비교 검색', url: `https://search.naver.com/search.naver?query=${q}` }];
  return [
    { name: '클룩', url: `https://www.google.com/search?q=${encodeURIComponent(`klook ${r.q}`)}` },
    { name: '와그', url: `https://www.google.com/search?q=${encodeURIComponent(`waug ${r.q}`)}` },
    { name: '네이버', url: `https://search.naver.com/search.naver?query=${q}` },
  ];
}

// '필요 없어요' 표시는 이 기기에만 둔다 (여행마다)
const SKIP_KEY = (tripId) => `triplog:need-skip:${tripId}`;
export const getSkipped = (tripId) => { try { return JSON.parse(localStorage.getItem(SKIP_KEY(tripId)) || '[]'); } catch { return []; } };
export function setSkipped(tripId, key, on) {
  const s = new Set(getSkipped(tripId));
  if (on) s.add(key); else s.delete(key);
  try { localStorage.setItem(SKIP_KEY(tripId), JSON.stringify([...s])); } catch { /* 저장 공간 없음 */ }
}
