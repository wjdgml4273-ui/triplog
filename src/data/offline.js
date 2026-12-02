// 빠른 화면 + 오프라인 대비 (계정 모드): 서버에서 읽은 여행 데이터를 이 기기에 사본으로 둔다.
//   - 읽기: 사본이 있으면 즉시 사본으로 화면을 그리고, 뒤에서 서버 값을 받아 바뀌었으면 화면을 다시 그린다
//           (사본이 없으면 서버를 기다린다, 인터넷이 없으면 사본)
//   - 쓰기: 할 일 체크·경비·기록 같은 insert/patch/remove는 인터넷이 없으면 대기열에 넣고
//           화면에는 바로 반영, 인터넷이 돌아오면 순서대로 서버에 보낸다
//   - 여행 만들기·일정 통째로 바꾸기 같은 큰 변경은 인터넷이 있을 때만
import { toast } from '../ui/util.js';

const P = 'triplog:off:';
const OUTBOX = 'triplog:outbox:v1';
const READS = ['listTrips', 'getTrip', 'listDateOptions', 'getItinerary', 'list', 'tripCounts', 'listSavedPlaces'];

const ck = (method, args) => P + method + ':' + args.map((a) => String(a)).join(':');
const get = (k) => { try { const v = localStorage.getItem(k); return v == null ? undefined : JSON.parse(v); } catch { return undefined; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 공간 부족: 사본 없이 진행 */ } };

export const isNetErr = (err) => !navigator.onLine || /fetch|network|load failed|timeout|offline/i.test(String(err?.message || err));
const outbox = () => get(OUTBOX) || [];
export const pendingCount = () => outbox().length;

// 사본 목록 안에서 같은 id 행을 고친다 (화면에 바로 보이게)
function applyLocal(op) {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(`${P}list:${op.table}:`)) continue;
    const rows = get(k);
    if (!Array.isArray(rows)) continue;
    let next = rows;
    if (op.kind === 'patch') next = rows.map((r) => (r.id === op.id ? { ...r, ...op.patch } : r));
    if (op.kind === 'remove') next = rows.filter((r) => r.id !== op.id);
    if (next !== rows) put(k, next);
  }
  if (op.kind === 'insert') {
    // 사본이 있는 목록에만 덧붙인다 (없으면 다음에 서버에서 통째로 받음)
    const k = `${P}list:${op.table}:${op.row.trip_id}`;
    const cur = get(k);
    if (Array.isArray(cur)) put(k, [...cur, op.row]);
  }
}

// 사본을 지운다 (큰 변경 뒤: 다음 읽기는 서버에서)
const drop = (...prefixes) => Object.keys(localStorage).filter((k) => prefixes.some((p) => k.startsWith(P + p))).forEach((k) => localStorage.removeItem(k));

// 뒤에서 받은 값이 사본과 다르면 화면에 알린다 (한 번에 모아서)
let changeTimer = null;
const announce = () => {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => window.dispatchEvent(new CustomEvent('triplog:data-changed')), 120);
};

export function withOffline(adapter) {
  const wrapped = { ...adapter };
  const inflight = new Map();
  const fetchFresh = (m, args, key) => {
    if (inflight.has(key)) return inflight.get(key);
    const p = adapter[m](...args).then((v) => { put(key, v); return v; }).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
  for (const m of READS) {
    wrapped[m] = async (...args) => {
      const key = ck(m, args);
      const cached = get(key);
      if (cached !== undefined) {
        // 사본으로 바로 응답 + 뒤에서 확인
        if (navigator.onLine) {
          const before = JSON.stringify(cached);
          fetchFresh(m, args, key).then((v) => { if (JSON.stringify(v) !== before) announce(); }).catch(() => {});
        }
        return cached;
      }
      if (navigator.onLine) {
        try { return await fetchFresh(m, args, key); } catch (err) { if (!isNetErr(err)) throw err; }
      }
      throw new Error('인터넷이 끊겨 있고, 이 화면은 아직 이 기기에 저장된 적이 없어요.');
    };
  }

  const queueOr = (kind, run) => async (table, a, b) => {
    const op = kind === 'insert' ? { kind, table, row: a } : kind === 'patch' ? { kind, table, id: a, patch: b } : { kind, table, id: a };
    if (navigator.onLine) {
      try {
        const res = await run(table, a, b);
        applyLocal(kind === 'insert' ? { ...op, row: res } : op);
        drop('tripCounts:');
        return res;
      } catch (err) {
        if (!isNetErr(err)) throw err;
      }
    }
    // 인터넷 없음 → 대기열 (insert는 id를 미리 정해 두어야 나중 수정이 같은 행을 가리킨다)
    if (kind === 'insert' && !op.row.id) op.row = { ...op.row, id: crypto.randomUUID(), created_at: new Date().toISOString() };
    put(OUTBOX, [...outbox(), op]);
    applyLocal(op);
    drop('tripCounts:');
    return kind === 'insert' ? op.row : kind === 'patch' ? { id: a, ...b } : undefined;
  };
  wrapped.insert = queueOr('insert', adapter.insert);
  wrapped.patch = queueOr('patch', adapter.patch);
  wrapped.remove = queueOr('remove', adapter.remove);

  // 큰 변경은 오프라인이면 분명하게 알려 준다
  // 바뀌는 사본: 어떤 읽기 결과가 낡게 되는지
  const STALE = {
    createTrip: () => ['listTrips'],
    updateTrip: (id) => ['listTrips', `getTrip:${id}`],
    deleteTrip: (id) => ['listTrips', `getTrip:${id}`],
    replaceItinerary: (tripId) => [`getItinerary:${tripId}`],
    addItineraryItems: () => ['getItinerary:'],
    addDateOption: () => ['listDateOptions:'],
    updateDateOption: () => ['listDateOptions:'],
    deleteDateOption: () => ['listDateOptions:'],
    toggleSavedDestination: () => ['listSavedPlaces'],
    insertMany: (table) => [`list:${table}:`, 'tripCounts:'],
  };
  for (const m of Object.keys(STALE)) {
    if (!adapter[m]) continue;
    wrapped[m] = async (...args) => {
      if (!navigator.onLine) throw new Error('인터넷이 연결되면 할 수 있어요.');
      const res = await adapter[m](...args);
      drop(...STALE[m](...args));
      // 여행 정보는 바로 새 값으로 (다음 화면이 서버를 기다리지 않게)
      if (m === 'updateTrip' && res?.id) put(ck('getTrip', [res.id]), res);
      return res;
    };
  }

  // 로그아웃하면 이 기기의 사본도 지운다
  wrapped.auth = { ...adapter.auth, async signOut() {
    await adapter.auth.signOut();
    Object.keys(localStorage).filter((k) => k.startsWith(P) || k === OUTBOX).forEach((k) => localStorage.removeItem(k));
  } };

  let flushing = false;
  wrapped.flush = async () => {
    if (flushing || !navigator.onLine) return;
    flushing = true;
    try {
      let q = outbox();
      const total = q.length;
      while (q.length) {
        const op = q[0];
        try {
          if (op.kind === 'insert') await adapter.insert(op.table, op.row);
          if (op.kind === 'patch') await adapter.patch(op.table, op.id, op.patch);
          if (op.kind === 'remove') await adapter.remove(op.table, op.id);
        } catch (err) {
          if (isNetErr(err)) break;
          console.warn('보내지 못한 변경을 건너뜀', op, err); // 서버가 거부한 변경(이미 지운 행 등)
        }
        q = q.slice(1);
        put(OUTBOX, q);
      }
      if (total && !q.length) toast(`인터넷이 연결돼 저장 못 했던 ${total}건을 올렸어요`);
    } finally { flushing = false; }
  };
  window.addEventListener('online', () => wrapped.flush());
  return wrapped;
}
