// 편명 + 날짜 → 출발·도착 공항과 현지 시각 (AeroDataBox, RapidAPI 무료 요금제)
// 키(AERODATABOX_KEY)는 Cloudflare 비밀값에만 둔다. 없으면 null → 화면은 '편명 조회 준비 중'.
const pick = (t) => (String(t || '').match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/) || []);

export async function lookupFlight(no, date, key) {
  if (!key) return null;
  const n = String(no || '').toUpperCase().replace(/\s/g, '');
  if (!/^[A-Z0-9]{2}\d{1,4}$/.test(n) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('편명이나 날짜 형식이 맞지 않아요.');
  const r = await fetch(`https://aerodatabox.p.rapidapi.com/flights/number/${n}/${date}?withAircraftImage=false&withLocation=false&dateLocalRole=Departure`, {
    headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': 'aerodatabox.p.rapidapi.com' },
  });
  if (r.status === 204 || r.status === 404) throw new Error(`${n} 편을 ${date}에 찾지 못했어요.`);
  if (!r.ok) throw new Error(`편명 조회 실패 (${r.status})`);
  const list = await r.json();
  const f = Array.isArray(list) ? list[0] : null;
  if (!f) throw new Error(`${n} 편을 ${date}에 찾지 못했어요.`);
  const dep = pick(f.departure?.scheduledTime?.local), arr = pick(f.arrival?.scheduledTime?.local);
  return {
    flight_no: n,
    airline: f.airline?.name || null,
    from: f.departure?.airport?.iata || null,
    to: f.arrival?.airport?.iata || null,
    date: dep[1] || date,
    depart: dep[2] || null,
    arrive: arr[2] || null,
    arrive_date: arr[1] || null,
  };
}
