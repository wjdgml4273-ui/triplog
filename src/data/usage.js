// 구글 지도 유료 한도 지키기: 이 기기에서 이번 달에 구글을 부른 횟수를 센다 (설정 화면에 표시).
// 월 무료 한도: 지도·동선 각 10,000회, 장소 검색·사진 각 1,000회 (기능마다 따로).
const KEY = 'triplog:usage:v1';
const month = () => new Date().toISOString().slice(0, 7);

function read() {
  try {
    const u = JSON.parse(localStorage.getItem(KEY));
    if (u && u.month === month()) return u;
  } catch { /* 새로 시작 */ }
  return { month: month(), map: 0, route: 0, place: 0, tr: 0 };
}

export function countUse(kind, n = 1) {
  const u = read();
  u[kind] = (u[kind] || 0) + n;
  try { localStorage.setItem(KEY, JSON.stringify(u)); } catch { /* 무시 */ }
}

export const usageThisMonth = () => read();

export const FREE_CAPS = { map: 10000, route: 10000, place: 1000, tr: 500000 };
