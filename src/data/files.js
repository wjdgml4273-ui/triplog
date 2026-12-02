// 예약 서류·여행 사진
//   1) 이 기기의 IndexedDB에 저장 (인터넷 없이도 열림)
//   2) 계정 모드면 Supabase 파일 저장소(trip-files)에도 올려 폰·PC 어디서나 보이게 한다
//      경로: <내 계정 id>/<여행 id>/<파일 id> — 내 폴더만 읽고 쓸 수 있다 (저장소 규칙)
//   인터넷이 없을 때 올린 파일은 '안 올라감' 표시를 해 두고 연결되면 다시 올린다.
import { MODE } from '../config.js';
const DB = 'triplog-files';
const STORE = 'docs';
const PHOTOS = 'photos';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('trip', 'trip_id');
      if (!db.objectStoreNames.contains(PHOTOS)) db.createObjectStore(PHOTOS, { keyPath: 'id' }).createIndex('trip', 'trip_id');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const tx = async (mode, fn, store = STORE) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
  });
};


/* ---------- 계정 파일 저장소 ---------- */
const BUCKET = 'trip-files';
let _sb;
async function cloud() {
  if (MODE !== 'supabase') return null;
  if (_sb === undefined) {
    const { store } = await import('./store.js');
    _sb = store.client || null;
  }
  if (!_sb) return null;
  const { data } = await _sb.auth.getSession();
  const uid = data.session?.user?.id;
  return uid ? { sb: _sb, uid } : null;
}
const pathOf = (c, row) => `${c.uid}/${row.trip_id}/${row.id}`;

async function upload(row, storeName) {
  const c = await cloud();
  if (!c || !navigator.onLine) return false;
  try {
    const path = pathOf(c, row);
    const up = await c.sb.storage.from(BUCKET).upload(path, row.blob, { upsert: true, contentType: row.type || 'image/jpeg' });
    if (up.error) throw up.error;
    const meta = {
      id: row.id, trip_id: row.trip_id, kind: row.kind || '사진', title: row.title || row.name, file_path: path,
      name: row.name, mime: row.type || 'image/jpeg', size: row.size, is_photo: storeName === PHOTOS, taken_on: row.date || null, best: !!row.best,
    };
    const ins = await c.sb.from('documents').upsert(meta);
    if (ins.error) throw ins.error;
    return true;
  } catch (err) {
    console.warn('파일을 계정에 못 올렸어요 (나중에 다시)', err);
    return false;
  }
}

// 계정에만 있는 파일 목록 (다른 기기에서 올린 것)
async function remoteList(tripId, photos) {
  const c = await cloud();
  if (!c || !navigator.onLine) return [];
  let q = c.sb.from('documents').select('*').eq('is_photo', photos);
  if (tripId) q = q.eq('trip_id', tripId);
  const { data, error } = await q;
  if (error) { console.warn(error); return []; }
  return data.map((d) => ({
    id: d.id, trip_id: d.trip_id, kind: d.kind, title: d.title, name: d.name, type: d.mime, size: d.size,
    date: d.taken_on, best: d.best, created_at: d.created_at, remote: d.file_path,
  }));
}
async function remoteRemove(id) {
  const c = await cloud();
  if (!c) return;
  const { data } = await c.sb.from('documents').select('file_path').eq('id', id).maybeSingle();
  if (data?.file_path) await c.sb.storage.from(BUCKET).remove([data.file_path]);
  await c.sb.from('documents').delete().eq('id', id);
}
// 계정에서 받아 이 기기에도 저장
async function download(meta, storeName) {
  const c = await cloud();
  if (!c || !meta.remote) return null;
  const { data, error } = await c.sb.storage.from(BUCKET).download(meta.remote);
  if (error) throw new Error('파일을 받지 못했어요');
  const { remote, ...rest } = meta;
  await tx('readwrite', (s) => s.put({ ...rest, blob: data, synced: true }), storeName);
  return data;
}
const merge = (local, remote) => [...local, ...remote.filter((r) => !local.some((l) => l.id === r.id))];

// 못 올린 파일 다시 올리기 (앱 시작·인터넷 연결 때)
export async function syncFiles() {
  if (!(await cloud())) return;
  for (const name of [STORE, PHOTOS]) {
    const all = await tx('readonly', (s) => s.getAll(), name);
    for (const row of all.filter((r) => r.synced === false)) {
      if (await upload(row, name)) await tx('readwrite', (s) => s.put({ ...row, synced: true }), name);
    }
  }
}
if (typeof window !== 'undefined') window.addEventListener('online', () => syncFiles().catch(() => {}));

export const DOC_KINDS = ['항공권', '숙소', '보험', '투어·입장권', '여권 사본', '기타'];

export async function listDocs(tripId) {
  const all = await tx('readonly', (s) => (tripId ? s.index('trip').getAll(tripId) : s.getAll()));
  const local = all.map(({ blob, ...meta }) => meta);
  return merge(local, await remoteList(tripId, false)).sort((a, b) => a.created_at.localeCompare(b.created_at));
}
export async function addDoc(tripId, kind, file, title) {
  const row = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    trip_id: tripId, kind, title: title || file.name, name: file.name, type: file.type, size: file.size,
    created_at: new Date().toISOString(), blob: file,
  };
  row.synced = MODE === 'supabase' ? await upload(row, STORE) : true;
  await tx('readwrite', (s) => s.put(row));
  return row;
}
export async function getDocBlob(id, meta) {
  const row = await tx('readonly', (s) => s.get(id));
  if (row?.blob) return row.blob;
  return meta?.remote ? download(meta, STORE) : null;
}
export async function removeDoc(id) { await tx('readwrite', (s) => s.delete(id)); await remoteRemove(id).catch(() => {}); }
export async function removeTripDocs(tripId) {
  const docs = await listDocs(tripId);
  for (const d of docs) await removeDoc(d.id);
  await removeTripPhotos(tripId);
}
export const isOnlyRemote = (meta) => !!meta.remote;

/* ---------- 여행 사진 (다녀온 후 기록) ---------- */

// 긴 변 1600px, JPEG로 줄여 저장 (휴대폰 사진 한 장 3~5MB → 300KB 안팎)
async function shrink(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob((b) => r(b || file), 'image/jpeg', 0.82));
  } catch {
    return file;
  }
}

export async function addPhoto(tripId, date, file) {
  const blob = await shrink(file);
  const row = { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()), trip_id: tripId, date, name: file.name, type: 'image/jpeg', size: blob.size, best: false, created_at: new Date().toISOString(), blob };
  row.synced = MODE === 'supabase' ? await upload(row, PHOTOS) : true;
  await tx('readwrite', (s) => s.put(row), PHOTOS);
  return row;
}
const remotePhotos = new Map(); // id → 계정에만 있는 사진 정보 (photoUrl에서 받을 때 씀)
export async function listPhotos(tripId) {
  const all = await tx('readonly', (s) => s.index('trip').getAll(tripId), PHOTOS);
  const remote = await remoteList(tripId, true);
  remote.forEach((r) => remotePhotos.set(r.id, r));
  const list = merge(all.map(({ blob, ...m }) => m), remote);
  return list.sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.created_at.localeCompare(b.created_at));
}
export async function photoUrl(id) {
  const row = await tx('readonly', (s) => s.get(id), PHOTOS);
  if (row?.blob) return URL.createObjectURL(row.blob);
  const meta = remotePhotos.get(id);
  const blob = meta ? await download(meta, PHOTOS).catch(() => null) : null;
  return blob ? URL.createObjectURL(blob) : null;
}
export async function setBestPhoto(tripId, id) {
  const all = await tx('readonly', (s) => s.index('trip').getAll(tripId), PHOTOS);
  let best = false;
  await tx('readwrite', (s) => { for (const r of all) { r.best = r.id === id ? !r.best : false; if (r.id === id) best = r.best; s.put(r); } }, PHOTOS);
  const c = await cloud();
  if (c) {
    await c.sb.from('documents').update({ best: false }).eq('trip_id', tripId).eq('is_photo', true);
    if (best) await c.sb.from('documents').update({ best: true }).eq('id', id);
  }
}
export async function removePhoto(id) { await tx('readwrite', (s) => s.delete(id), PHOTOS); await remoteRemove(id).catch(() => {}); }
export async function removeTripPhotos(tripId) {
  for (const p of await listPhotos(tripId)) await removePhoto(p.id);
}
