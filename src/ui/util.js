// 화면 만들 때 쓰는 작은 도구들

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// html`...` : ${값}은 자동으로 이스케이프, raw()로 감싼 값과 배열은 그대로 이어 붙인다
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < vals.length) out += piece(vals[i]);
  });
  return raw(out);
}
function piece(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(piece).join('');
  return esc(v);
}

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

export const nowIso = () => new Date().toISOString();

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export function parseDate(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function fmtDateLong(s) {
  const d = parseDate(s);
  return d ? `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}` : '';
}
export function fmtMD(s) {
  const d = parseDate(s);
  return d ? `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}` : '';
}
export function fmtShort(s) {
  const d = parseDate(s);
  return d ? `${d.getMonth() + 1}.${d.getDate()}` : '';
}
export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function dday(s) {
  const d = parseDate(s);
  if (!d) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const n = Math.round((d - today) / 86400000);
  if (n > 0) return `D-${n}`;
  if (n === 0) return 'D-DAY';
  return null;
}
// 짧은 기간 글: '2027. 2.27(토) – 3.3(수)' (좁은 카드용)
export function tripRangeShort(trip) {
  if (!trip.start_date) return '날짜 미정';
  const d = parseDate(trip.start_date), e = trip.end_date ? parseDate(trip.end_date) : null;
  const one = (x) => `${x.getMonth() + 1}.${x.getDate()}(${DOW[x.getDay()]})`;
  return `${d.getFullYear()}. ${one(d)}${e ? ` – ${one(e)}` : ''}`;
}
export function tripRange(trip) {
  if (!trip.start_date) return '날짜 미정';
  const end = trip.end_date ? ` – ${fmtMD(trip.end_date)}` : '';
  return `${fmtDateLong(trip.start_date)}${end}`;
}

// 구글 지도 길찾기 링크 (API 키 없이 동작)
export function gmapsDirUrl(from, to, mode = 'driving') {
  const p = new URLSearchParams({ api: '1', travelmode: mode });
  if (from) p.set('origin', `${from.lat},${from.lng}`);
  p.set('destination', `${to.lat},${to.lng}`);
  return `https://www.google.com/maps/dir/?${p}`;
}
export function gmapsRouteUrl(points) {
  const pts = points.filter((p) => p.lat != null);
  if (pts.length === 0) return 'https://www.google.com/maps';
  if (pts.length === 1) return `https://www.google.com/maps/search/?api=1&query=${pts[0].lat},${pts[0].lng}`;
  const p = new URLSearchParams({ api: '1', travelmode: 'driving' });
  p.set('origin', `${pts[0].lat},${pts[0].lng}`);
  p.set('destination', `${pts.at(-1).lat},${pts.at(-1).lng}`);
  const mid = pts.slice(1, -1).map((x) => `${x.lat},${x.lng}`);
  if (mid.length) p.set('waypoints', mid.join('|'));
  return `https://www.google.com/maps/dir/?${p}`;
}

export function toast(msg, ms = 2200) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms);
}

// 이 기기 시간 기준 오늘 날짜 (YYYY-MM-DD). toISOString은 UTC라 한국 새벽에 하루 전 날짜가 된다.
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 오류를 사용자에게 보여 줄 말로 바꾼다. DB 칸이 아직 없거나(SQL 업데이트 전) 구글 설정 문제처럼
// 사용자가 할 수 있는 게 없는 오류는 쉬운 말로 바꾸고, 자세한 내용은 개발자 콘솔에만 남긴다.
export function friendlyError(err, fallback = '잠시 문제가 생겼어요. 잠시 뒤 다시 해 주세요.') {
  const msg = String(err?.message || err || '');
  if (/column|schema|relation|does not exist|function|PGRST|API_KEY|REQUEST_DENIED|PERMISSION|not enabled|403|Places API|Translation/i.test(msg)) {
    console.warn('[Trip Log]', msg);
    return fallback;
  }
  if (/Failed to fetch|NetworkError|network|load failed/i.test(msg)) return '인터넷 연결을 확인하고 다시 해 주세요.';
  return msg || fallback;
}
