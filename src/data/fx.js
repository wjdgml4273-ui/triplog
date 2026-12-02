// 환율 — open.er-api.com (무료·키 없음, 하루 한 번 갱신). 12시간 이 기기에 저장, 인터넷 없으면 마지막 값.
const KEY = 'ourtrip:fx:v1';
const TTL = 12 * 3600000;

export async function getRates() {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(KEY)); } catch { /* 없음 */ }
  if (cached && Date.now() - cached.at < TTL) return cached;
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/KRW');
    const body = await res.json();
    if (body.result !== 'success') throw new Error('환율 응답 오류');
    const v = { at: Date.now(), date: body.time_last_update_utc, rates: body.rates };
    localStorage.setItem(KEY, JSON.stringify(v));
    return v;
  } catch (err) {
    if (cached) return { ...cached, stale: true };
    throw err;
  }
}

// rates: 1원 = rates[CUR] 현지 돈
export const toKrw = (amount, cur, rates) => (cur === 'KRW' ? amount : rates?.[cur] ? Math.round(amount / rates[cur]) : null);

export function currencyCode(text) {
  const m = String(text || '').match(/\(([A-Z]{3})\)/);
  return m ? m[1] : null;
}
