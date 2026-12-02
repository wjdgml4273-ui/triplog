// Cloudflare Pages Function: GET /api/country-safety?iso=VN — 외교부 입국요건·여행경보 (7일 캐시)
import { fetchCountrySafety, parseIso } from '../../server/mofa.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const iso = parseIso(request.url);
  if (!iso) return json({ error: 'iso 값이 필요해요' }, 400);
  const cache = caches.default;
  const cacheKey = new Request(`https://cache.local/safety/${iso}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  try {
    const data = await fetchCountrySafety(iso, env.PUBLIC_DATA_API_KEY);
    const res = json(data, 200, 604800);
    waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  } catch (err) {
    return json({ error: err.message }, 502);
  }
}

function json(body, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  });
}
