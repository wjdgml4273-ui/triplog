// 구글 지도 짧은 공유 링크(maps.app.goo.gl) → 긴 주소. 구글 지도 주소만 다룬다 (다른 곳은 거절).
const OK = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|(www\.)?google\.[a-z.]+|maps\.google\.[a-z.]+|consent\.google\.com)\//i;

export async function resolveMapsLink(u) {
  let url = String(u || '');
  if (!OK.test(url)) return null;
  for (let i = 0; i < 6; i++) {
    const r = await fetch(url, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' } });
    const loc = r.headers.get('location');
    if (!loc) break;
    const next = new URL(loc, url).toString();
    // 동의 화면으로 가면 원래 주소(continue=)를 꺼낸다
    const cont = next.includes('consent.google') ? new URL(next).searchParams.get('continue') : null;
    url = cont || next;
    if (!OK.test(url)) return null;
    if (/google\.[a-z.]+\/maps/i.test(url)) break;
  }
  return url;
}
