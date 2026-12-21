// 보기 전용 링크(#/s/<토큰>): 로그인 없이 여행 하나를 읽기만 한다.
//   서버의 shared_trip(토큰) 함수가 여행과 일정·숙소·예약…을 한 번에 돌려주고,
//   그 사본으로 '읽기만 되는 저장소'를 만들어 평소 화면(일정·항공·숙소·예산·준비)을 그대로 쓴다.
import { createClient } from '@supabase/supabase-js';
import { env } from '../config.js';
import { summarize } from './store.js';

const KEY = 'triplog:share';
export const shareToken = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
export const setShareToken = (t) => { try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch { /* */ } };

export async function fetchShared(tok) {
  const sb = createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc('shared_trip', { tok });
  if (error) throw new Error(/function|does not exist|schema cache/i.test(error.message) ? '지금은 이 링크를 열 수 없어요. 보낸 사람에게 다시 받아 주세요.' : error.message);
  if (!data) throw new Error('링크가 꺼졌거나 잘못된 링크예요.');
  return data;
}

const RO = () => { throw new Error('보기 전용 링크라서 고칠 수 없어요.'); };
const VIEWER = { id: 'share-viewer', name: '보기 전용', email: null, provider: 'share' };

export function createSnapshotAdapter(snap) {
  const trip = snap.trip;
  const rows = (t) => snap[t] || [];
  return {
    mode: 'share',
    async init() {},
    auth: { async getUser() { return VIEWER; }, onChange() { return () => {}; }, signOut: async () => { setShareToken(null); location.hash = '#/login'; location.reload(); } },
    async listTrips() { return [trip]; },
    async getTrip(id) { return id === trip.id ? trip : null; },
    async getItinerary(id) { return id === trip.id ? rows('itinerary_items') : []; },
    async list(table, id) { return id === trip.id ? rows(table) : []; },
    async listDateOptions(id) { return id === trip.id ? rows('date_options') : []; },
    async tripCounts() { return summarize({ stays: rows('stays'), flights: rows('flight_prices'), tasks: rows('tasks') }); },
    async listSavedPlaces() { return []; },
    async family() { return null; },
    createTrip: RO, updateTrip: RO, deleteTrip: RO, addItineraryItems: RO, replaceItinerary: RO, addDateOption: RO, updateDateOption: RO,
    deleteDateOption: RO, insertMany: RO, insert: RO, patch: RO, remove: RO, toggleSavedDestination: RO, setFamily: RO, setDisplayName: RO, shareTrip: RO,
  };
}
