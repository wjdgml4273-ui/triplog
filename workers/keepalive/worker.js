// Supabase 무료 프로젝트는 7일간 요청이 없으면 일시정지된다.
// 이 Worker가 매일 한 번 가벼운 조회를 보내 깨워 둔다. (Cloudflare Workers 무료 범위)
export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(ping(env));
  },
  // 브라우저로 Worker 주소를 열면 수동으로 한 번 실행된다
  async fetch(_req, env) {
    const r = await ping(env);
    return new Response(r, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
  },
};

async function ping(env) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/countries?select=code&limit=1`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` },
  });
  return `${new Date().toISOString()} supabase ${res.status}`;
}
