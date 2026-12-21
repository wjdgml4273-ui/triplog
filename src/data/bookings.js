// 예약 모음: 항공·숙소·투어·보험·교통 예약을 한곳에서.
// 예약을 넣으면 자동으로
//   1) 준비 > 할 일의 해당 항목에 체크 (예: '항공권 예약')
//   2) 결제 완료면 경비에 미리 쓴 돈으로 기록 (예산과 비교되게)
//   3) 날짜·시간이 정해진 투어는 그날 일정에 '시간 고정'으로 넣을 수 있다
import { store, saveDay } from './store.js';
import { localToday, addDays } from '../ui/util.js';
import { needKeyOf } from './booking-needs.js';

export const BOOKING_KINDS = ['항공', '숙소', '투어·입장권', '보험', '교통·렌터카', '기타'];
export const BOOKING_STATUS = ['예약함', '결제 완료', '취소'];
const TASK_WORD = { 항공: '항공권 예약', 숙소: '숙소 예약', '투어·입장권': '투어·입장권 예약', 보험: '여행자 보험' };
const EXPENSE_CAT = { 항공: '항공', 숙소: '숙소', '투어·입장권': '투어·입장료', 보험: '기타', '교통·렌터카': '교통', 기타: '기타' };

async function checkTask(tripId, kind, done) {
  const word = TASK_WORD[kind];
  if (!word) return;
  const tasks = await store.list('tasks', tripId);
  for (const t of tasks.filter((x) => !x.is_packing && x.content.includes(word) && x.done !== done)) await store.patch('tasks', t.id, { done });
}

// 결제 완료 예약 ↔ 경비 한 줄을 맞춘다
async function syncExpense(b) {
  const paid = b.status === '결제 완료' && b.price_krw > 0;
  if (paid && !b.expense_id) {
    const e = await store.insert('expenses', {
      trip_id: b.trip_id, spent_on: localToday(), category: EXPENSE_CAT[b.kind] || '기타',
      amount: b.price_krw, currency: 'KRW', amount_krw: b.price_krw, memo: `예약 · ${b.title}`,
    });
    await store.patch('bookings', b.id, { expense_id: e.id });
    return { ...b, expense_id: e.id };
  }
  if (paid && b.expense_id) {
    await store.patch('expenses', b.expense_id, { amount: b.price_krw, amount_krw: b.price_krw, category: EXPENSE_CAT[b.kind] || '기타', memo: `예약 · ${b.title}` }).catch(() => {});
  }
  if (!paid && b.expense_id) {
    await store.remove('expenses', b.expense_id).catch(() => {});
    await store.patch('bookings', b.id, { expense_id: null });
    return { ...b, expense_id: null };
  }
  return b;
}

export async function listBookings(tripId) {
  return (await store.list('bookings', tripId)).sort((a, b) => `${a.on_date || '9'}${a.at_time || ''}`.localeCompare(`${b.on_date || '9'}${b.at_time || ''}`));
}

export async function saveBooking(tripId, fields, id = null) {
  let b;
  if (id) {
    const old = (await store.list('bookings', tripId)).find((x) => x.id === id) || {};
    await store.patch('bookings', id, fields);
    b = { ...old, ...fields, id, trip_id: tripId };
  } else {
    b = { trip_id: tripId, status: '예약함', ...fields, ...(await store.insert('bookings', { trip_id: tripId, status: '예약함', ...fields })) };
  }
  b = await syncExpense(b);
  const live = (await listBookings(tripId)).filter((x) => x.kind === b.kind && x.status !== '취소');
  await checkTask(tripId, b.kind, live.length > 0);
  await import('./budget-auto.js').then((m) => m.syncAutoBudget(tripId)).catch(() => {}); // 예산도 같이
  return b;
}

export async function removeBooking(tripId, b) {
  if (b.expense_id) await store.remove('expenses', b.expense_id).catch(() => {});
  await store.remove('bookings', b.id);
  const live = (await listBookings(tripId)).filter((x) => x.kind === b.kind && x.status !== '취소');
  await checkTask(tripId, b.kind, live.length > 0);
  await import('./budget-auto.js').then((m) => m.syncAutoBudget(tripId)).catch(() => {});
}

// 항공권 '예약 표시'·숙소 '예약 완료'와 예약 모음을 이어 준다 (ref = 'flight:<id>' / 'stay:<id>')
export async function syncRefBooking(trip, ref, fields) {
  const list = await store.list('bookings', trip.id);
  const found = list.find((b) => b.ref === ref);
  if (!fields) { if (found) await removeBooking(trip.id, found); return null; }
  return saveBooking(trip.id, { ...fields, ref }, found?.id || null);
}

// 시간이 정해진 예약 → 일정 한 줄
export const bookingStop = (b) => ({
  kind: 'stop', start_time: b.at_time, title: b.title, category: '관광',
  note: `예약함 · 시간 고정${b.confirmation ? ` · 예약번호 ${b.confirmation}` : ''}`,
  lat: b.lat ?? null, lng: b.lng ?? null, url: b.url || null, rain_alt: null,
});
export const bookingDay = (trip, b) => {
  if (!trip.start_date || !b.on_date || !b.at_time || b.status === '취소') return null;
  for (let i = 0; i <= (trip.nights ?? 0); i++) if (addDays(trip.start_date, i) === b.on_date) return i + 1;
  return null;
};

// 그날 일정에 넣기 (같은 이름이 이미 있으면 시간만 맞춘다)
export async function putBookingInDay(trip, b) {
  const day = bookingDay(trip, b);
  if (!day) return null;
  const items = await store.getItinerary(trip.id);
  const stops = items.filter((i) => i.day === day && i.kind === 'stop');
  const same = stops.find((s) => s.title === b.title);
  // 이름은 달라도 같은 곳(예: 일정엔 'VinWonders', 예약은 '빈원더스 입장권')이면 그 줄에 시간·'예약함'만 맞춘다
  const key = same ? null : needKeyOf(b.title);
  const twin = key ? stops.find((s) => needKeyOf(s.title) === key) : null;
  const mark = (s) => ({ ...s, start_time: b.at_time, note: String(s.note || '').includes('예약함 · 시간 고정') ? s.note : [bookingStop(b).note, s.note].filter(Boolean).join(' · ') });
  const next = same ? stops.map((s) => (s === same ? { ...s, ...bookingStop(b) } : s))
    : twin ? stops.map((s) => (s === twin ? mark(s) : s))
    : [...stops, bookingStop(b)];
  await saveDay(trip.id, day, next);
  return day;
}

// 할 일 목록을 새로 만든 뒤, 이미 있는 예약에 맞춰 체크해 둔다
export async function syncTasksFromBookings(tripId) {
  const live = (await listBookings(tripId).catch(() => [])).filter((b) => b.status !== '취소');
  for (const kind of new Set(live.map((b) => b.kind))) await checkTask(tripId, kind, true);
}
