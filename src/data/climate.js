// 월별 평년 기후. Open-Meteo 과거 관측(최근 10년)을 받아 월 평균을 내고 이 기기에 저장해 둔다.
// 키가 필요 없는 무료 API. 1년에 한 번만 다시 받는다 (캐시 원칙).

const KEY = (id) => `ourtrip:climate:v1:${id}`;
const YEAR_MS = 365 * 86400000;
const failed = new Set(); // 이번 실행에서 실패한 곳은 다시 부르지 않는다

export async function getClimate(dest) {
  if (!dest || dest.lat == null) return null;
  try {
    const cached = JSON.parse(localStorage.getItem(KEY(dest.id)));
    if (cached && Date.now() - cached.fetched_at < YEAR_MS) return cached;
  } catch { /* 없으면 새로 받는다 */ }

  try {
    if (failed.has(dest.id)) throw new Error('이전에 실패함');
    const fresh = await fetchOpenMeteo(dest.lat, dest.lng);
    localStorage.setItem(KEY(dest.id), JSON.stringify(fresh));
    return fresh;
  } catch (err) {
    failed.add(dest.id);
    console.warn('기후 정보를 못 받았어요', err);
    // 오래된 저장본이라도 있으면 쓴다
    try { return JSON.parse(localStorage.getItem(KEY(dest.id))); } catch { return null; }
  }
}

async function fetchOpenMeteo(lat, lng) {
  const endYear = new Date().getFullYear() - 1;
  const startYear = endYear - 9;
  const url = 'https://archive-api.open-meteo.com/v1/archive?' + new URLSearchParams({
    latitude: lat, longitude: lng,
    start_date: `${startYear}-01-01`, end_date: `${endYear}-12-31`,
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum',
    timezone: 'auto',
  });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  const res = await fetch(url, { signal: ctrl.signal });
  clearTimeout(t);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const { daily } = await res.json();

  const acc = Array.from({ length: 12 }, () => ({ hi: 0, lo: 0, n: 0, rain: 0, wet: 0 }));
  daily.time.forEach((day, i) => {
    const m = Number(day.slice(5, 7)) - 1;
    const hi = daily.temperature_2m_max[i], lo = daily.temperature_2m_min[i], p = daily.precipitation_sum[i];
    if (hi == null || lo == null) return;
    acc[m].hi += hi; acc[m].lo += lo; acc[m].n += 1;
    acc[m].rain += p || 0;
    if ((p || 0) >= 1) acc[m].wet += 1;
  });
  const years = endYear - startYear + 1;
  return {
    hi: acc.map((a) => Math.round(a.hi / a.n)),
    lo: acc.map((a) => Math.round(a.lo / a.n)),
    rain: acc.map((a) => Math.round(a.rain / years)),
    wetDays: acc.map((a) => Math.round(a.wet / years)),
    source: 'open-meteo',
    years: `${startYear}~${endYear}`,
    fetched_at: Date.now(),
  };
}
