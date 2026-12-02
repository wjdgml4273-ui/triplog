// 2 도시 상세: 소개, 좋은 달, 기후, 인기 장소
import { html, toast } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { catalog, store, createTripFromPlan } from '../data/store.js';
import { goodMonthsFromClimate } from '../data/catalog.js';
import { hasMapsKey } from '../ui/gmap.js';
import { cityCandidates } from '../data/places.js';
import { climateChart } from '../ui/climate.js';
import { monthStrip, seasonText } from './explore.js';
import { go } from '../router.js';

export default async function city({ params }) {
  const dest = await catalog.getDestination(params.id);
  if (!dest) throw new Error('여행지를 찾을 수 없어요.');
  // 좋은 달 정보가 없는 여행지(위키보이지)는 기후로 추정
  let climate = null;
  if (!dest.good) {
    climate = await Promise.race([catalog.getClimate(dest), new Promise((r) => setTimeout(() => r(null), 6000))]);
    dest.good = goodMonthsFromClimate(climate);
    dest.goodEstimated = true;
  }
  const [country, saved] = await Promise.all([catalog.getCountry(dest.country), store.listSavedPlaces()]);
  const isSaved = saved.some((s) => s.destination_id === dest.id);

  const body = html`
    <div class="city">
      <div class="hero hero-city" aria-hidden="true">
        ${dest.image ? html`<img class="hero-img" src="${dest.image}" alt=""><span class="hero-cap">사진 · 위키미디어 공용</span>`
          : html`<svg viewBox="0 0 390 300" preserveAspectRatio="none"><rect width="390" height="300" fill="#C9DCE3"/><path d="M0 200 C80 180 140 222 220 200 S340 170 390 186 L390 300 L0 300Z" fill="#B3CDD7"/><path d="M0 236 C90 222 150 256 240 236 S350 214 390 226 L390 300 L0 300Z" fill="#E9E2D3"/></svg>`}
      </div>
      <a class="back-btn" href="#/explore/${dest.country}" aria-label="${country?.name || '탐색'}으로 돌아가기">${icon('back', 20, 2)}</a>
      <div class="page page-narrow city-sheet">
        <div class="muted">${country?.name} ${dest.region}</div>
        <h1 class="display-sm">${dest.name}</h1>
        ${dest.intro ? html`<p class="lead" data-tr>${dest.intro}</p>` : ''}
        ${dest.good?.length ? html`${monthStrip(dest.good)}
        <div class="hint" style="margin-top:6px">진한 칸이 여행하기 좋은 달 (${seasonText(dest.good)})${dest.goodEstimated ? ' · 월별 날씨로 추정' : ''}</div>` : ''}
        <div id="clim-slot"></div>
        <h2 class="h2" style="margin-top:30px">인기 장소</h2>
        <div class="spot-row" id="popular"><p class="muted">구글 지도에서 불러오는 중…</p></div>
        <p class="hint">계획을 시작하면 날짜 → 항공권 → 숙소 → 가고 싶은 곳 순서로 안내해요. 가고 싶은 곳을 찜하면 순서·식사·이동까지 일정을 자동으로 짜 드려요.</p>
        ${dest.source_url ? html`<a href="${dest.source_url}" target="_blank" rel="noopener" class="small strong">위키보이지에서 볼거리·먹거리 보기</a>` : ''}
        <div class="bottom-space"></div>
      </div>
      <div class="cta-bar">
        <button type="button" class="btn-square" id="save" aria-pressed="${isSaved}" aria-label="${isSaved ? '저장 취소' : '여행지 저장'}">${icon('bookmark', 22)}</button>
        <button type="button" class="btn btn-primary btn-grow" id="start">이곳으로 계획 시작</button>
      </div>
    </div>`;

  return {
    title: dest.name,
    active: 'explore',
    hideTabBar: true,
    body,
    mount(root) {
      catalog.getClimate(dest).then((cl) => {
        const slot = root.querySelector('#clim-slot');
        if (cl && slot) slot.innerHTML = String(html`<div class="card">${climateChart(cl, dest.good || [])}</div>`);
      });
      // 인기 장소 (구글 지도)
      if (hasMapsKey()) {
        const pop = root.querySelector('#popular');
        if (pop) cityCandidates(dest).then(({ see }) => {
          pop.innerHTML = String(html`${see.slice(0, 12).map((p) => html`
            <a class="spot spot-link" href="${p.url || '#'}" target="_blank" rel="noopener">
              <div class="spot-img">${p.photo ? html`<img src="${p.photo}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>
              <div class="spot-name" data-tr="name">${p.name}</div>
              <div class="muted small">${p.typeLabel || ''}${p.rating ? ` · ★ ${p.rating}` : ''}</div>
            </a>`)}`);
        }).catch((err) => { pop.innerHTML = String(html`<p class="muted">${err.message}</p>`); });
      } else {
        const pop = root.querySelector('#popular');
        if (pop) pop.innerHTML = '<p class="muted">구글 지도 키를 넣으면 인기 장소와 사진이 나와요.</p>';
      }
      // 책갈피: 누르는 순간 모양을 바꾸고, 저장은 뒤에서 (실패하면 되돌림)
      const saveBtn = root.querySelector('#save');
      saveBtn.addEventListener('click', async () => {
        const next = saveBtn.getAttribute('aria-pressed') !== 'true';
        saveBtn.setAttribute('aria-pressed', String(next));
        saveBtn.setAttribute('aria-label', next ? '저장 취소' : '여행지 저장');
        toast(next ? `${dest.name}을(를) 저장했어요` : '저장을 취소했어요');
        try {
          const on = await store.toggleSavedDestination(dest.id);
          if (on !== next) saveBtn.setAttribute('aria-pressed', String(on));
        } catch (err) {
          saveBtn.setAttribute('aria-pressed', String(!next));
          toast(err.message);
        }
      });
      const startBtn = root.querySelector('#start');
      startBtn.addEventListener('click', async () => {
        startBtn.disabled = true;
        startBtn.textContent = '만드는 중…';
        try {
          const trip = await createTripFromPlan(dest.id, { nights: 3, good: dest.good });
          toast('새 여행을 만들었어요. 먼저 언제 갈지 정해요.');
          go(`/trip/${trip.id}`);
        } catch (err) { toast(err.message); startBtn.disabled = false; startBtn.textContent = '이곳으로 계획 시작'; }
      });
    },
  };
}

