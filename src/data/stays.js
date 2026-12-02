// 숙소 여러 곳: 정한 숙소(picked)마다 몇 박째부터 몇 박째까지 묵는지 (night_from~night_to, 1부터).
// 범위가 비어 있으면 모든 밤.
import { addDays } from '../ui/util.js';

export function stayNights(s, nights) {
  const from = Math.min(Math.max(s.night_from || 1, 1), Math.max(nights, 1));
  const to = Math.min(Math.max(s.night_to || nights, from), Math.max(nights, 1));
  return { from, to, count: to - from + 1 };
}

// 밤마다 묵는 숙소 + 겹침·빈 밤
export function stayPlan(stays, nights) {
  const picked = stays.filter((s) => s.picked).sort((a, b) => (a.night_from || 1) - (b.night_from || 1));
  const byNight = [];
  const double = [], none = [];
  for (let k = 1; k <= nights; k++) {
    const here = picked.filter((s) => { const r = stayNights(s, nights); return k >= r.from && k <= r.to; });
    byNight.push(here[0] || null);
    if (here.length > 1) double.push(k);
    if (!here.length && picked.length) none.push(k);
  }
  return { picked, byNight, double, none };
}

// 새로 정한 숙소의 기본 범위: 아직 숙소가 없는 밤들, 다 차 있으면 마지막 밤
export function defaultRange(stays, nights) {
  const { picked, none } = stayPlan(stays, nights);
  if (!picked.length) return { night_from: 1, night_to: nights };
  if (none.length) return { night_from: none[0], night_to: none.at(-1) };
  return { night_from: nights, night_to: nights };
}

// '2.27(토) 체크인 → 3.1 체크아웃' 같은 날짜 글
export function rangeDates(startDate, r) {
  if (!startDate) return '';
  return `${addDays(startDate, r.from - 1)}|${addDays(startDate, r.to)}`;
}
