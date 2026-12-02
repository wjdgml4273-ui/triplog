// Cloudflare Pages Function: GET /api/flight?no=VJ975&date=2027-02-27
import { lookupFlight } from '../../server/flight.js';

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  if (!env.AERODATABOX_KEY) return Response.json({ error: '편명 조회 키가 아직 없어요' }, { status: 503 });
  try {
    const cache = caches.default;
    const hit = await cache.match(request);
    if (hit) return hit;
    const data = await lookupFlight(u.searchParams.get('no'), u.searchParams.get('date'), env.AERODATABOX_KEY);
    const res = Response.json(data, { headers: { 'cache-control': 'public, max-age=21600' } });
    await cache.put(request, res.clone());
    return res;
  } catch (err) {
    return Response.json({ error: err.message }, { status: 400 });
  }
}
