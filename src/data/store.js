// 데이터 저장소. 화면은 이 파일의 store만 쓰고, 실제 저장 위치는 모드에 따라 바뀐다.
//   기기 모드   → 브라우저 localStorage (계정 없이 이 기기에만 저장, 개발용)
//   Supabase 모드 → Supabase DB (로그인한 계정에 저장, 여러 기기에서 같이 보임)
// 모든 행에는 공통 칸 id, owner_id, visibility, created_at 이 붙는다.
import { MODE, VISIBILITY } from '../config.js';
import { uid, nowIso, addDays } from '../ui/util.js';
import { catalog } from './catalog.js';
const localOwnerId = 'local-user';
import { estimateLeg, haversineKm } from './routes.js';

export { catalog };

/* ---------- 공통 ---------- */

export function stamp(row, ownerId) {
  return {
    ...row,
    id: row.id || uid(),
    owner_id: row.owner_id || ownerId,
    visibility: row.visibility || VISIBILITY.PRIVATE,
    created_at: row.created_at || nowIso(),
  };
}

// 추천 일정을 여행의 일정 행으로 펼친다
export function planToItems(plan, tripId, ownerId) {
  const rows = [];
  plan.days.forEach((day, di) => {
    day.items.forEach((it, i) => {
      rows.push(stamp({
        trip_id: tripId,
        day: di + 1,
        sort: i,
        kind: it.kind,
        start_time: it.time || null,
        title: it.name || null,
        category: it.tag || null,
        note: it.note || null,
        lat: it.lat ?? null,
        lng: it.lng ?? null,
        travel_mode: it.mode || null,
        travel_minutes: it.minutes ?? null,
        travel_km: it.km ?? null,
        rain_alt: it.rain || null,
        url: null,
        route_polyline: null,
        travel_estimated: true,
      }, ownerId));
    });
  });
  return rows;
}

// 여행 홈 요약 카드용 숫자 (두 모드 공통)
export function summarize({ stays, flights, tasks }) {
  const booked = flights.find((f) => f.booked);
  const prices = flights.map((f) => f.price_krw).filter((v) => v > 0);
  const pickedAll = stays.filter((x) => x.picked);
  const picked = pickedAll[0];
  return {
    stays: stays.length,
    pickedStay: picked ? (pickedAll.length > 1 ? `${picked.name} 외 ${pickedAll.length - 1}곳` : picked.name) : null,
    flights: flights.length,
    bookedFlight: booked ? booked.price_krw : null,
    minFlight: prices.length ? Math.min(...prices) : null,
    tasksTotal: tasks.length,
    tasksDone: tasks.filter((t) => t.done).length,
  };
}

/* ---------- 기기 모드 (localStorage, 계정 없이) ---------- */

const DB_KEY = 'ourtrip:db:v1';
const USER_KEY = 'ourtrip:user:v1';
const listeners = new Set();

function load() {
  try {
    const db = JSON.parse(localStorage.getItem(DB_KEY));
    if (db && db.trips) {
      for (const k of ['itinerary_items', 'stays', 'tasks', 'saved_places', 'date_options', 'flight_prices', 'budgets']) db[k] ||= [];
      return db;
    }
  } catch { /* 손상되면 새로 만든다 */ }
  return seedDb();
}
function save(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }

function seedDb() {
  return { trips: [], itinerary_items: [], stays: [], tasks: [], saved_places: [], date_options: [], flight_prices: [], budgets: [] };
}

const localAdapter = {
  mode: 'local',
  async init() { load(); },
  // 가족 공유는 계정(이메일) 모드에서만
  async family() { return null; },
  async setFamily() { throw new Error('가족 공유는 이메일 계정으로 로그인했을 때만 돼요.'); },
  async setDisplayName() {},
  async shareTrip() { throw new Error('가족 공유는 이메일 계정으로 로그인했을 때만 돼요.'); },
  auth: {
    async getUser() {
      try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; }
    },
    async signInLocal(name) {
      const user = { id: localOwnerId, name: name || '대장', email: null, provider: 'local' };
      localStorage.setItem(USER_KEY, JSON.stringify(user));
      listeners.forEach((cb) => cb(user));
      return user;
    },
    async signInWithPassword() { throw new Error('계정(Supabase)이 연결되지 않았어요.'); },
    async signUpWithPassword() { throw new Error('계정(Supabase)이 연결되지 않았어요.'); },
    async signOut() {
      localStorage.removeItem(USER_KEY);
      listeners.forEach((cb) => cb(null));
    },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  },
  async listTrips() {
    return load().trips.slice().sort((a, b) => (a.start_date || '9999').localeCompare(b.start_date || '9999'));
  },
  async getTrip(id) { return load().trips.find((t) => t.id === id) || null; },
  async createTrip(fields) {
    const db = load();
    const trip = stamp({ status: 'explore', start_date: null, end_date: null, travelers: 1, ...fields }, localOwnerId);
    db.trips.push(trip);
    save(db);
    return trip;
  },
  async updateTrip(id, patch) {
    const db = load();
    const t = db.trips.find((x) => x.id === id);
    if (t) Object.assign(t, patch);
    save(db);
    return t;
  },
  async deleteTrip(id) {
    import('./files.js').then((m) => m.removeTripDocs(id)).catch(() => {});
    const db = load();
    for (const k of ['itinerary_items', 'stays', 'tasks', 'date_options', 'flight_prices', 'budgets', 'expenses']) db[k] = db[k].filter((r) => r.trip_id !== id);
    db.trips = db.trips.filter((t) => t.id !== id);
    save(db);
  },
  async addItineraryItems(rows) {
    const db = load();
    db.itinerary_items.push(...rows);
    save(db);
  },
  async replaceItinerary(tripId, rows) {
    const db = load();
    db.itinerary_items = db.itinerary_items.filter((r) => r.trip_id !== tripId).concat(rows);
    save(db);
  },
  async listDateOptions(tripId) {
    return load().date_options.filter((r) => r.trip_id === tripId).sort((a, b) => a.start_date.localeCompare(b.start_date));
  },
  async addDateOption(fields) {
    const db = load();
    const row = stamp({ price_krw: null, memo: '', ...fields }, localOwnerId);
    db.date_options.push(row);
    save(db);
    return row;
  },
  async updateDateOption(id, patch) {
    const db = load();
    const r = db.date_options.find((x) => x.id === id);
    if (r) Object.assign(r, patch);
    save(db);
    return r;
  },
  async deleteDateOption(id) {
    const db = load();
    db.date_options = db.date_options.filter((x) => x.id !== id);
    save(db);
  },
  async getItinerary(tripId) {
    return load().itinerary_items.filter((r) => r.trip_id === tripId).sort((a, b) => a.day - b.day || a.sort - b.sort);
  },
  // 여행에 딸린 표(flight_prices, stays, budgets …) 공통 처리
  async list(table, tripId) {
    return (load()[table] || []).filter((r) => r.trip_id === tripId).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  },
  async insertMany(table, rows) {
    const db = load();
    db[table] ||= [];
    db[table].push(...rows.map((r) => stamp(r, localOwnerId)));
    save(db);
  },
  async insert(table, fields) {
    const db = load();
    db[table] ||= [];
    const row = stamp(fields, localOwnerId);
    db[table].push(row);
    save(db);
    return row;
  },
  async patch(table, id, patch) {
    const db = load();
    const r = (db[table] || []).find((x) => x.id === id);
    if (r) Object.assign(r, patch);
    save(db);
    return r;
  },
  async remove(table, id) {
    const db = load();
    db[table] = (db[table] || []).filter((x) => x.id !== id);
    save(db);
  },
  async tripCounts(tripId) {
    const db = load();
    const tasks = db.tasks.filter((t) => t.trip_id === tripId);
    const stays = db.stays.filter((s) => s.trip_id === tripId);
    const flights = (db.flight_prices || []).filter((f) => f.trip_id === tripId);
    return summarize({ stays, flights, tasks });
  },
  async listSavedPlaces() { return load().saved_places; },
  async toggleSavedDestination(destId) {
    const db = load();
    const i = db.saved_places.findIndex((p) => p.destination_id === destId);
    if (i >= 0) db.saved_places.splice(i, 1);
    else db.saved_places.push(stamp({ destination_id: destId }, localOwnerId));
    save(db);
    return i < 0;
  },
  async resetLocal() {
    localStorage.removeItem(DB_KEY);
    await this.init();
  },
};

/* ---------- 모드 선택 ---------- */

let adapter = localAdapter;

export async function initStore() {
  // 보기 전용 링크로 들어왔으면 로그인 없이 그 여행 하나만 (#/s/<토큰> 또는 이 탭에서 이미 연 링크)
  const m = location.hash.match(/^#\/s\/([0-9a-f-]{36})/i);
  const sv = MODE === 'supabase' ? await import('./share-view.js') : null;
  if (sv && m) sv.setShareToken(m[1]);
  if (sv && sv.shareToken()) {
    try {
      const snap = await sv.fetchShared(sv.shareToken());
      adapter = sv.createSnapshotAdapter(snap);
      globalThis.__shareTrip = snap.trip.id;
      return;
    } catch (e) {
      sv.setShareToken(null);
      globalThis.__shareError = e.message;
    }
  }
  if (MODE === 'supabase') {
    const [mod, off] = await Promise.all([import('./supabase.js'), import('./offline.js')]);
    adapter = off.withOffline(await mod.createSupabaseAdapter());
  }
  await adapter.init();
  adapter.flush?.();
  if (MODE === 'supabase') import('./files.js').then((m) => m.syncFiles()).catch(() => {});
}

export const store = new Proxy({}, { get: (_, k) => adapter[k] });

// 추천 일정으로 새 여행 만들기 (두 모드 공통)
export async function createTripFromPlan(destId, { startDate = null, nights, good } = {}) {
  const dest = await catalog.getDestination(destId);
  const plan = await catalog.getPlan(destId, nights);
  const user = await store.auth.getUser();
  const n = plan ? plan.nights : (nights || 3);
  const trip = await store.createTrip({
    title: `${dest.name} 여행`,
    destination_id: destId,
    // 여행지 정보 사본: 위키보이지 목록이 바뀌거나 오프라인이어도 여행 화면이 열리게
    destination: { id: dest.id, name: dest.name, name_en: dest.name_en, country: dest.country, airport: dest.airport || null,
      lat: dest.lat, lng: dest.lng, good: dest.good || good || [], peak: dest.peak || [] },
    status: 'explore',
    nights: n,
    start_date: startDate,
    end_date: startDate ? addDays(startDate, n) : null,
  });
  if (plan) await store.addItineraryItems(planToItems(plan, trip.id, user?.id));
  // 도착 공항: 여행지에서 가장 가까운 공항을 자동으로 (사용자가 코드를 몰라도 되게)
  await import('./airports.js').then((m) => m.ensureTripAirport(trip, trip.destination, store)).catch(() => {});
  return trip;
}

// 시기 확정: 날짜·박수를 여행에 넣고, 박수가 바뀌면 일정 일차를 맞춘다
export async function confirmDates(trip, startDate, nights, { rebuildPlan }) {
  const patch = { start_date: startDate, end_date: addDays(startDate, nights), nights, status: trip.status === 'explore' ? 'plan' : trip.status };
  await store.updateTrip(trip.id, patch);
  if (rebuildPlan) {
    const plan = await catalog.getPlan(trip.destination_id, nights);
    const user = await store.auth.getUser();
    if (plan) await store.replaceItinerary(trip.id, planToItems(plan, trip.id, user?.id));
  }
}

// 여행의 여행지 정보: 목록에서 찾고, 없으면 여행에 저장해 둔 사본
export async function tripDest(trip) {
  // 여행에 저장된 사본에 좌표가 있으면 그걸로 바로 (위키 조회를 기다리지 않음)
  if (trip.destination?.lat != null) return { ...trip.destination };
  const d = await catalog.getDestination(trip.destination_id).catch(() => null);
  if (d && !d.good && trip.destination?.good?.length) d.good = trip.destination.good;
  return d || trip.destination || { id: trip.destination_id, name: trip.title, good: [], peak: [] };
}

/* ---------- 일정 편집 ---------- */

const ptKey = (p) => `${Number(p.lat).toFixed(5)},${Number(p.lng).toFixed(5)}`;
const timeKey = (t) => (t && /^\d{1,2}:\d{2}$/.test(t) ? t.padStart(5, '0') : '99:99');

// 하루치 장소들로 이동 구간을 다시 만든다: 시간순 정렬, 장소가 바뀔 때마다 이동 1개.
// 예전 이동 중 같은 출발·도착이 있으면 그 값(구글 계산 결과)을 그대로 쓰고, 없으면 어림값.
export function buildDay(stops, oldItems = []) {
  const ordered = stops.map((s, i) => ({ s, i })).sort((a, b) => timeKey(a.s.start_time).localeCompare(timeKey(b.s.start_time)) || a.i - b.i).map((x) => x.s);
  const old = new Map();
  oldItems.forEach((it, j) => {
    if (it.kind !== 'leg') return;
    const from = [...oldItems.slice(0, j)].reverse().find((x) => x.kind === 'stop' && x.lat != null);
    const to = oldItems.slice(j + 1).find((x) => x.kind === 'stop' && x.lat != null);
    if (from && to) old.set(`${ptKey(from)}>${ptKey(to)}`, it);
  });
  const rows = [];
  let last = null;
  for (const st of ordered) {
    if (last && st.lat != null && haversineKm(last, st) > 0.05) {
      const prev = old.get(`${ptKey(last)}>${ptKey(st)}`);
      rows.push(prev ? { ...prev } : { kind: 'leg', ...estimateLeg(last, st), route_polyline: null, travel_estimated: true });
    }
    rows.push({ ...st, kind: 'stop' });
    if (st.lat != null) last = st;
  }
  return rows;
}

export async function saveDay(tripId, day, stops) {
  const user = await store.auth.getUser();
  const items = await store.getItinerary(tripId);
  const others = items.filter((i) => i.day !== day);
  const oldDay = items.filter((i) => i.day === day);
  const rows = buildDay(stops, oldDay).map((r, i) => stamp({ ...r, id: undefined, trip_id: tripId, day, sort: i }, user?.id));
  await store.replaceItinerary(tripId, [...others, ...rows]);
  return rows;
}

// 여러 날 일정을 한 번에 바꾸기 (자동 일정 짜기)
export async function replaceAllDays(tripId, daysStops) {
  const user = await store.auth.getUser();
  const rows = [];
  daysStops.forEach((stops, i) => {
    buildDay(stops.map((s) => ({ ...s, kind: 'stop' }))).forEach((r, j) => rows.push(stamp({ ...r, id: undefined, trip_id: tripId, day: i + 1, sort: j }, user?.id)));
  });
  await store.replaceItinerary(tripId, rows);
}

// 공유받은 여행인가 (내가 만든 게 아니면 보기 전용 — 경비·기록은 내 것으로 적을 수 있음)
export const isGuestTrip = (trip) => !!(trip?.owner_id && globalThis.__uid && trip.owner_id !== globalThis.__uid);
