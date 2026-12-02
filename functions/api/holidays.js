// Cloudflare Pages Function: GET /api/holidays?year=2027
// 키는 Pages 환경 변수 PUBLIC_DATA_API_KEY (비밀값으로 저장). 결과는 30일 캐시.
import { fetchHolidays, parseYear } from '../../server/holidays.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const year = parseYear(request.url);
  if (!year) return json({ error: 'year 값이 필요해요' }, 400);

  const cache = caches.default;
  const cacheKey = new Request(`https://cache.local/holidays/${year}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  try {
    const holidays = await fetchHolidays(year, env.PUBLIC_DATA_API_KEY);
    const res = json({ year, holidays, source: 'data.go.kr' }, 200, 2592000);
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
