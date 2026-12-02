// /api/ics?d=<base64url> → 캘린더 파일 그대로 돌려주기 (내용은 저장하지 않음)
export function icsResponseBody(url) {
  const d = new URL(url, 'http://x').searchParams.get('d') || '';
  if (!d || d.length > 200000) return null;
  const b64 = d.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((d.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const text = new TextDecoder().decode(bytes);
  return text.startsWith('BEGIN:VCALENDAR') ? text : null;
}
export const ICS_HEADERS = { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="triplog.ics"', 'cache-control': 'no-store' };
