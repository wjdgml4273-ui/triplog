// 일정 붙여넣기: 채팅·메모·표에 적힌 일정 글을 읽어 [{ day, time, cat, name, note }] 로 바꾼다.
// 받아들이는 모양 (섞여 있어도 된다)
//   표:   | **1일째 (2/12)** | 12:00 | 숙소 | `Novotel Phu Quoc Resort` | 짐 맡기고 점심 |
//         |  | 18:30 | 식사 | Sonasea Night Market | 걸어서 5분 |      ← 첫 칸이 비면 앞의 날짜 그대로
//   탭:   엑셀·구글 시트에서 복사한 줄 (칸이 탭으로 나뉨)
//   줄:   2일째 / Day 2 / 2/13 / 2월 13일  ← 날짜 줄 다음에
//         09:00 관광 Vinpearl Safari Phu Quoc - 15시 입장 마감
// 시간 대신 "오전·점심·저녁" 같은 말만 있으면 대략의 시각으로 바꾸고, 그 말은 메모 앞에 남긴다.

export const CATS = ['관광', '식사', '숙소', '이동'];

const CAT_WORDS = [
  ['식사', /^(식사|식당|맛집|밥|점심식사|저녁식사|카페|음식|레스토랑)$/],
  ['숙소', /^(숙소|호텔|리조트|체크인|체크아웃)$/],
  ['이동', /^(이동|공항|항공|비행|비행기|출발|도착|교통)$/],
  ['관광', /^(관광|구경|투어|명소|체험|쇼|놀이)$/],
];

// 시간을 말로 적은 경우의 어림 시각
const WORD_TIMES = [
  [/새벽/, '06:00'], [/아침/, '08:00'], [/오전/, '09:30'], [/점심/, '12:00'], [/오후/, '14:00'],
  [/해질녘|일몰|노을/, '17:30'], [/저녁/, '18:30'], [/밤/, '20:30'],
];

const clean = (s) => String(s ?? '')
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/\*\*|__/g, '')
  .replace(/[`]/g, '')
  .replace(/[💝⭐✈️🏨🔍✅⚠️]/gu, '')
  .replace(/\s+/g, ' ')
  .trim();

const pad = (t) => {
  const m = String(t).match(/^(\d{1,2})[:시](\d{2})?/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2] || 0);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
};

// "1일째", "1일차", "Day 1", "D1", "2/12", "2월 12일", "2.12" → { day } 또는 { md: 'MM-DD' }
export function dayOf(text, { startDate = null } = {}) {
  const s = clean(text);
  let m = s.match(/(\d{1,2})\s*일\s*(?:째|차)/) || s.match(/\bday\s*(\d{1,2})\b/i) || s.match(/^d(\d{1,2})$/i);
  if (m) return Number(m[1]);
  m = s.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일?/) || s.match(/(?:^|[\s(])(\d{1,2})[/.](\d{1,2})(?:[\s)(]|$)/);
  if (m && startDate) {
    const [y, sm, sd] = startDate.split('-').map(Number);
    const start = Date.UTC(y, sm - 1, sd);
    let d = Date.UTC(y, Number(m[1]) - 1, Number(m[2]));
    if (d < start - 31 * 86400000) d = Date.UTC(y + 1, Number(m[1]) - 1, Number(m[2])); // 연말→연초 여행
    const n = Math.round((d - start) / 86400000) + 1;
    if (n >= 1 && n <= 60) return n;
  }
  return null;
}

const isDayCell = (s, ctx) => !!s && dayOf(s, ctx) != null && s.replace(/\(.*?\)/g, '').length <= 16;
const catOf = (s) => {
  const t = clean(s).replace(/\s/g, '');
  for (const [c, re] of CAT_WORDS) if (re.test(t)) return c;
  return null;
};
const timeOf = (s) => {
  const t = clean(s);
  const m = t.match(/^(\d{1,2}:\d{2})(?:\s*[~\-–/]\s*\d{1,2}:\d{2})?$/) || t.match(/^(\d{1,2}시(?:\s*\d{1,2}분)?)$/);
  return m ? pad(m[1].replace(/\s*(\d{1,2})분/, '$1')) : null;
};
const wordTime = (s) => {
  const t = clean(s);
  if (t.length > 8) return null;
  for (const [re, v] of WORD_TIMES) if (re.test(t)) return v;
  return null;
};

// 머리줄·구분줄인가 (| 날짜 | 시간 | … |, |---|---|)
const isHeader = (cells) => cells.every((c) => !c || /^:?-{2,}:?$/.test(c)) || cells.filter((c) => /^(날짜|일차|시간|분류|이름|장소|검색어|찾기 검색어|메모|확인 포인트|할 일|일정|숙소)$/.test(c)).length >= 2;

// 이름 칸 고르기: 백틱으로 감싼 것이 있으면 그게 검색어
function pickName(rawCells) {
  for (const c of rawCells) { const m = String(c).match(/`([^`]+)`/); if (m) return m[1].trim(); }
  return null;
}

export function parseItinerary(text, { startDate = null } = {}) {
  const ctx = { startDate };
  const out = [];
  const skipped = [];
  let day = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let rawCells;
    if (line.includes('|')) rawCells = line.replace(/^\|/, '').replace(/\|$/, '').split('|');
    else if (raw.includes('\t')) rawCells = raw.split('\t');
    else if (/\S\s{2,}\S/.test(line)) rawCells = line.split(/\s{2,}/); // 표를 복사했더니 칸이 빈칸 여러 개로 바뀐 경우
    else rawCells = null;

    if (!rawCells) {
      // 날짜만 있는 줄 (제목 포함: "## 2일째 (2/13)", "Day 3")
      const head = clean(line.replace(/^#+\s*/, ''));
      const d = dayOf(head, ctx);
      // 날짜 줄: 짧은 줄이거나, "3일째 (2/14 일) 발렌타인 · …"처럼 날짜로 시작하는 제목 줄
      const startsWithDay = /^(\d{1,2}\s*일\s*(째|차)|day\s*\d{1,2}\b|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}[/.]\d{1,2}(\s|$|\())/i.test(head);
      if (d != null && (head.length <= 30 || startsWithDay) && !/^\d{1,2}:\d{2}/.test(head)) { day = d; continue; }
      // "09:00 관광 이름 - 메모" / "09:00 이름"
      const m = head.match(/^(\d{1,2}[:시]\d{0,2})\s+(?:(관광|식사|숙소|이동)\s+)?(.+?)(?:\s+[-–—:]\s+(.+))?$/);
      if (m && day != null) {
        const time = pad(m[1]);
        out.push({ day, time, cat: m[2] || null, name: m[3].replace(/`/g, '').trim(), note: m[4]?.trim() || null });
      } else {
        // "해질녘 Kiss Bridge - 일몰" 처럼 시간을 말로 쓴 줄
        const w = head.match(/^(\S+)\s+(?:(관광|식사|숙소|이동)\s+)?(.+?)(?:\s+[-–—:]\s+(.+))?$/);
        const wt = w && wordTime(w[1]);
        if (wt && day != null) out.push({ day, time: wt, cat: w[2] || null, name: w[3].replace(/`/g, '').trim(), note: [w[1], w[4]?.trim()].filter(Boolean).join(' · ') });
        else if (head.length > 1 && !/^[-=*#>]/.test(line)) skipped.push(head);
      }
      continue;
    }

    const cells = rawCells.map(clean);
    if (isHeader(cells)) continue;
    const backtick = pickName(rawCells);
    let rest = [...cells];
    // 날짜 칸
    const di = rest.findIndex((c) => isDayCell(c, ctx));
    if (di >= 0 && di <= 1) { day = dayOf(rest[di], ctx); rest.splice(di, 1); }
    else if (rest[0] === '' && cells.length >= 3) rest.shift(); // 첫 칸이 비면 앞의 날짜 그대로
    if (day == null) { skipped.push(cells.filter(Boolean).join(' · ')); continue; }
    // 시간 칸
    let time = null, timeWord = null;
    const ti = rest.findIndex((c) => timeOf(c));
    if (ti >= 0 && ti <= 1) { time = timeOf(rest[ti]); rest.splice(ti, 1); }
    else {
      const wi = rest.findIndex((c) => wordTime(c));
      if (wi >= 0 && wi <= 1) { time = wordTime(rest[wi]); timeWord = rest[wi]; rest.splice(wi, 1); }
    }
    // 분류 칸
    let cat = null;
    const ci = rest.findIndex((c) => catOf(c));
    if (ci >= 0 && ci <= 1) { cat = catOf(rest[ci]); rest.splice(ci, 1); }
    rest = rest.filter(Boolean);
    let name = backtick;
    if (name) rest = rest.filter((c) => c !== name);
    else name = rest.shift() || null;
    if (!name || /^\(.*\)$/.test(name)) { if (name || rest.length) skipped.push(cells.filter(Boolean).join(' · ')); continue; }
    const note = [timeWord, ...rest.map(memoOf)].filter(Boolean).join(' · ') || null;
    out.push({ day, time, cat, name, note });
  }
  // 분류를 안 적었으면 이름으로 어림
  for (const s of out) if (!s.cat) s.cat = guessCat(s.name, s.note);
  return { stops: out, skipped };
}

// '메모에 "레이트 체크아웃"' → '레이트 체크아웃'
const memoOf = (c) => String(c).replace(/메모(?:에|:)\s*["“](.+?)["”]/g, '$1').replace(/^메모(?:에|:)\s*/, '').trim();

// 분류 어림: 이름을 먼저 보고, 이름으로 모르면 메모를 본다 (메모의 "호텔 픽업" 같은 말에 끌려가지 않게)
export function guessCat(name = '', note = '') {
  const by = (t) => {
    if (/\bairport\b|공항|항공편|\bVJ\d/i.test(t)) return '이동';
    if (/\b(resort|hotel|hostel|villa)\b|리조트|호텔|숙소/i.test(t)) return '숙소';
    if (/\b(night market|market|restaurant|bún|bun|phở|pho|cafe|coffee|seafood|kitchen|bbq)\b|야시장|식당|맛집|카페|해산물|국수|쌀국수/i.test(t)) return '식사';
    return null;
  };
  return by(name) || (/체크인|체크아웃/.test(note || '') ? '숙소' : null) || '관광';
}
