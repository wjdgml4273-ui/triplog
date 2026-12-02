// Supabase 모드. .env(또는 Cloudflare Pages 환경 변수)에 주소와 키를 넣으면 이 파일이 쓰인다.
// 테이블 구조는 supabase/schema.sql 참고. owner_id는 DB가 로그인한 사람으로 자동으로 채운다.
import { createClient } from '@supabase/supabase-js';
import { env } from '../config.js';
import { summarize } from './store.js';

export async function createSupabaseAdapter() {
  const sb = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  });

  const toUser = (u) => u && {
    id: u.id,
    email: u.email,
    name: u.user_metadata?.full_name || u.user_metadata?.name || (u.email || '').split('@')[0],
    avatar: u.user_metadata?.avatar_url || null,
    provider: u.app_metadata?.provider || 'email',
  };
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  // 공통 칸 중 owner_id는 DB 기본값(auth.uid())에 맡긴다
  const strip = (row) => { const { owner_id, ...rest } = row; return rest; };
  // 여러 행을 한 번에 넣을 때, 어떤 행에 없는 칸은 null로 들어간다 → 빈칸 안 되는 칸은 기본값을 채워 보낸다
  const itemRow = (row) => ({ ...strip(row), travel_estimated: row.travel_estimated ?? true });

  return {
    mode: 'supabase',
    client: sb,
    async init() { await sb.auth.getSession(); },
    auth: {
      async getUser() {
        const { data } = await sb.auth.getSession();
        return toUser(data.session?.user);
      },
      async signInWithGoogle() {
        must(await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/' } }));
      },
      // 이메일 + 비밀번호 (메일을 보내지 않아서 아이폰 홈 화면 앱 안에서도 그대로 로그인됨)
      async signInWithPassword(email, password) {
        must(await sb.auth.signInWithPassword({ email, password }));
      },
      async signUpWithPassword(email, password) {
        const data = must(await sb.auth.signUp({ email, password }));
        if (!data.session) throw new Error('가입은 됐지만 메일 확인이 켜져 있어요. Supabase > Authentication > Sign In / Providers > Email에서 "Confirm email"을 끄고 다시 로그인하세요.');
      },
      async signOut() { await sb.auth.signOut(); },
      onChange(cb) {
        const { data } = sb.auth.onAuthStateChange((_e, session) => cb(toUser(session?.user)));
        return () => data.subscription.unsubscribe();
      },
    },
    async listTrips() {
      return must(await sb.from('trips').select('*').order('start_date', { ascending: true, nullsFirst: false }));
    },
    async getTrip(id) { return must(await sb.from('trips').select('*').eq('id', id).maybeSingle()); },
    async createTrip(fields) { return must(await sb.from('trips').insert(strip(fields)).select().single()); },
    async updateTrip(id, patch) { return must(await sb.from('trips').update(patch).eq('id', id).select().single()); },
    async deleteTrip(id) { await import('./files.js').then((m) => m.removeTripDocs(id)).catch(() => {}); must(await sb.from('trips').delete().eq('id', id)); },
    async addItineraryItems(rows) { if (rows.length) must(await sb.from('itinerary_items').insert(rows.map(itemRow))); },
    async replaceItinerary(tripId, rows) {
      must(await sb.from('itinerary_items').delete().eq('trip_id', tripId));
      if (rows.length) must(await sb.from('itinerary_items').insert(rows.map(itemRow)));
    },
    async listDateOptions(tripId) {
      return must(await sb.from('date_options').select('*').eq('trip_id', tripId).order('start_date'));
    },
    async addDateOption(fields) { return must(await sb.from('date_options').insert(strip(fields)).select().single()); },
    async updateDateOption(id, patch) { return must(await sb.from('date_options').update(patch).eq('id', id).select().single()); },
    async deleteDateOption(id) { must(await sb.from('date_options').delete().eq('id', id)); },
    async getItinerary(tripId) {
      return must(await sb.from('itinerary_items').select('*').eq('trip_id', tripId).order('day').order('sort'));
    },
    async list(table, tripId) {
      return must(await sb.from(table).select('*').eq('trip_id', tripId).order('created_at'));
    },
    async insertMany(table, rows) { if (rows.length) must(await sb.from(table).insert(rows.map(strip))); },
    async insert(table, fields) { return must(await sb.from(table).insert(strip(fields)).select().single()); },
    async patch(table, id, patch) { return must(await sb.from(table).update(patch).eq('id', id).select().single()); },
    async remove(table, id) { must(await sb.from(table).delete().eq('id', id)); },
    async tripCounts(tripId) {
      const get = async (table, cols) => must(await sb.from(table).select(cols).eq('trip_id', tripId));
      const [stays, flights, tasks] = await Promise.all([
        get('stays', 'id,name,picked'), get('flight_prices', 'id,price_krw,booked'), get('tasks', 'id,done'),
      ]);
      return summarize({ stays, flights, tasks });
    },
    async listSavedPlaces() { return must(await sb.from('saved_places').select('*')); },
    async toggleSavedDestination(destId) {
      const found = must(await sb.from('saved_places').select('id').eq('destination_id', destId).maybeSingle());
      if (found) { must(await sb.from('saved_places').delete().eq('id', found.id)); return false; }
      must(await sb.from('saved_places').insert({ destination_id: destId }));
      return true;
    },
  };
}
