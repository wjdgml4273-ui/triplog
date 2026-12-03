// 하루치 이동 구간 중 아직 어림값인 것을 구글 Routes API로 실제 도로 경로로 바꾸고 저장한다.
// 한 번 받은 구간은 저장되어 다시 부르지 않는다. 이번 실행에서 실패한 구간은 다시 시도하지 않는다.
import { store } from './store.js';
import { computeRoute, haversineKm } from './routes.js';

const failed = new Set();
const legKey = (a, b) => `${a.lat.toFixed(5)},${a.lng.toFixed(5)}>${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;

export async function fillDayRoutes(tripId, day) {
  const all = await store.getItinerary(tripId);
  const today = all.filter((i) => i.day === day);
  let ok = 0, fail = 0, sea = 0, lastErr = '';
  for (let j = 0; j < today.length; j++) {
    const it = today[j];
    if (it.kind !== 'leg' || it.travel_estimated === false) continue;
    const from = [...today.slice(0, j)].reverse().find((x) => x.kind === 'stop' && x.lat != null);
    const to = today.slice(j + 1).find((x) => x.kind === 'stop' && x.lat != null);
    if (!from || !to) continue;
    const k = legKey(from, to);
    if (failed.has(k)) continue;
    try {
      Object.assign(it, await computeRoute(from, to, it.travel_mode));
      ok++;
    } catch (err) {
      // 도보 경로가 없으면 차량으로 한 번 더
      if (it.travel_mode === 'walking') {
        try { Object.assign(it, await computeRoute(from, to, 'driving')); ok++; continue; } catch { /* 아래로 */ }
      }
      // 도로가 아예 없는 구간 (섬으로 건너가는 배·케이블카 구간): 바다 구간으로 표시하고 다시 묻지 않는다
      if (/경로를 찾지 못했어요/.test(err.message)) {
        const km = haversineKm(from, to);
        Object.assign(it, { travel_mode: 'sea', travel_km: km < 10 ? Math.round(km * 10) / 10 : Math.round(km), travel_minutes: Math.max(10, Math.round(km * 2) + 5), route_polyline: null, travel_estimated: false });
        sea++;
        continue;
      }
      failed.add(k); fail++; lastErr = err.message;
    }
  }
  if (ok || sea) await store.replaceItinerary(tripId, all);
  return { ok, fail, sea, lastErr };
}
