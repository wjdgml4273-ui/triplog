// 숙소를 바꾸면 이미 짠 일정의 숙소 줄(체크인·체크아웃·복귀)도 같이 바꾼다.
//   그날 '숙소' 줄이 오전(12시 전)이면 전날 밤 숙소, 오후면 그날 밤 숙소, 마지막 날은 마지막 밤 숙소.
//   시간·메모는 그대로, 이름·위치·지도 링크만 새 숙소로. 이동 구간은 다시 계산된다.
import { store, saveDay } from './store.js';
import { stayPlan } from './stays.js';
import { haversineKm } from './routes.js';

const same = (stop, st) =>
  String(stop.title || '').trim().toLowerCase() === String(st.name || '').trim().toLowerCase() ||
  (stop.lat != null && st.lat != null && haversineKm(stop, st) < 0.2);

export async function syncStayStops(trip) {
  const nights = Math.max(1, trip.nights ?? 1);
  const [items, stays] = await Promise.all([store.getItinerary(trip.id), store.list('stays', trip.id).catch(() => [])]);
  const { byNight } = stayPlan(stays, nights);
  if (!byNight.some(Boolean)) return [];
  const changed = [];
  const days = [...new Set(items.map((i) => i.day))].sort((a, b) => a - b);
  for (const day of days) {
    const stops = items.filter((i) => i.day === day && i.kind === 'stop');
    let dirty = false;
    const next = stops.map((s) => {
      if (s.category !== '숙소') return s;
      const k = day > nights ? nights : String(s.start_time || '12:00') < '12:00' ? day - 1 : day;
      const st = byNight[Math.min(Math.max(k, 1), nights) - 1];
      if (!st || same(s, st)) return s;
      dirty = true;
      return { ...s, title: st.name, lat: st.lat ?? s.lat, lng: st.lng ?? s.lng, url: st.url || null };
    });
    if (dirty) { await saveDay(trip.id, day, next); changed.push(day); }
  }
  return changed;
}
