// 예약 확인 메일·e티켓 글에서 항공편 정보 찾기 (AI 없이 규칙으로)
//   편명(VJ975), 날짜, 출발·도착 시각, 공항 코드(실제 있는 공항만), 예약번호, 총액
// 항공사마다 양식이 달라서 못 찾는 칸은 비워 두고, 사용자가 확인·수정한다.
import { airportInfo } from './airports.js';

const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const pad = (n) => String(n).padStart(2, '0');
const NOT_AIRLINE = new Set(['KRW', 'USD', 'VND', 'PNR', 'NO', 'ID', 'PM', 'AM', 'TEL', 'FAX', 'ZIP']);

// 글 안의 날짜들 → [{iso, at}]
function findDates(text, yearHint) {
  const out = [];
  const add = (y, m, d, at) => {
    y = Number(y); m = Number(m); d = Number(d);
    if (y < 100) y += 2000;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2020 && y <= 2100) out.push({ iso: `${y}-${pad(m)}-${pad(d)}`, at });
  };
  for (const m of text.matchAll(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g)) add(m[1], m[2], m[3], m.index);
  for (const m of text.matchAll(/\b(\d{1,2})\s?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s?'?(\d{2,4})?\b/gi)) {
    add(m[3] || yearHint, MON[m[2].toUpperCase().slice(0, 3)], m[1], m.index);
  }
  for (const m of text.matchAll(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[a-z]*\.?\s(\d{1,2}),?\s(20\d{2})/gi)) add(m[3], MON[m[1].toUpperCase().slice(0, 3)], m[2], m.index);
  for (const m of text.matchAll(/(\d{1,2})월\s*(\d{1,2})일/g)) add(yearHint, m[1], m[2], m.index);
  return out.sort((a, b) => a.at - b.at);
}

// 편명 후보: 항공사 2글자 + 숫자 2~4개 (VJ975, KE 461, 7C2201)
function findFlights(text) {
  const out = [];
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{2,4})\b/g)) {
    const code = m[1];
    if (NOT_AIRLINE.has(code) || /^\d+$/.test(code)) continue;
    out.push({ no: `${code}${m[2]}`, at: m.index });
  }
  // 같은 편명이 여러 번 나오면 처음 것만
  const seen = new Set();
  return out.filter((f) => !seen.has(f.no) && seen.add(f.no));
}

export async function parseFlightText(raw, { yearHint = new Date().getFullYear() } = {}) {
  const text = String(raw || '').replace(/ /g, ' ');
  const T = text.toUpperCase();
  // 공항 코드: 3글자 대문자 중 실제 공항만
  const apHits = [];
  for (const m of T.matchAll(/\b([A-Z]{3})\b/g)) {
    if (NOT_AIRLINE.has(m[1])) continue;
    // 승객 이름(KIM/DAEJANG)처럼 / 옆에 붙은 글자는 공항이 아니다
    if (T[m.index + 3] === '/' || T[m.index - 1] === '/') continue;
    const lineStart = T.lastIndexOf('\n', m.index);
    if (/PASSENGER|NAME|탑승객|승객|성명/.test(T.slice(lineStart, m.index))) continue;
    if (await airportInfo(m[1])) apHits.push({ code: m[1], at: m.index });
  }
  const dates = findDates(text, yearHint);
  // 07:35 · 오후 6:50 · 6:50 PM 모두 24시간으로
  const times = [...text.matchAll(/(오전|오후|AM|PM|A\.M\.|P\.M\.)?\s?\b([01]?\d|2[0-3])\s?[:시]\s?([0-5]\d)\b\s?(AM|PM|A\.M\.|P\.M\.)?/gi)].map((m) => {
    let h = Number(m[2]);
    const ap = (m[1] || m[4] || '').toUpperCase();
    if (/오후|^P/.test(ap) && h < 12) h += 12;
    if (/오전|^A/.test(ap) && h === 12) h = 0;
    return { t: `${pad(h)}:${m[3]}`, at: m.index };
  });
  const flights = findFlights(T).filter((f) => {
    // 편명 근처(앞뒤 400자)에 공항이나 시각이 있어야 진짜 편명으로 본다
    return apHits.some((a) => Math.abs(a.at - f.at) < 400) || times.some((x) => Math.abs(x.at - f.at) < 400);
  });

  // 편마다: 편명 뒤 구간(다음 편명 전까지)에서 공항 2개, 날짜, 시각 2개
  const legs = flights.slice(0, 4).map((f, i) => {
    // 이 편의 구간: 편명부터 다음 편명 전까지. 모자라면 앞 편명 뒤 ~ 이 편명 사이도 본다
    const end = flights[i + 1]?.at ?? text.length;
    const prevAt = i ? flights[i - 1].at : -1;
    const after = (x) => x.at >= f.at && x.at < end;
    const before = (x) => x.at > prevAt && x.at < f.at && x.at >= f.at - 200;
    let aps = [...new Set(apHits.filter(after).map((a) => a.code))];
    if (aps.length < 2) aps = [...new Set([...apHits.filter(before), ...apHits.filter(after)].map((a) => a.code))];
    let ts = times.filter(after).map((x) => x.t);
    if (ts.length < 2) ts = [...times.filter(before), ...times.filter(after)].map((x) => x.t);
    // 날짜: 이 편명과 가장 가까운 날짜 (앞 편명 ~ 다음 편명 사이)
    const near = dates.filter((x) => x.at > prevAt && x.at < end).sort((a, b) => Math.abs(a.at - f.at) - Math.abs(b.at - f.at));
    const d = near[0] || dates.filter((x) => x.at < f.at).at(-1);
    return { no: f.no, from: aps[0] || null, to: aps[1] || null, date: d?.iso || null, dep: ts[0] || null, arr: ts[1] || null };
  }).filter((l) => l.from || l.dep || l.date);

  // 가는 편 = 한국 공항에서 출발하는 편 (없으면 날짜가 빠른 편)
  const kr = async (c) => (c ? (await airportInfo(c))?.country === 'KR' : false);
  let out = null, ret = null;
  for (const l of legs) if (!out && (await kr(l.from))) out = l;
  for (const l of legs) if (l !== out && !ret && (await kr(l.to))) ret = l;
  const sorted = legs.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  out ||= sorted[0] || null;
  ret ||= sorted.find((l) => l !== out) || null;

  const pnr = (text.match(/(?:예약\s*번호|예약번호|확인\s*번호|booking\s*(?:reference|ref\.?|code|no\.?)|reservation\s*(?:code|no\.?|number)|PNR|record\s*locator|confirmation\s*(?:code|no\.?|number))\s*[:#]?\s*([A-Z0-9]{5,8})\b/i) || [])[1] || null;
  const priceM = text.match(/(?:총\s*(?:결제\s*)?(?:금액|요금|액)|결제\s*금액|합계|total(?:\s*(?:price|amount|fare))?)\s*[:]?\s*(?:KRW|₩)?\s*([\d,]{4,})\s*(?:원|KRW)?/i);
  const total = priceM ? Number(priceM[1].replace(/,/g, '')) : null;
  const airline = (text.match(/(비엣젯|베트남항공|대한항공|아시아나|제주항공|진에어|티웨이|에어부산|에어서울|이스타|비엣젯항공|에어아시아|세부퍼시픽|필리핀항공|싱가포르항공|가루다|타이항공|캐세이|일본항공|전일본공수|피치|에어프레미아|Vietjet|Vietnam Airlines|Korean Air|Asiana|Jeju Air|Jin Air|T'way|Air Busan|AirAsia|Cebu Pacific|Garuda|Singapore Airlines|Thai Airways|Cathay Pacific)/i) || [])[1] || null;

  const CODES = { KE: '대한항공', OZ: '아시아나항공', '7C': '제주항공', LJ: '진에어', TW: '티웨이항공', BX: '에어부산', RS: '에어서울', ZE: '이스타항공', YP: '에어프레미아', VJ: '비엣젯항공', VN: '베트남항공', QH: '뱀부항공', '5J': '세부퍼시픽', PR: '필리핀항공', SQ: '싱가포르항공', GA: '가루다항공', QZ: '인도네시아 에어아시아', AK: '에어아시아', D7: '에어아시아X', TG: '타이항공', CX: '캐세이퍼시픽', JL: '일본항공', NH: '전일본공수', MM: '피치항공', CI: '중화항공', BR: '에바항공', MU: '중국동방항공', CZ: '중국남방항공', CA: '중국국제항공' };
  const airlineName = airline || CODES[(out?.no || '').slice(0, 2)] || null;
  return {
    found: !!(out || pnr),
    airline: airlineName,
    confirmation: pnr,
    total_krw: total,
    out: out ? { flight_no: out.no, from: out.from, to: out.to, date: out.date, depart: out.dep, arrive: out.arr } : null,
    ret: ret ? { flight_no: ret.no, from: ret.from, to: ret.to, date: ret.date, depart: ret.dep, arrive: ret.arr } : null,
  };
}

// e티켓 PDF → 글 (pdf.js, 필요할 때만 불러온다)
export async function pdfToText(file) {
  const pdfjs = await import('pdfjs-dist/build/pdf.min.mjs');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    // 줄 구분: y좌표가 바뀌면 줄바꿈
    let lastY = null, line = '';
    const lines = [];
    for (const it of tc.items) {
      const y = Math.round(it.transform?.[5] ?? 0);
      if (lastY !== null && Math.abs(y - lastY) > 2) { lines.push(line); line = ''; }
      line += (line && !line.endsWith(' ') ? ' ' : '') + it.str;
      lastY = y;
    }
    lines.push(line);
    pages.push(lines.join('\n'));
  }
  return pages.join('\n');
}

// 편명 + 날짜로 조회 (서버 /api/flight — 키가 없으면 null)
export async function lookupFlight(no, date) {
  const r = await fetch(`/api/flight?no=${encodeURIComponent(no)}&date=${encodeURIComponent(date)}`).catch(() => null);
  if (!r) throw new Error('인터넷 연결을 확인해 주세요.');
  if (r.status === 503) return { unavailable: true };
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '편명을 찾지 못했어요.');
  // 서버 함수가 없는 곳(로컬 미리보기 등)은 HTML이 와서 빈 값 → 꺼진 것으로 본다
  if (!j || !j.from) return (r.headers.get('content-type') || '').includes('json') ? Promise.reject(new Error(`${no} 편을 그날 찾지 못했어요. 날짜나 편명을 확인해 주세요.`)) : { unavailable: true };
  return j;
}

export const looksLikeFlightNo = (s) => /^\s*([A-Z][A-Z0-9]|[0-9][A-Z])\s?\d{2,4}\s*$/i.test(String(s));

// 숙소 예약 확인 메일(아고다·부킹닷컴·호텔스닷컴·에어비앤비·야놀자 등)에서
//   숙소 이름, 체크인·체크아웃 날짜, 예약번호, 총액 찾기
const STAY_WORD = /(hotel|resort|villa|villas|inn|hostel|suites?|lodge|residence|homestay|guest\s?house|bungalow|retreat|apartment|호텔|리조트|빌라|게스트하우스|호스텔|펜션|레지던스|풀빌라)/i;
const NOT_NAME = /(예약|확인|확정|감사|안내|booking|confirm|reservation|receipt|영수증|결제|요금|price|total|check|체크|guest|투숙객|객실|room type|날짜|date|주소|address|전화|phone|정책|policy|취소|cancel|이메일|email|http)/i;

export function parseStayText(raw, { yearHint = new Date().getFullYear() } = {}) {
  const text = String(raw || '').replace(/ /g, ' ');
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  // 이름: "숙소명: ○○" 같은 칸 → 없으면 호텔·리조트 단어가 든 짧은 줄
  let name = (text.match(/(?:숙소\s*(?:명|이름)|호텔\s*(?:명|이름)|숙박\s*시설|property(?:\s*name)?|hotel(?:\s*name)?|accommodation|listing)\s*[:：]\s*(.+)/i) || [])[1]?.trim() || null;
  if (!name) name = lines.find((l) => l.length <= 70 && STAY_WORD.test(l) && !NOT_NAME.test(l)) || null;
  if (name) name = name.replace(/\s*[|·•\-–]\s*(아고다|agoda|booking\.com|부킹닷컴|호텔스닷컴|hotels\.com|expedia|익스피디아|트립닷컴|trip\.com|에어비앤비|airbnb).*$/i, '').replace(/^\[.*?\]\s*/, '').trim() || null;

  const dates = findDates(text, yearHint);
  const near = (re) => {
    const m = re.exec(text);
    if (!m) return null;
    return dates.find((d) => d.at >= m.index && d.at - m.index < 80)?.iso || null;
  };
  let checkIn = near(/(체크\s*인|입실|check[\s-]?in|arrival|도착일)/i);
  let checkOut = near(/(체크\s*아웃|퇴실|check[\s-]?out|departure|출발일)/i);
  const uniq = [...new Set(dates.map((d) => d.iso))].sort();
  if (!checkIn && uniq.length >= 2) checkIn = uniq[0];
  if (!checkOut && uniq.length >= 2) checkOut = uniq.find((d) => d > (checkIn || '')) || null;
  if (checkIn && checkOut && checkOut <= checkIn) checkOut = null;

  const conf = (text.match(/(?:예약\s*번호|확인\s*번호|예약\s*코드|booking\s*(?:id|number|no\.?|reference|ref\.?|code)|confirmation\s*(?:number|no\.?|code|#)|reservation\s*(?:id|number|no\.?|code)|itinerary\s*(?:number|no\.?))\s*[:#]?\s*([A-Z0-9][A-Z0-9.\-]{4,19})/i) || [])[1]?.replace(/[.\-]+$/, '') || null;
  const priceM = text.match(/(?:총\s*(?:결제\s*)?(?:금액|요금|액)|결제\s*(?:금액|완료\s*금액)|최종\s*결제|합계|total(?:\s*(?:price|amount|charge|cost))?|amount\s*paid)\s*[:]?\s*(?:KRW|₩|원)?\s*([\d,]{4,})\s*(?:원|KRW)?/i);
  const total = priceM ? Number(priceM[1].replace(/,/g, '')) : null;
  const nights = checkIn && checkOut ? Math.round((new Date(checkOut) - new Date(checkIn)) / 864e5) : null;
  return { found: !!(name || (checkIn && checkOut)), name, checkIn, checkOut, nights, confirmation: conf, total_krw: total };
}

// 투어·입장권·보험·렌터카 예약 확인 메일(와그·클룩·KKday·마이리얼트립·트립닷컴·보험사 등)에서
//   종류, 상품 이름, 이용 날짜·시간, 예약번호, 결제 금액, 집결지 찾기 (규칙으로만, AI 없음)
const INS_WORD = /(보험|insurance|피보험자|보험\s*기간|보험료|증권\s*번호|policy\s*(?:no|number))/i;
const CAR_WORD = /(렌터카|렌트카|rent\s?a\s?car|car\s?rental|차량\s*대여|공항\s*(?:픽업|샌딩)\s*(?:차량|서비스)|airport\s*transfer)/i;
const TITLE_FIELD = /(?:상품\s*명|상품\s*이름|투어\s*명|티켓\s*명|activity(?:\s*name)?|product(?:\s*name)?|tour(?:\s*name)?|ticket(?:\s*name)?|보험\s*상품|플랜|plan\s*name|패키지\s*명|옵션\s*명|package)\s*[:：]\s*(.+)/i;
const USE_DATE = /(이용\s*일|사용\s*일|방문\s*일|투어\s*(?:날짜|일)|출발\s*일|예약\s*일자|선택\s*날짜|activity\s*date|date\s*of\s*(?:use|visit|activity)|travel\s*date|participation\s*date|tour\s*date|보험\s*기간|보장\s*기간|insurance\s*period|coverage\s*period|pick[\s-]?up\s*date|대여\s*일|인수\s*일)/i;
const TIME_NEAR = /(픽업\s*시간|집결\s*시간|미팅\s*시간|출발\s*시간|시작\s*시간|이용\s*시간|입장\s*시간|공연\s*시간|투어\s*시간|pick[\s-]?up\s*time|meeting\s*time|start\s*time|departure\s*time|session|시간)/i;
const PLACE_FIELD = /(?:집결\s*(?:지|장소)|미팅\s*(?:포인트|장소)|픽업\s*(?:장소|위치|호텔)|만나는\s*곳|장소|주소|meeting\s*point|pick[\s-]?up\s*(?:point|location|place)|location|venue|address)\s*[:：]\s*(.+)/i;
const PROVIDERS = [
  [/waug|와그/i, '와그'], [/klook|클룩/i, '클룩'], [/kkday|케이케이데이/i, 'KKday'], [/myrealtrip|마이리얼트립/i, '마이리얼트립'],
  [/trip\.com|트립닷컴/i, '트립닷컴'], [/getyourguide/i, 'GetYourGuide'], [/viator/i, 'Viator'], [/agoda|아고다/i, '아고다'],
  [/삼성화재/, '삼성화재'], [/db\s*손해보험|db손보/i, 'DB손해보험'], [/현대해상/, '현대해상'], [/kb\s*손해보험/i, 'KB손해보험'],
  [/메리츠/, '메리츠화재'], [/한화손해보험/, '한화손해보험'], [/캐롯/, '캐롯손해보험'], [/마이뱅크/, '마이뱅크'],
];
const NOT_TITLE = /(예약|확정|확인|감사|안내|booking|confirm|reservation|receipt|영수증|결제|금액|price|total|날짜|date|번호|number|이메일|email|http|고객|customer|안녕하세요|hello|dear)/i;

export function parseTourText(raw, { yearHint = new Date().getFullYear() } = {}) {
  const text = String(raw || '').replace(/\u00a0/g, ' ');
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const kind = INS_WORD.test(text) ? '보험' : CAR_WORD.test(text) ? '교통·렌터카' : '투어·입장권';
  const provider = PROVIDERS.find(([re]) => re.test(text))?.[1] || null;

  // 이름: "상품명: ○○" 칸 → 없으면 메일에서 길이가 적당하고 안내 문구가 아닌 첫 줄
  let title = (text.match(TITLE_FIELD) || [])[1]?.trim() || null;
  if (!title) {
    // 제목 줄에 붙는 '예약 확정' 같은 말은 떼고, '칸: 값' 모양 줄은 건너뛴다
    const clean = (l) => l.replace(/\b(booking|reservation|order)?\s*(confirmed|confirmation|is confirmed)\b|\bbooking\b|예약(?:이)?\s*(?:확정|완료)(?:되었습니다)?|가입\s*완료|확정되었습니다|안내/gi, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s\-–|·]+|[\s\-–|·]+$/g, '');
    title = lines.filter((l) => !/[:：]/.test(l)).map(clean).find((l) => l.length >= 4 && l.length <= 80 && !NOT_TITLE.test(l) && /[A-Za-z가-힣]/.test(l) && !/^[\d\s:./,-]+$/.test(l)
      && !PROVIDERS.some(([re]) => re.test(l) && l.replace(re, '').trim().length < 3)) || null;
  }
  if (title) title = title.replace(/\s{2,}/g, ' ').replace(/^\[.*?\]\s*/, '').slice(0, 80).trim() || null;
  if (!title && kind === '보험') title = '여행자 보험';

  // 날짜: 이용일 칸 근처 → 없으면 메일의 가장 늦은 날짜 (결제일보다 이용일이 보통 뒤라서)
  const dates = findDates(text, yearHint);
  let onDate = null, endDate = null;
  const m = USE_DATE.exec(text);
  if (m) {
    const after = dates.filter((d) => d.at >= m.index && d.at - m.index < 120);
    onDate = after[0]?.iso || null;
    if (kind === '보험' && after[1]) endDate = after[1].iso;
  }
  if (!onDate && dates.length) onDate = [...new Set(dates.map((d) => d.iso))].sort().slice(-1)[0];

  // 시간: '픽업 시간' 같은 말 근처의 HH:MM, 없으면 메일의 첫 HH:MM (보험은 시간 없음)
  let atTime = null;
  if (kind !== '보험') {
    const tm = TIME_NEAR.exec(text);
    const all = [...text.matchAll(/\b([01]?\d|2[0-3])\s*[:시]\s*([0-5]\d)\s*(분)?\s*(AM|PM|오전|오후)?/gi)].map((x) => {
      let h = Number(x[1]);
      const ap = (x[4] || '').toUpperCase();
      if ((ap === 'PM' || ap === '오후') && h < 12) h += 12;
      if ((ap === 'AM' || ap === '오전') && h === 12) h = 0;
      return { t: `${String(h).padStart(2, '0')}:${x[2]}`, at: x.index };
    });
    const pre = (i) => text.slice(Math.max(0, i - 6), i);
    const near = tm ? all.find((x) => x.at >= tm.index && x.at - tm.index < 60) : null;
    atTime = near?.t || all.find((x) => !/(결제|주문|발송|sent|paid)/i.test(text.slice(Math.max(0, x.at - 30), x.at)) && !/\d$/.test(pre(x.at)))?.t || null;
  }

  const conf = (text.match(/(?:예약\s*번호|주문\s*번호|예약\s*코드|확인\s*번호|증권\s*번호|가입\s*번호|바우처\s*번호|booking\s*(?:id|number|no\.?|reference|ref\.?|code)|order\s*(?:id|number|no\.?)|confirmation\s*(?:number|no\.?|code|#)|reservation\s*(?:id|number|no\.?|code)|voucher\s*(?:no\.?|number|code)|policy\s*(?:no\.?|number))\s*[:#]?\s*([A-Z0-9][A-Z0-9\-]{3,24})/i) || [])[1]?.replace(/-+$/, '') || null;

  // 금액: 원화가 있으면 원화, 없으면 동(VND)·달러는 그대로 적어 두고 원화 칸은 비워 둔다
  const krw = text.match(/(?:총\s*(?:결제\s*)?(?:금액|요금|액)|결제\s*(?:금액|완료\s*금액|하신\s*금액)|최종\s*결제|합계|보험료|total(?:\s*(?:price|amount|charge|paid))?|amount\s*paid|order\s*total)\s*[:]?\s*(?:KRW|₩|원)?\s*([\d,]{3,})\s*(?:원|KRW)/i)
    || text.match(/(?:KRW|₩)\s*([\d,]{3,})/) || text.match(/([\d,]{4,})\s*원/);
  const price = krw ? Number(krw[1].replace(/,/g, '')) : null;
  const foreign = price ? null : (text.match(/((?:VND|₫|USD|US\$|\$)\s*[\d,.]+|[\d,.]{4,}\s*(?:VND|₫|동|USD))/i) || [])[1] || null;

  const place = (text.match(PLACE_FIELD) || [])[1]?.trim().slice(0, 80) || null;
  const found = !!(title && (onDate || conf || price));
  return { found, kind, provider, title, onDate, endDate, atTime, confirmation: conf, price_krw: price, price_foreign: foreign, place };
}
