// 한국 공휴일 조회 — 공공데이터포털 한국천문연구원 특일정보(getRestDeInfo).
// 회사 ERP(services/holiday_api.py)와 같은 API·같은 키를 쓴다.
// 키는 서버(Cloudflare Pages Functions / 개발 서버)에만 두고 브라우저로 보내지 않는다.
const BASE = 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo';

export async function fetchHolidays(year, apiKey) {
  if (!apiKey) throw new Error('공공데이터포털 키(PUBLIC_DATA_API_KEY)가 없어요');
  const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
  const parts = await Promise.all(months.map(async (m) => {
    const q = new URLSearchParams({ solYear: String(year), solMonth: m, _type: 'json', numOfRows: '30', pageNo: '1' });
    // 포털 키는 이미 인코딩된 경우가 많아 다시 인코딩하지 않고 붙인다 (ERP와 같은 방식)
    const res = await fetch(`${BASE}?${q}&serviceKey=${apiKey}`);
    if (!res.ok) throw new Error(`공휴일 API HTTP ${res.status}`);
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('공휴일 API 응답 오류 (서비스키 확인)'); }
    const header = data?.response?.header || {};
    if (header.resultCode && header.resultCode !== '00') throw new Error(`공휴일 API 오류: ${header.resultMsg || header.resultCode}`);
    let item = data?.response?.body?.items?.item;
    if (!item) return [];
    if (!Array.isArray(item)) item = [item];
    return item
      .filter((it) => String(it.isHoliday) === 'Y' && String(it.locdate).length === 8)
      .map((it) => {
        const d = String(it.locdate);
        return [`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, it.dateName || '공휴일'];
      });
  }));
  return Object.fromEntries(parts.flat());
}

export function parseYear(url) {
  const y = Number(new URL(url, 'http://x').searchParams.get('year'));
  if (!Number.isInteger(y) || y < 2000 || y > 2100) return null;
  return y;
}
