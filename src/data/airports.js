// 도착 공항 자동 찾기: 여행지 좌표에서 가까운 공항 (사용자가 공항 코드를 몰라도 되게)
// 데이터: OurAirports (공개 데이터) — 정기 노선이 있는 대형·중형 공항 약 3,200곳
//   한 줄: [코드, 이름, 위도, 경도, 나라, 대형=1, 도시]
import { haversineKm } from './routes.js';

let cache = null;
async function load() {
  if (!cache) cache = fetch('/data/airports.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  return cache;
}

// 가까운 공항 후보: 대형 공항을 조금 더 먼 거리까지 우선 (작은 국내선 공항보다 국제선이 있는 큰 공항)
export async function nearbyAirports(lat, lng, { limit = 4, maxKm = 300 } = {}) {
  if (lat == null) return [];
  const list = await load();
  return list
    .map(([code, name, la, ln, country, large, city]) => ({ code, name, city, country, large: !!large, km: Math.round(haversineKm({ lat, lng }, { lat: la, lng: ln })) }))
    .filter((a) => a.km <= maxKm)
    .sort((a, b) => a.km * (a.large ? 1 : 1.8) - b.km * (b.large ? 1 : 1.8))
    .slice(0, limit);
}

export async function airportInfo(code) {
  const c = String(code || '').toUpperCase();
  const row = (await load()).find((r) => r[0] === c);
  return row ? { code: row[0], name: row[1], lat: row[2], lng: row[3], city: row[6], country: row[4], large: !!row[5] } : null;
}

// 여행에 도착 공항이 없으면 가장 가까운 곳으로 채운다 (한 번만)
export async function ensureTripAirport(trip, dest, store) {
  if (trip.airport || dest?.airport || dest?.lat == null) return trip.airport || dest?.airport || null;
  const [best] = await nearbyAirports(dest.lat, dest.lng, { limit: 1 });
  if (!best) return null;
  trip.airport = best.code;
  if (store) await store.updateTrip(trip.id, { airport: best.code }).catch(() => {});
  return best.code;
}
