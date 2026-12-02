// 외국어 이름·설명을 한국어로 (구글 번역 Basic, 월 50만 자 무료)
//   화면에서 data-tr 표시가 붙은 글만, 한글이 없는 것만 번역한다.
//   번역 결과는 기기에 계속 저장해 같은 글을 다시 번역하지 않는다.
//   번역 API가 꺼져 있으면(403 등) 조용히 원문 그대로 둔다.
import { env } from '../config.js';
import { countUse } from './usage.js';
import { koNames } from './ko-names.js';

const KEY = 'triplog:tr:v2'; // v2: 한국식 지명 사전 적용
try { localStorage.removeItem('triplog:tr:v1'); } catch { /* */ }
const OFF = 'triplog:tr-off2'; // 예전 1시간 막힘 기록은 무시
const HANGUL = /[가-힣]/;
let memo = null;
const load = () => { if (!memo) { try { memo = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { memo = {}; } } return memo; };
const save = () => {
  try {
    const keys = Object.keys(memo);
    if (keys.length > 4000) keys.slice(0, keys.length - 4000).forEach((k) => delete memo[k]);
    localStorage.setItem(KEY, JSON.stringify(memo));
  } catch { /* 공간 부족: 저장만 건너뜀 */ }
};
const off = () => { try { return Number(localStorage.getItem(OFF) || 0) > Date.now(); } catch { return false; } };

export const needsTr = (s) => !!s && /[A-Za-zÀ-ɏ฀-๿぀-ヿ一-鿿]/.test(s) && !HANGUL.test(s) && s.length < 600;

export async function translateMany(texts) {
  const m = load();
  const todo = [...new Set(texts.filter((t) => needsTr(t) && !(t in m)))];
  if (todo.length && env.googleMapsKey && navigator.onLine && !off()) {
    for (let i = 0; i < todo.length; i += 60) {
      const part = todo.slice(i, i + 60);
      try {
        const r = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${env.googleMapsKey}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ q: part.map(koNames), target: 'ko', format: 'text' }),
        });
        if (!r.ok) {
          // 막혔으면 잠깐 쉬었다 다시 (켜자마자 바로 되도록 5분만)
          const j = await r.json().catch(() => ({}));
          localStorage.setItem(OFF, String(Date.now() + 300e3));
          localStorage.setItem(OFF + ':why', `${r.status} ${j.error?.message || ''}`.slice(0, 200));
          break;
        }
        localStorage.removeItem(OFF + ':why');
        const j = await r.json();
        countUse('tr', part.reduce((a, t) => a + t.length, 0));
        j.data.translations.forEach((t, k) => { m[part[k]] = decode(t.translatedText); });
      } catch (err) { console.warn(err); break; }
    }
    save();
  }
  return texts.map((t) => m[t] || t);
}
const decode = (s) => { const d = document.createElement('textarea'); d.innerHTML = s; return d.value; };

// 화면의 [data-tr] 글을 번역해 바꾼다. data-tr="name"이면 원래 이름을 작게 덧붙인다.
async function translateIn(root) {
  const els = [...root.querySelectorAll('[data-tr]:not([data-tr-done])')].filter((el) => needsTr(el.textContent.trim()));
  if (!els.length) return;
  els.forEach((el) => el.setAttribute('data-tr-done', '1'));
  const src = els.map((el) => el.textContent.trim());
  const out = await translateMany(src);
  els.forEach((el, i) => {
    // 번역 못 했으면 표시를 지워서 다음 화면 변화 때 다시 시도
    if (!out[i] || out[i] === src[i]) { el.removeAttribute('data-tr-done'); return; }
    if (!el.isConnected) return;
    if (el.dataset.tr === 'name') {
      // 한글 이름을 크게, 현지 이름은 아래에 작게 (기사님께 보여 줄 때·지도 검색용)
      el.title = src[i];
      el.textContent = out[i];
      const s = document.createElement('small');
      s.className = 'tr-orig';
      s.textContent = src[i];
      el.appendChild(s);
    } else { el.title = src[i]; el.textContent = out[i]; }
  });
}

// 앱 화면에 새 글이 생길 때마다 (모아서) 번역
export function watchTranslate(root) {
  let t = null;
  const run = () => { clearTimeout(t); t = setTimeout(() => translateIn(root).catch(() => {}), 150); };
  new MutationObserver(run).observe(root, { childList: true, subtree: true });
  run();
}

// 설정 화면용: 번역이 왜 안 되는지
export const trProblem = () => { try { return localStorage.getItem(OFF + ':why') || ''; } catch { return ''; } };
export const trRetry = () => { try { localStorage.removeItem(OFF); localStorage.removeItem(OFF + ':why'); } catch { /* */ } };
