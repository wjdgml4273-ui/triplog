// 출발 공항 (한국).
//   1) 예약한 항공권에 적힌 출발 공항이 있으면 그게 정답
//   2) 없으면 여행에 저장된 출발 공항
//   3) 없으면 이 기기의 '내 출발 공항' (설정 또는 위치로 추정)
//   4) 아무것도 없으면 인천
import { haversineKm } from './routes.js';

export const HOME_AIRPORTS = [
  { code: 'SEL', name: '서울 (인천·김포)', short: '인천', iata: 'ICN', naver: 'ICN', sky: 'sela', lat: 37.46, lng: 126.44, city: { lat: 37.56, lng: 126.98 } },
  { code: 'PUS', name: '부산 김해', short: '김해', iata: 'PUS', naver: 'PUS', sky: 'pus', lat: 35.18, lng: 128.94, city: { lat: 35.18, lng: 128.94 } },
  { code: 'TAE', name: '대구', short: '대구', iata: 'TAE', naver: 'TAE', sky: 'tae', lat: 35.9, lng: 128.66, city: { lat: 35.87, lng: 128.6 }, radius: 45 },
  { code: 'CJJ', name: '청주', short: '청주', iata: 'CJJ', naver: 'CJJ', sky: 'cjj', lat: 36.72, lng: 127.5, city: { lat: 36.64, lng: 127.49 }, radius: 50 },
  { code: 'MWX', name: '무안 (광주·전남)', short: '무안', iata: 'MWX', naver: 'MWX', sky: 'mwx', lat: 34.99, lng: 126.38, city: { lat: 35.1, lng: 126.6 }, radius: 90 },
  { code: 'CJU', name: '제주', short: '제주', iata: 'CJU', naver: 'CJU', sky: 'cju', lat: 33.51, lng: 126.49, city: { lat: 33.5, lng: 126.53 }, radius: 120 },
];
const BY_IATA = { ICN: 'SEL', GMP: 'SEL', SEL: 'SEL' };
export const airportInfo = (code) => {
  const c = String(code || '').toUpperCase();
  return HOME_AIRPORTS.find((a) => a.code === (BY_IATA[c] || c)) || null;
};

const KEY = 'triplog:home-airport:v1';

export function getHomeAirport() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}
export function setHomeAirport(code, source = 'manual') {
  const v = { code, source, at: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(v));
  return v;
}

// 좌표 → 가장 알맞은 출발 공항.
// 대구·청주·무안·제주는 그 지역 안일 때만, 나머지는 서울(수도권·강원·충청)과 부산(경상) 중 가까운 쪽.
export function guessFromPosition(lat, lng) {
  const p = { lat, lng };
  for (const a of HOME_AIRPORTS.filter((x) => x.radius)) {
    if (haversineKm(p, a.city) <= a.radius) return a.code;
  }
  const seoul = haversineKm(p, HOME_AIRPORTS[0].city);
  const busan = haversineKm(p, HOME_AIRPORTS[1].city);
  return busan < seoul ? 'PUS' : 'SEL';
}

// 브라우저 위치로 추정해 저장 (버튼을 눌렀을 때만 위치 권한을 묻는다)
export function detectHomeAirport() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('이 브라우저는 위치를 알려 주지 않아요.'));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(setHomeAirport(guessFromPosition(pos.coords.latitude, pos.coords.longitude), 'gps')),
      (err) => reject(new Error(err.code === 1 ? '위치 권한이 꺼져 있어요. 목록에서 직접 골라 주세요.' : '위치를 못 찾았어요. 목록에서 직접 골라 주세요.')),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 7 * 86400000 },
    );
  });
}

// 이 여행의 출발 공항: { code(SEL 등), iata(실제 코드), label, basis }
export function originFor(trip, flights = []) {
  const booked = flights.find((f) => f.booked && f.from_airport);
  if (booked) {
    const a = airportInfo(booked.from_airport);
    return { ...(a || {}), iata: booked.from_airport.toUpperCase(), label: a ? a.short : booked.from_airport.toUpperCase(), basis: '예약한 항공권', fixed: true };
  }
  const code = trip?.origin_airport || getHomeAirport()?.code;
  const a = airportInfo(code) || HOME_AIRPORTS[0];
  const basis = trip?.origin_airport ? '이 여행에 정한 공항' : getHomeAirport() ? (getHomeAirport().source === 'gps' ? '내 위치로 추정' : '설정한 공항') : '기본값';
  return { ...a, label: a.short, basis, fixed: false, unset: !code };
}

// 날짜가 채워진 항공권 검색 링크
export function flightSearchLinks(origin, dest, start, back, people) {
  const ymd = (s) => s.replaceAll('-', '');
  const o = origin || HOME_AIRPORTS[0];
  const d = String(dest).toUpperCase();
  const nv = o.naver || o.iata;
  return {
    naver: `https://flight.naver.com/flights/international/${nv}-${d}-${ymd(start)}/${d}-${nv}-${ymd(back)}?adult=${people}&fareType=Y`,
    sky: `https://www.skyscanner.co.kr/transport/flights/${(o.sky || o.iata).toLowerCase()}/${d.toLowerCase()}/${ymd(start).slice(2)}/${ymd(back).slice(2)}/?adultsv2=${people}&cabinclass=economy`,
    google: `https://www.google.com/travel/flights?hl=ko&q=${encodeURIComponent(`Flights from ${o.code === 'SEL' ? 'Seoul' : o.iata} to ${d} on ${start} through ${back} ${people} adults`)}`,
  };
}
