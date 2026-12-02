// Cloudflare Pages Function: GET /api/ics?d=… — 앱이 만든 캘린더 내용을 캘린더 파일로 돌려준다
import { icsResponseBody, ICS_HEADERS } from '../../server/ics.js';

export function onRequestGet({ request }) {
  const body = icsResponseBody(request.url);
  if (!body) return new Response('잘못된 요청', { status: 400 });
  return new Response(body, { headers: ICS_HEADERS });
}
