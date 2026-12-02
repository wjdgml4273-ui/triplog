// 구간 이동 시간·거리. 구글 Routes API로 계산하고, 키가 없거나 실패하면 직선거리로 어림한다.
import { countUse } from './usage.js';
import { env } from '../config.js';

export function haversineKm(a, b) {
  const R = 6371, toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// 어림값: 도로는 직선의 1.3배, 차량 평균 30km/h, 800m 이하는 도보
export function estimateLeg(a, b) {
  const km = haversineKm(a, b) * 1.3;
  if (km <= 0.8) return { travel_mode: 'walking', travel_km: Math.round(km * 10) / 10, travel_minutes: Math.max(3, Math.round((km / 4.5) * 60)) };
  return { travel_mode: 'driving', travel_km: Math.round(km), travel_minutes: Math.round((km / 30) * 60) + 5 };
}

export async function computeRoute(a, b, mode = 'driving') {
  if (!env.googleMapsKey) throw new Error('구글 지도 키가 없어요');
  countUse('route');
  const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': env.googleMapsKey,
      'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: a.lat, longitude: a.lng } } },
      destination: { location: { latLng: { latitude: b.lat, longitude: b.lng } } },
      travelMode: mode === 'walking' ? 'WALK' : 'DRIVE',
      languageCode: 'ko',
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message || `Routes API ${res.status}`);
  const r = body.routes?.[0];
  if (!r) throw new Error('경로를 찾지 못했어요');
  const km = (r.distanceMeters || 0) / 1000;
  return {
    travel_mode: mode,
    travel_km: km < 10 ? Math.round(km * 10) / 10 : Math.round(km),
    travel_minutes: Math.max(1, Math.round(parseInt(r.duration, 10) / 60)),
    route_polyline: r.polyline?.encodedPolyline || null,
    travel_estimated: false,
  };
}
