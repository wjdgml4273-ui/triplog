// 일정 메모에 적어 둔 비용(💰2인 약 35만 동, 입장권 1인 95만 동 → 2인 190만 동 …)을 찾아
// 예산 항목(식비·교통·투어·입장료·쇼핑·기타)별로 모은다. 예산 화면의 '근거'가 된다.

const UNITS = [
  [/동|vnd|₫/i, 'VND'], [/원|krw|₩/i, 'KRW'], [/바트|thb|฿/i, 'THB'], [/엔|jpy|¥/i, 'JPY'],
  [/페소|php|₱/i, 'PHP'], [/루피아|idr/i, 'IDR'], [/위안|cny/i, 'CNY'], [/링깃|myr/i, 'MYR'],
  [/대만\s*달러|twd|ntd/i, 'TWD'], [/싱가포르\s*달러|sgd/i, 'SGD'], [/달러|usd|\$/i, 'USD'],
];
const unitOf = (s) => UNITS.find(([re]) => re.test(s))?.[1] || null;

// 금액 바로 앞에 나온 낱말로 항목을 정한다 (가장 가까운 낱말이 이김)
const CATS = [
  ['교통', /그랩|grab|택시|차량|픽업|샌딩|버스|페리|배편|렌터|기사|툭툭|오토바이|기차|지하철|이동/gi],
  ['투어·입장료', /입장|티켓|쇼|공연|투어|케이블카|체험|클래스|관람|이용권|패스/gi],
  ['쇼핑', /기념품|마트|쇼핑|선물|시장 구경|면세/gi],
  ['기타', /마사지|스파|spa|팁|네일|사진/gi],
  ['식비', /점심|저녁|아침|조식|브런치|식사|식당|해산물|야시장|커피|카페|쌀국수|분꿰|반쎄오|맥주|디저트|간식|술|음료|레스토랑|먹/gi],
];
const BY_ITEM = { 식사: '식비', 관광: '투어·입장료', 이동: '교통', 숙소: '기타' };

// "15만", "2인 약 35만", "110~130만", "1만5천" → 숫자(원 단위 아님, 그 나라 돈)
const AMT = /(?:(\d+)\s*인\s*)?(?:약\s*)?(\d+(?:[.,]\d+)?)(?:\s*~\s*(\d+(?:[.,]\d+)?))?\s*(만|천)(?:\s*(\d+)\s*천)?/g;

export function costsFromItem(item, { people = 2, defaultUnit = null } = {}) {
  const text = String(item.note || '');
  if (!/\d\s*(만|천)/.test(text)) return [];
  const found = [...text.matchAll(AMT)].map((m) => {
    const mul = m[4] === '만' ? 10000 : 1000;
    const lo = parseFloat(m[2].replace(',', '.')) * mul + (m[5] ? Number(m[5]) * 1000 : 0);
    const hi = m[3] ? parseFloat(m[3].replace(',', '.')) * mul : null;
    return { at: m.index, end: m.index + m[0].length, raw: m[0], per: m[1] ? Number(m[1]) : null, lo, hi };
  });
  const out = [];
  let carry = null; // 화살표로 건너뛴 앞 금액의 위치 (항목·설명은 거기 앞 글에서)
  for (let i = 0; i < found.length; i++) {
    const a = found[i];
    // "1인 95만 동 → 2인 190만 동": 화살표 앞(1인 값)은 건너뛰고 뒤의 합계만
    const between = text.slice(a.end, found[i + 1]?.at ?? a.end);
    if (found[i + 1] && /→|->|=/.test(between) && between.length < 12) { carry ??= a; continue; }
    const head = carry || a;
    carry = null;
    const prev = found[found.indexOf(head) - 1];
    const win = text.slice(Math.max(prev ? prev.end : 0, head.at - 50), head.at).replace(/💰/g, ' ');
    // 이 금액의 돈 단위: 바로 뒤 → 괄호·문장 끝까지 → 기본
    const after = text.slice(a.end, a.end + 4);
    const close = text.slice(a.end).search(/[).]/);
    const unit = unitOf(after) || unitOf(text.slice(a.end, a.end + (close > 0 ? close : 40))) || defaultUnit;
    // 항목: 금액 바로 앞 한 덩어리(쉼표·마침표·괄호·+ 로 나눈 마지막 조각)에서 먼저 찾고, 없으면 앞 글 전체에서 가장 가까운 낱말
    const clauses = win.split(/[.,(+]|\)\s|\s→\s/).map((x) => x.trim()).filter(Boolean);
    let cat = null, word = '', clause = clauses.at(-1) || '';
    // 금액에서 가까운 조각부터 거꾸로: 낱말이 든 첫 조각의 항목 (한 조각 안에서는 교통>투어>쇼핑>기타>식비 순)
    for (let k = clauses.length - 1; k >= 0 && !cat; k--) {
      for (const [c, re] of CATS) { const m = clauses[k].match(re); if (m) { cat = c; word = m[0]; if (k < clauses.length - 1) clause = clauses[k]; break; } }
    }
    cat ||= BY_ITEM[item.category] || '기타';
    const amount = a.hi || a.lo; // 범위면 넉넉하게 큰 값
    const forAll = a.per === 1 && people > 1 ? amount * people : amount; // 1인 값만 있으면 인원만큼
    const what = clause.replace(/\s*(약|\d+\s*인|\d+\s*인\s*약|동|입장권? \d.*)\s*$/, '').replace(/[()]/g, '').trim().slice(-26) || word;
    out.push({ cat, amount: forAll, unit, range: a.hi ? `${a.lo / 10000}~${a.hi / 10000}만` : null, per1: a.per === 1 && people > 1, what, raw: text.slice(head.at, a.end).trim() });
  }
  return out;
}

// 일정 전체 → 항목별 [{ day, time, title, what, amount, unit, krw }]
export function planCosts(items, { people = 2, defaultUnit = null, rates = null, toKrw } = {}) {
  const by = {};
  for (const it of items) {
    if (it.kind !== 'stop' && it.kind !== 'leg') continue;
    for (const c of costsFromItem({ ...it, category: it.category }, { people, defaultUnit })) {
      const krw = c.unit && rates ? toKrw(c.amount, c.unit, rates) : null;
      (by[c.cat] ||= []).push({ day: it.day, time: it.start_time || '', title: it.title, ...c, krw });
    }
  }
  for (const k of Object.keys(by)) by[k].sort((a, b) => a.day - b.day || String(a.time).localeCompare(String(b.time)));
  return by;
}
