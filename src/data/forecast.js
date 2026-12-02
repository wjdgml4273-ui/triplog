// 날씨 예보 (Open-Meteo, 무료·키 없음) — 오늘부터 16일까지. 3시간 동안 이 기기에 저장.
const KEY = (lat, lng) => `ourtrip:fc:v1:${lat.toFixed(2)},${lng.toFixed(2)}`;
const TTL = 3 * 3600000;

export const FORECAST_DAYS = 16;

const CODE = [
  [[0], '맑음', 'sun'], [[1], '대체로 맑음', 'sun'], [[2], '구름 조금', 'cloud'], [[3], '흐림', 'cloud'],
  [[45, 48], '안개', 'cloud'], [[51, 53, 55, 56, 57], '이슬비', 'rain'], [[61, 63, 65, 66, 67], '비', 'rain'],
  [[71, 73, 75, 77], '눈', 'cloud'], [[80, 81, 82], '소나기', 'rain'], [[85, 86], '눈 소나기', 'cloud'], [[95, 96, 99], '뇌우', 'rain'],
];
export const codeText = (c) => (CODE.find(([cs]) => cs.includes(c)) || [null, '—'])[1];

export async function getForecast(lat, lng) {
  if (lat == null) return null;
  try {
    const c = JSON.parse(localStorage.getItem(KEY(lat, lng)));
    if (c && Date.now() - c.at < TTL) return c.days;
  } catch { /* 새로 받는다 */ }
  try {
    const url = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
      latitude: lat, longitude: lng, timezone: 'auto', forecast_days: String(FORECAST_DAYS),
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    const { daily } = await res.json();
    const days = Object.fromEntries(daily.time.map((d, i) => [d, {
      code: daily.weather_code[i], text: codeText(daily.weather_code[i]),
      hi: Math.round(daily.temperature_2m_max[i]), lo: Math.round(daily.temperature_2m_min[i]),
      rain: daily.precipitation_probability_max[i],
    }]));
    localStorage.setItem(KEY(lat, lng), JSON.stringify({ at: Date.now(), days }));
    return days;
  } catch (err) {
    console.warn('예보를 못 받았어요', err);
    return null;
  }
}
