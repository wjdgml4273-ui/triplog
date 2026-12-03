// 예약 ↔ 예산 연동: 예약(항공·숙소·투어·렌터카·보험)을 넣거나 고치면 그 항목 예산을 자동으로 맞춘다.
// 사용자가 직접 고친 항목은 건드리지 않는다 — 마지막에 자동으로 넣은 값(trip.emergency._budgetAuto)과
// 지금 값이 같거나 비어 있을 때만 자동으로 바꾼다.
import { store } from './store.js';
import { stayNights } from './stays.js';

const CAT_OF_KIND = { 항공: '항공', 숙소: '숙소', '투어·입장권': '투어·입장료', '교통·렌터카': '교통', 보험: '기타', 기타: '기타' };

export async function autoBudgetValues(trip) {
  const [bookings, stays] = await Promise.all([
    store.list('bookings', trip.id).catch(() => []),
    store.list('stays', trip.id).catch(() => []),
  ]);
  const live = bookings.filter((b) => b.status !== '취소' && b.price_krw > 0);
  const out = {};
  for (const b of live) { const c = CAT_OF_KIND[b.kind] || '기타'; out[c] = (out[c] || 0) + b.price_krw; }
  // 정했지만 아직 예약 안 한 숙소: 1박 가격 × 묵는 밤
  const nights = Math.max(1, trip.nights ?? 1);
  const bookedRefs = new Set(live.map((b) => b.ref)); // 금액 없는 예약이면 숙소 1박 가격으로 계산
  for (const s of stays.filter((x) => x.picked && x.price_krw && !bookedRefs.has(`stay:${x.id}`))) {
    out['숙소'] = (out['숙소'] || 0) + s.price_krw * stayNights(s, nights).count;
  }
  return out;
}

export async function syncAutoBudget(tripId) {
  const trip = await store.getTrip(tripId);
  if (!trip) return false;
  const [auto, budgets] = await Promise.all([autoBudgetValues(trip), store.list('budgets', tripId)]);
  const em = trip.emergency || {};
  // 처음(기록 없음): 항공·숙소는 원래 앱이 넣던 값이라 자동으로 본다
  const last = em._budgetAuto || { 항공: 'auto', 숙소: 'auto' };
  const next = { ...last };
  let changed = false;
  for (const [cat, v] of Object.entries(auto)) {
    const row = budgets.find((b) => b.category === cat);
    const cur = row?.amount_krw || 0;
    const isAuto = !cur || last[cat] === 'auto' || last[cat] === cur;
    if (!isAuto || cur === v) { if (isAuto) next[cat] = v; continue; }
    if (row) await store.patch('budgets', row.id, { amount_krw: v });
    else await store.insert('budgets', { trip_id: tripId, category: cat, amount_krw: v });
    next[cat] = v;
    changed = true;
  }
  if (JSON.stringify(next) !== JSON.stringify(em._budgetAuto || null)) await store.updateTrip(tripId, { emergency: { ...em, _budgetAuto: next } });
  return changed;
}

// 사용자가 예산 칸을 직접 고치면 그 항목은 자동에서 뺀다 (값이 자동 값과 같으면 다시 자동)
export async function markBudgetEdited(tripId, cat, value) {
  const trip = await store.getTrip(tripId);
  const em = trip?.emergency || {};
  const auto = await autoBudgetValues(trip);
  const next = { ...(em._budgetAuto || { 항공: 'auto', 숙소: 'auto' }) };
  next[cat] = auto[cat] != null && auto[cat] === value ? value : 'manual';
  await store.updateTrip(tripId, { emergency: { ...em, _budgetAuto: next } });
}
