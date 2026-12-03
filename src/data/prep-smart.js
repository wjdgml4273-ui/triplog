// 준비 목록을 여행에 맞춘다 (준비 화면을 열 때마다 조용히)
//   - 바다·더운 곳·추운 때·저가항공이면 필요한 할 일·준비물을 더 넣는다
//   - 기본 목록이 바뀌었으면(예전에 만든 여행) 새 항목만 넣는다
//   - 한 번 넣은 항목은 trip.emergency._auto에 기억 → 지운 걸 다시 넣지 않는다
//   - 바우처 PDF가 보관함에 있으면 '바우처 올리기'를 자동 완료
import { store } from './store.js';
import { TODO_TEMPLATE, PACK_TEMPLATE, SMART_TODOS, SMART_PACKS, LCC_CODES, BEACH_PLACES } from './templates.js';

const minus = (hhmm, min) => {
  const [h, m] = hhmm.split(':').map(Number);
  const t = (((h * 60 + m - min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export function tripConditions(trip, dest, { flight, places = [] } = {}) {
  const lat = Number(dest?.lat ?? 0);
  const names = [dest?.name, dest?.name_en, trip.title].filter(Boolean).join(' ');
  const beach = BEACH_PLACES.test(names) || places.some((p) => /beach|pantai|bãi|해변|비치|island|섬/i.test(`${p.name} ${p.category || ''}`));
  const month = trip.start_date ? Number(trip.start_date.slice(5, 7)) : null;
  const hot = Math.abs(lat) < 25 || (month && ((lat > 0 && [6, 7, 8].includes(month)) || (lat < 0 && [12, 1, 2].includes(month))));
  const cold = !!month && Math.abs(lat) >= 25 && ((lat > 0 && [11, 12, 1, 2, 3].includes(month)) || (lat < 0 && [5, 6, 7, 8, 9].includes(month)));
  const lcc = !!flight && [flight.out_flight_no, flight.ret_flight_no].some((n) => LCC_CODES.includes(String(n || '').slice(0, 2)));
  const departAt = flight?.out_depart_time ? `${minus(flight.out_depart_time, 150)}` : null;
  return { beach, hot: !!hot, cold, lcc, departAt, departTime: flight?.out_depart_time || null };
}

export async function smartPrep(trip, dest) {
  const [tasks, flights, places, docs] = await Promise.all([
    store.list('tasks', trip.id),
    store.list('flight_prices', trip.id).catch(() => []),
    store.list('places', trip.id).catch(() => []),
    import('./files.js').then((m) => m.listDocs(trip.id)).catch(() => []),
  ]);
  const c = tripConditions(trip, dest, { flight: flights.find((f) => f.booked), places });
  const em = trip.emergency || {};
  const auto = new Set(em._auto || []);
  const have = new Set(tasks.map((t) => t.content));
  let sort = tasks.reduce((m, t) => Math.max(m, t.sort || 0), 0) + 1;
  const rows = [];
  // 예전 목록에 이름만 조금 다른 같은 항목이 있으면 새로 넣지 않는다
  const OLD = { '환전 (현금 조금)': '환전', '전자기기 · 보조배터리 (부치는 짐 말고 기내로)': '전자기기 · 보조배터리', '세면 · 지퍼백': '세면 · 지퍼백·방수팩',
    '더운 곳 · 모기 기피제': '약 · 모기 기피제', '바다 · 수영복': '옷·물건 · 수영복', '바다 · 아쿠아슈즈': '옷·물건 · 아쿠아슈즈' };
  const add = (key, row) => { if (auto.has(key)) return; auto.add(key); if (!have.has(row.content) && !have.has(OLD[row.content])) rows.push({ trip_id: trip.id, done: false, sort: sort++, ...row }); };

  // 예전에 만든 여행: 기본 목록에 새로 생긴 항목
  for (const [off, content] of TODO_TEMPLATE) add(`base:${content}`, { content, due_offset: off, is_packing: false });
  for (const [cat, list] of PACK_TEMPLATE) for (const item of list) add(`base:${cat} · ${item}`, { content: `${cat} · ${item}`, due_offset: null, is_packing: true });
  // 여행에 맞춘 항목
  for (const s of SMART_TODOS) if (s.when(c) && s.key !== 'airport-time') add(s.key, { content: typeof s.content === 'function' ? s.content(c) : s.content, due_offset: s.off, is_packing: false });
  for (const s of SMART_PACKS) if (s.when(c)) add(s.key, { content: `${s.cat} · ${s.item}`, due_offset: null, is_packing: true });

  // 출국 당일 공항 도착 시각: 비행기 시간이 바뀌면 같이 고친다
  if (c.departAt) {
    const content = `공항 도착 ${c.departAt}까지 (${c.departTime} 출발 · 2시간 반 전)`;
    const old = tasks.find((t) => !t.is_packing && t.content.startsWith('공항 도착'));
    if (old && old.content !== content) await store.patch('tasks', old.id, { content });
    else if (!old && !auto.has('airport-time')) { auto.add('airport-time'); rows.push({ trip_id: trip.id, content, due_offset: 0, is_packing: false, done: false, sort: sort++ }); }
  }

  if (rows.length) await store.insertMany('tasks', rows);
  // 바우처: 항공권·숙소 서류가 다 있으면 완료
  const kinds = new Set(docs.map((d) => d.kind));
  const vou = tasks.find((t) => !t.is_packing && t.content.includes('바우처를 보관함에') && !t.done);
  if (vou && kinds.has('항공권') && kinds.has('숙소')) await store.patch('tasks', vou.id, { done: true });

  const changed = rows.length || [...auto].length !== (em._auto || []).length;
  if (changed) await store.updateTrip(trip.id, { emergency: { ...em, _auto: [...auto] } });
  return { conditions: c, added: rows.length, changed: !!changed || !!vou };
}
