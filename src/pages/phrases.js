// 6 여행 중: 현지어 카드 — 누르면 화면 가득 크게 (현지 사람에게 보여 주기)
import { html, toast } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, tripDest } from '../data/store.js';
import { PHRASES, COUNTRY_LANG, LANG_NAME } from '../data/templates.js';

const MY_KEY = (tripId) => `ourtrip:phrases:v1:${tripId}`;
const myList = (tripId) => { try { return JSON.parse(localStorage.getItem(MY_KEY(tripId))) || []; } catch { return []; } };

export default async function phrases({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  const lang = query.get('lang') || COUNTRY_LANG[dest.country] || 'en';
  const list = PHRASES[lang] || PHRASES.en;
  const mine = myList(trip.id);

  const body = html`
    <div class="page page-narrow">
      <a class="crumb" href="#/trip/${trip.id}/now">${icon('back', 16, 2)}여행 중</a>
      <h1 class="display-sm" style="margin-top:0">현지어 카드</h1>
      <div class="seg" role="group" aria-label="언어">
        ${Object.keys(PHRASES).map((l) => html`<a class="seg-btn" href="#/trip/${trip.id}/phrases?lang=${l}" ${l === lang ? html`aria-current="true"` : ''}>${LANG_NAME[l]}</a>`)}
      </div>
      <p class="hint">카드를 누르면 화면 가득 크게 보여요. 현지 사람에게 그대로 보여 주세요.</p>
      <ul class="phrase-list">
        ${[...mine.map((m) => [m.ko, m.text, '', true]), ...list].map(([ko, local, say, own], i) => html`
          <li><button type="button" class="phrase js-big" data-local="${local}" data-ko="${ko}">
            <span class="ph-ko">${ko}${own ? html` <span class="m-tag">내 문장</span>` : ''}</span>
            <span class="ph-local">${local}</span>
            ${say ? html`<span class="ph-say">${say}</span>` : ''}
          </button></li>`)}
      </ul>
      <form id="my-form" class="card grid-form">
        <h2 class="h3 span-all" style="margin:0">내 문장 추가</h2>
        <label class="field"><span class="field-label">뜻 (한국어)</span><input class="input input-sm" name="ko" required placeholder="예: 땅콩 알레르기가 있어요"></label>
        <label class="field"><span class="field-label">보여 줄 문장 (현지어·주소 등)</span><input class="input input-sm" name="text" required placeholder="번역기에서 복사해 붙여 넣기"></label>
        <div class="span-all"><button class="btn btn-small" type="submit">${icon('plus', 18, 2)}추가</button></div>
      </form>
      <div class="big-card" id="big" hidden role="dialog" aria-label="크게 보기">
        <button type="button" class="icon-btn big-close" aria-label="닫기">${icon('close', 28)}</button>
        <div class="big-local"></div>
        <div class="big-ko"></div>
      </div>
    </div>`;

  return {
    title: '현지어 카드',
    active: 'trips',
    hideTabBar: false,
    body,
    mount(root, ctx) {
      const big = root.querySelector('#big');
      root.querySelectorAll('.js-big').forEach((b) => b.addEventListener('click', () => {
        big.querySelector('.big-local').textContent = b.dataset.local;
        big.querySelector('.big-ko').textContent = b.dataset.ko;
        big.hidden = false;
      }));
      big.addEventListener('click', () => { big.hidden = true; });
      root.querySelector('#my-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        localStorage.setItem(MY_KEY(trip.id), JSON.stringify([{ ko: f.ko.trim(), text: f.text.trim() }, ...mine]));
        toast('추가했어요');
        ctx.rerender();
      });
    },
  };
}
