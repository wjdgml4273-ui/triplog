// Cloudflare Pages Function: GET /api/resolve?u=<구글 지도 짧은 링크> → { url: 긴 주소 }
import { resolveMapsLink } from '../../server/resolve.js';

export async function onRequestGet({ request }) {
  const u = new URL(request.url).searchParams.get('u');
  const url = await resolveMapsLink(u).catch(() => null);
  if (!url) return Response.json({ error: '구글 지도 링크가 아니에요' }, { status: 400 });
  return Response.json({ url }, { headers: { 'cache-control': 'public, max-age=86400' } });
}
