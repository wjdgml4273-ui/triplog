// 한국 공휴일 (대체공휴일 포함). 연차 계산에 쓴다.
// 실제 값은 /api/holidays (공공데이터포털 특일정보, 회사 ERP와 같은 API)에서 받아 이 기기에 30일 저장한다.
// 못 받으면(오프라인) 예전에 받아 둔 값을 기한이 지났어도 쓴다.

const KEY = (y) => `ourtrip:holidays:v1:${y}`;
const TTL = 30 * 86400000;
const loaded = {};          // 연도 → { 'YYYY-MM-DD': 이름 }
const sources = {};         // 연도 → 'api' | 'none'

// 필요한 연도의 공휴일을 미리 받아 둔다 (계산 전에 한 번 await)
export async function ensureHolidays(years) {
  await Promise.all([...new Set(years)].map(async (y) => {
    if (loaded[y]) return;
    let old = null;
    try {
      old = JSON.parse(localStorage.getItem(KEY(y)));
      if (old && Date.now() - old.at < TTL) { loaded[y] = old.map; sources[y] = 'api'; return; }
    } catch { /* 새로 받는다 */ }
    try {
      const res = await fetch(`/api/holidays?year=${y}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || res.status);
      loaded[y] = body.holidays;
      sources[y] = 'api';
      localStorage.setItem(KEY(y), JSON.stringify({ at: Date.now(), map: body.holidays }));
    } catch (err) {
      console.warn(`${y}년 공휴일을 못 받았어요`, err);
      if (old?.map) { loaded[y] = old.map; sources[y] = 'api'; }
      else sources[y] = 'none';
    }
  }));
}

export const holidaySource = (y) => sources[y] || null;
const holidayName = (key) => (loaded[key.slice(0, 4)] || {})[key] || null;

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// 여행 기간의 날짜별 구분: we 주말 / hol 공휴일 / off 연차
export function leaveDays(startIso, nights) {
  const [y, m, dd] = startIso.split('-').map(Number);
  const days = [];
  for (let i = 0; i <= nights; i++) {
    const d = new Date(y, m - 1, dd + i);
    const key = iso(d);
    const hol = holidayName(key);
    const w = d.getDay();
    const kind = hol ? 'hol' : (w === 0 || w === 6) ? 'we' : 'off';
    days.push({ date: key, n: d.getDate(), m: d.getMonth() + 1, w: DOW[w], kind, holiday: hol || null });
  }
  return { days, leave: days.filter((x) => x.kind === 'off').length, holidays: [...new Set(days.filter((x) => x.holiday).map((x) => x.holiday))] };
}

// 공휴일을 알고 있는 마지막 날 (API로 받은 연도·예비값 중 가장 늦은 해의 12월 31일)
export const knownUntil = () => {
  const ys = Object.keys(loaded).filter((y) => Object.keys(loaded[y]).length).map(Number);
  return ys.length ? `${Math.max(...ys)}-12-31` : null;
};
