// 가고 싶은 곳 (찜 목록) → 일정 자동으로 짜기
//   분류: 명소 · 맛집 · 카페 · 야경 · 아이와 함께 · 쇼핑 · 숨은 명소
//   찜한 곳은 여행에 저장된다 (places 테이블). 맛집은 식사 시간에, 야경은 저녁 뒤에 들어간다.
import { tripNav } from '../ui/trip-nav.js';
import { html, toast, esc, friendlyError } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, tripDest, replaceAllDays } from '../data/store.js';
import { hasMapsKey, mountPlacesMap } from '../ui/gmap.js';
import { cityCandidates, categoryCandidates, CATEGORIES, textSearch, score, isGem, nearbyFood, openAt, hoursText, findPlaces, isMapsLink, placeFromMapsLink, travelHint } from '../data/places.js';
import { catalog } from '../data/catalog.js';
import { wikivoyageListings } from '../data/wikivoyage.js';
import { planTrip, recommendedCount } from '../data/planner.js';
import { haversineKm } from '../data/routes.js';
import { go } from '../router.js';
import { flightTimes } from './plan.js';
import { listBookings, bookingDay, bookingStop } from '../data/bookings.js';
import { stayPlan } from '../data/stays.js';

const SPOT_CATS = ['see', 'kids', 'shop', 'gem', 'cafe'];
const won = (n) => (n >= 10000 ? `${(Math.round(n / 1000) / 10)}만` : String(n));

// 찜 목록 행 ↔ 장소
export const toRow = (p, cat, tripId) => ({
  trip_id: tripId, name: p.name, category: cat, lat: p.lat, lng: p.lng, google_place_id: p.gid, url: p.url || null,
  photo_url: p.photo || null, memo: p.typeLabel || null, place_type: p.type || null, g_rating: p.rating ?? null,
  g_reviews: p.reviews ?? null, hours: p.hours ?? null,
});
export const fromRow = (r) => ({
  gid: r.google_place_id || r.id, name: r.name, lat: r.lat, lng: r.lng, url: r.url, photo: r.photo_url, typeLabel: r.memo || '',
  type: r.place_type || '', types: [], rating: r.g_rating, reviews: r.g_reviews || 0, hours: r.hours || null, cat: r.category, rowId: r.id,
});

export default async function auto({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  const days = (trip.nights ?? 3) + 1;
  const cat = CATEGORIES.some((c) => c.key === query.get('cat')) ? query.get('cat') : 'see';
  const view = query.get('view') === 'map' ? 'map' : 'list';
  const sortStay = query.get('sort') === 'stay';
  const [items, flights, wishRows, stays] = await Promise.all([
    store.getItinerary(trip.id), store.list('flight_prices', trip.id), store.list('places', trip.id), store.list('stays', trip.id),
  ]);
  const ft = flightTimes(flights);
  const stay = stays.find((s) => s.picked);
  // 숙소에서 얼마나 걸리나 (정한 숙소가 여러 곳이면 가장 가까운 곳 기준)
  const stayPts = stays.filter((s) => s.picked && s.lat != null);
  const fromStay = (p) => (stayPts.length && p.lat != null ? Math.min(...stayPts.map((s) => haversineKm(s, p))) : null);
  const keyOk = hasMapsKey();
  const wish = new Map(wishRows.map((r) => [r.google_place_id || r.id, r]));
  const countOf = (k) => wishRows.filter((r) => r.category === k).length;
  const href = (extra) => `#/trip/${trip.id}/auto?${new URLSearchParams({ cat, view, ...(sortStay ? { sort: 'stay' } : {}), ...extra })}`;

  const body = html`
    <div class="page page-wide-cards">
      ${tripNav(trip, 'home')}
      <h1 class="display-sm" style="margin-top:0">일정 짜기 <span class="muted small" style="font-weight:500">가고 싶은 곳 ♥ → 자동으로</span></h1>
      <p class="lead">마음에 드는 곳에 ♥를 누르세요. 가까운 곳끼리 날짜를 나누고, 찜한 맛집은 식사 시간에, 야경은 저녁 뒤에 넣어 ${trip.nights ?? 3}박 ${days}일 일정을 짜 드려요.</p>
      ${keyOk ? html`
        <div class="auto-bar card">
          <label class="field"><span class="field-label">첫날 숙소 도착</span><input class="input input-sm" type="time" id="arrive" value="${ft?.arrive || '15:00'}"></label>
          <label class="field"><span class="field-label">마지막 날 숙소 출발</span><input class="input input-sm" type="time" id="depart" value="${ft?.depart || '12:00'}"></label>
          <div class="auto-count"><b class="num" id="count">0</b><span class="muted small">곳 찜 · 추천 <span id="rec"></span>곳</span></div>
          <button class="btn btn-primary" type="button" id="make" disabled>이대로 일정 짜기</button>
        </div>
        <p class="hint auto-hint">${ft?.outLabel || ft?.retLabel
          ? `비행기 시간 기준: ${[ft.outLabel && `${ft.outLabel} → 2시간 뒤 숙소 도착`, ft.retLabel && `${ft.retLabel} → 3시간 전 숙소 출발`].filter(Boolean).join(' · ')}`
          : html`비행기 시간을 아직 몰라서 기본값이에요. <a href="#/trip/${trip.id}/plan?tab=flight">예약한 항공편 넣기</a>`}
          ${stay ? ` · 출발점: ${stays.filter((x) => x.picked).length > 1 ? '밤마다 정한 숙소' : stay.name}` : html` · 숙소를 정하면 그곳이 출발점이 돼요 (<a href="#/trip/${trip.id}/plan?tab=stay">숙소</a>)`}</p>
        <nav class="chips cat-tabs" aria-label="분류">
          ${CATEGORIES.map((c) => html`<a class="chip ${c.key === 'gem' ? 'chip-gem' : ''}" data-cat="${c.key}" href="${href({ cat: c.key })}" ${c.key === cat ? html`aria-current="true"` : ''}>${c.label}<span class="chip-n" ${countOf(c.key) ? '' : 'hidden'}>${countOf(c.key)}</span></a>`)}
        </nav>
        <div class="auto-tools">
          <form id="more-form" class="inline-form">
            <input class="input input-sm" name="q" placeholder="이름 검색 또는 구글 지도 링크 붙여넣기" aria-label="장소 이름 또는 구글 지도 링크" autocomplete="off">
            <button class="btn btn-small" type="submit">${icon('search', 18)}찾기</button>
          </form>
          <div id="find-results"></div>
          <div class="auto-sub">
          ${stayPts.length ? html`<a class="chip chip-sm" href="${href({ sort: sortStay ? '' : 'stay' })}" ${sortStay ? html`aria-current="true"` : ''}>🏨 숙소 가까운 순</a>` : html`<span></span>`}
          <span class="seg seg-sm" role="group" aria-label="보기">
            <a class="seg-btn" href="${href({ view: 'list' })}" ${view === 'list' ? html`aria-current="true"` : ''}>목록</a>
            <a class="seg-btn" href="${href({ view: 'map' })}" ${view === 'map' ? html`aria-current="true"` : ''}>지도</a>
          </span>
          </div>
        </div>
        ${cat === 'gem' ? html`<p class="hint" style="margin-top:0">숨은 명소: 구글 평점 4.5 이상인데 리뷰가 1,500개 이하인 곳 (리뷰가 적을수록 위), 그리고 위키보이지 여행자들이 적어 둔 볼거리예요.</p>` : ''}
        ${cat === 'eat' || cat === 'cafe' ? html`<p class="hint" style="margin-top:0">찜한 ${cat === 'eat' ? '맛집' : '카페'}은 ${cat === 'eat' ? '그때 위치에서 5km 안이면 점심·저녁으로 먼저 들어가요. 찜하지 않아도 가까운 평점 높은 곳으로 자동으로 채워요.' : '일정에 1시간짜리 들를 곳으로 들어가요.'}</p>` : ''}
        ${view === 'map' ? html`<div class="map map-cands"><div class="gmap" id="cand-map"></div></div>` : ''}
        <div id="near-panel"></div>
        <div id="cands"><p class="muted">${dest.name}의 장소를 구글 지도에서 불러오는 중…</p></div>`
        : html`<div class="card empty-card"><b>지금은 장소를 불러올 수 없어요</b><p class="muted">잠시 뒤 다시 열어 주세요.</p></div>`}
      <div class="bottom-space"></div>
    </div>`;

  return {
    title: '가고 싶은 곳',
    active: 'trips',
    keepScroll: true,
    body,
    async mount(root, ctx) {
      if (!keyOk) return;
      // 고른 분류 탭이 화면 밖이면 보이게 가로로 밀어 둔다
      const tabsEl = root.querySelector('.cat-tabs'), cur = tabsEl?.querySelector('[aria-current]');
      if (cur) tabsEl.scrollLeft = cur.offsetLeft - tabsEl.clientWidth / 2 + cur.clientWidth / 2;
      const box = root.querySelector('#cands');
      const arrive = root.querySelector('#arrive');
      const depart = root.querySelector('#depart');
      const makeBtn = root.querySelector('#make');
      const spotCount = () => wishRows.filter((r) => SPOT_CATS.includes(r.category) || r.category === 'night').length;
      const update = () => {
        root.querySelector('#rec').textContent = recommendedCount(days, arrive.value, depart.value);
        root.querySelector('#count').textContent = wishRows.length;
        makeBtn.disabled = spotCount() === 0;
      };
      update();
      [arrive, depart].forEach((el) => el.addEventListener('change', update));

      // 이 분류의 후보
      let list = [];
      try {
        const all = {};
        if (cat === 'gem') {
          const base = await cityCandidates(dest);
          all.see = base.see; all.eat = base.eat;
          const [g, wv] = await Promise.all([categoryCandidates(dest, 'gem', all), wikivoyageListings(dest)]);
          const near = (p) => dest.lat == null || haversineKm(dest, p) < 60;
          const known = new Set(g.map((p) => p.name.toLowerCase()));
          list = [...g, ...wv.filter((p) => near(p) && !known.has(p.name.toLowerCase()))];
        } else {
          list = await categoryCandidates(dest, cat);
        }
      } catch (err) {
        box.innerHTML = String(html`<div class="card empty-card"><b>장소를 불러오지 못했어요</b><p class="muted">${friendlyError(err, '잠시 뒤 다시 열어 주세요.')}</p></div>`);
        return;
      }
      // 찜했는데 이번 검색 결과에 없는 곳도 맨 앞에
      const mine = wishRows.filter((r) => r.category === cat).map(fromRow).filter((p) => !list.some((x) => x.gid === p.gid));
      list = [...mine, ...list];
      if (sortStay) list.sort((a, b) => (fromStay(a) ?? 999) - (fromStay(b) ?? 999));

      const dayDate = trip.start_date;
      const card = (p) => {
        const on = wish.has(p.gid);
        const h = dayDate && p.hours ? hoursText(p, dayDate) : '';
        return html`
        <div class="cand ${on ? 'is-on' : ''}" data-gid="${p.gid}">
          ${p.photo ? html`<img src="${p.photo}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'cand-noimg'}))">` : html`<span class="cand-noimg"></span>`}
          <span class="cand-body">
            <b><span data-tr="name">${p.name}</span>${isGem(p) ? html` <span class="tag-gem">숨은</span>` : ''}</b>
            ${p.typeLabel ? html`<span class="muted small one-line" data-tr>${p.typeLabel}</span>` : ''}
            ${p.rating ? html`<span class="muted small one-line"><span class="star">★</span> ${p.rating} · 리뷰 ${won(p.reviews)}</span>` : ''}
            ${p.desc ? html`<span class="muted small cand-desc" data-tr>${p.desc}</span>` : ''}
            ${fromStay(p) != null ? html`<span class="small stay-km">🏨 숙소에서 ${travelHint(fromStay(p))}</span>` : ''}
            ${h ? html`<span class="small ${h === '쉬는 날' ? 'warn' : 'muted'}">${trip.start_date ? '첫날 ' : ''}영업 ${h}</span>` : ''}
            <span class="cand-links">
              ${p.url ? html`<a class="small" href="${p.url}" target="_blank" rel="noopener">${p.source === 'wikivoyage' ? '설명 보기' : '구글 지도에서 보기'}</a>` : ''}
              ${['eat', 'cafe'].includes(cat) ? '' : html`<button type="button" class="link-btn small js-near">근처 맛집·카페</button>`}
            </span>
          </span>
          <button type="button" class="heart js-heart" aria-pressed="${on}" aria-label="${on ? '찜 취소' : '찜하기'}">${on ? '♥' : '♡'}</button>
        </div>`;
      };
      // ♥: 화면은 바로 바꾸고, 저장은 뒤에서 (실패하면 되돌림)
      let mapCtl = null;
      const paint = (gid) => {
        const on = wish.has(gid);
        root.querySelectorAll(`[data-gid="${CSS.escape(gid)}"]`).forEach((el) => {
          el.classList.toggle('is-on', on);
          const h = el.querySelector('.js-heart');
          if (h) { h.setAttribute('aria-pressed', String(on)); h.textContent = on ? '♥' : '♡'; h.setAttribute('aria-label', on ? '찜 취소' : '찜하기'); }
        });
        root.querySelectorAll('.cat-tabs .chip').forEach((a) => {
          const n = countOf(a.dataset.cat);
          const el = a.querySelector('.chip-n');
          el.textContent = n; el.hidden = !n;
        });
        update();
        mapCtl?.refresh();
      };
      const toggle = async (p, c) => {
        const had = wish.get(p.gid);
        if (had) { wish.delete(p.gid); wishRows.splice(wishRows.indexOf(had), 1); }
        else { const tmp = { ...toRow(p, c, trip.id), id: null }; wish.set(p.gid, tmp); wishRows.push(tmp); }
        paint(p.gid);
        try {
          if (had) {
            if (had.id) await store.remove('places', had.id);
            else had.cancel = true; // 아직 저장 중이던 것 → 저장 끝나면 지움
          } else {
            const tmp = wish.get(p.gid);
            const r = await store.insert('places', toRow(p, c, trip.id));
            Object.assign(tmp, r);
            if (tmp.cancel) await store.remove('places', r.id);
          }
        } catch (err) {
          // 되돌리기
          if (had) { wish.set(p.gid, had); wishRows.push(had); }
          else { const tmp = wish.get(p.gid); wish.delete(p.gid); wishRows.splice(wishRows.indexOf(tmp), 1); }
          paint(p.gid);
          toast(friendlyError(err, '찜하지 못했어요. 잠시 뒤 다시 해 주세요.'));
        }
      };

      box.innerHTML = String(html`
        ${list.length ? html`<div class="cand-grid">${list.map(card)}</div>` : html`<p class="muted">이 분류에서 찾은 곳이 없어요. 위에서 직접 찾아 넣어 보세요.</p>`}
        <p class="hint">사진·평점·영업시간: 구글 지도${cat === 'gem' ? ' · 위키보이지' : ''} · 결과는 30일 동안 이 기기에 저장돼요.</p>`);
      box.querySelectorAll('.cand').forEach((el) => {
        const p = list.find((x) => x.gid === el.dataset.gid);
        // 사진·카드 어디를 눌러도 ♥ (안의 링크·버튼은 제외)
        el.addEventListener('click', (e) => { if (!e.target.closest('a, button')) toggle(p, cat); });
        el.querySelector('.js-heart').addEventListener('click', () => toggle(p, cat));
        el.querySelector('.js-near')?.addEventListener('click', () => showNear(p));
      });

      // 근처 맛집·카페
      const panel = root.querySelector('#near-panel');
      async function showNear(p, kind = 'eat') {
        panel.innerHTML = String(html`<div class="card near-card"><p class="muted">${p.name} 근처를 찾는 중…</p></div>`);
        panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        let near = [];
        try { near = (await nearbyFood(p, kind)).slice(0, 6); } catch (err) { panel.innerHTML = String(html`<div class="card near-card"><p class="muted">${err.message}</p></div>`); return; }
        panel.innerHTML = String(html`
          <div class="card near-card">
            <div class="row-between"><b>${p.name} 근처</b><button type="button" class="icon-btn icon-btn-sm js-close" aria-label="닫기">${icon('close', 16)}</button></div>
            <span class="seg seg-sm" role="group" style="margin:8px 0">
              <button type="button" class="seg-btn js-kind" data-k="eat" ${kind === 'eat' ? html`aria-current="true"` : ''}>맛집</button>
              <button type="button" class="seg-btn js-kind" data-k="cafe" ${kind === 'cafe' ? html`aria-current="true"` : ''}>카페</button>
            </span>
            ${near.length ? html`<ul class="near-list">${near.map((x) => html`
              <li data-gid="${x.gid}">
                <span><b data-tr="name">${x.name}</b><span class="muted small">${x.km}km${x.rating ? html` · <span class="star">★</span> ${x.rating} (${won(x.reviews)})` : ''}${isGem(x) ? ' · 숨은' : ''}</span></span>
                <button type="button" class="heart js-heart" aria-pressed="${wish.has(x.gid)}">${wish.has(x.gid) ? '♥' : '♡'}</button>
              </li>`)}</ul>` : html`<p class="muted">2.5km 안에서 찾지 못했어요.</p>`}
          </div>`);
        panel.querySelector('.js-close').addEventListener('click', () => { panel.innerHTML = ''; });
        panel.querySelectorAll('.js-kind').forEach((b) => b.addEventListener('click', () => showNear(p, b.dataset.k)));
        panel.querySelectorAll('.near-list li').forEach((li) => {
          const x = near.find((n) => n.gid === li.dataset.gid);
          li.querySelector('.js-heart').addEventListener('click', () => toggle(x, kind));
        });
      }

      // 지도 보기
      const mapEl = root.querySelector('#cand-map');
      if (mapEl) {
        mountPlacesMap(mapEl, list, {
          isOn: (p) => wish.has(p.gid),
          base: stay?.lat != null ? { lat: stay.lat, lng: stay.lng, name: stay.name } : null,
          onClick: (p) => {
            const el = box.querySelector(`.cand[data-gid="${CSS.escape(p.gid)}"]`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1200);
          },
        }).then((c) => { mapCtl = c; }).catch((err) => { mapEl.parentElement.innerHTML = `<p class="muted">${esc(err.message)}</p>`; });
      }

      // 직접 찾기: 후보를 여러 개 보여 주고 고르게 (구글 지도 링크도 됨)
      const found = root.querySelector('#find-results');
      const catOf = (p) => (/restaurant|food|meal/.test(p.type) ? 'eat' : /cafe|bakery|coffee/.test(p.type) ? 'cafe' : cat === 'eat' || cat === 'cafe' ? 'see' : cat);
      const addFound = async (p, btn) => {
        if (wish.has(p.gid)) return toast('이미 찜한 곳이에요');
        btn.disabled = true;
        try {
          await store.insert('places', toRow(p, catOf(p), trip.id));
          toast(`${p.name}을(를) 찜했어요`);
          ctx.rerender();
        } catch (err) { toast(err.message); btn.disabled = false; }
      };
      root.querySelector('#more-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = new FormData(e.target).get('q').trim();
        if (!q) return;
        found.innerHTML = '<p class="muted small">찾는 중…</p>';
        try {
          let res;
          if (isMapsLink(q)) res = [await placeFromMapsLink(q)];
          else {
            const country = await catalog.getCountry(dest.country).catch(() => null);
            res = await findPlaces(q, dest, country?.name_en || country?.name || '');
          }
          if (!res.length) {
            found.innerHTML = String(html`<div class="card find-card"><b>“${q}”을(를) 찾지 못했어요</b>
              <p class="small muted" style="margin:6px 0 0">영어 이름으로 찾아보세요 (예: 짱구 해변 → Batu Bolong Beach Canggu). 그래도 없으면 <b>구글 지도 앱</b>에서 그 장소를 찾아 <b>공유 → 링크 복사</b>한 뒤 이 칸에 붙여 넣으면 정확히 들어가요.</p></div>`);
            return;
          }
          found.innerHTML = String(html`<div class="card find-card">
            <div class="row-between"><b>찾은 곳 ${res.length}개 · 맞는 곳을 고르세요</b><button type="button" class="icon-btn icon-btn-sm js-x" aria-label="닫기">${icon('close', 16)}</button></div>
            <ul class="near-list">${res.slice(0, 6).map((p, i) => html`
              <li><span><b data-tr="name">${p.name}</b><span class="muted small one-line">${[p.typeLabel, p.rating && `★${p.rating} · 리뷰 ${won(p.reviews)}`, p.km != null && `${dest.name}에서 ${p.km}km`].filter(Boolean).join(' · ')}</span>
                ${p.address ? html`<span class="muted small one-line">${p.address}</span>` : ''}</span>
                <button type="button" class="btn btn-small ${i === 0 ? 'btn-primary' : ''}" data-i="${i}">${wish.has(p.gid) ? '찜함' : '찜하기'}</button></li>`)}</ul>
            <p class="hint" style="margin-bottom:0">원하는 곳이 없으면 영어 이름으로 찾거나, 구글 지도 앱의 <b>공유 → 링크 복사</b>를 붙여 넣어 보세요.</p>
          </div>`);
          found.querySelector('.js-x').addEventListener('click', () => { found.innerHTML = ''; });
          found.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', () => addFound(res[Number(b.dataset.i)], b)));
        } catch (err) {
          found.innerHTML = String(html`<div class="card find-card"><p class="small" style="margin:0">${err.message}</p></div>`);
        }
      });

      // 다시 짤 때: 지금 일정에서 직접 넣은 장소(찜 목록·자동 식사·예약이 아닌 곳)는 남길지 고르게 한다
      const AUTO_MEAL = /^(아침|점심|저녁|식사|숙소 조식|근처 식당에서)/;
      const keepCands = () => {
        const wishedNames = new Set(wishRows.map((r) => String(r.name || '').trim().toLowerCase()));
        return items.filter((i) => i.kind === 'stop' && i.title && ['관광', '식사'].includes(i.category)
          && !wishedNames.has(String(i.title).trim().toLowerCase())
          && !/^예약함/.test(i.note || '')
          && !(i.category === '식사' && AUTO_MEAL.test(i.note || '')));
      };
      const askKeep = () => new Promise((resolve) => {
        root.querySelector('#keep-panel')?.remove();
        const cands = keepCands();
        const panel = document.createElement('section');
        panel.id = 'keep-panel';
        panel.className = 'card card-accent';
        panel.innerHTML = String(html`
          <h2 class="h3" style="margin-top:0">일정을 새로 짤게요</h2>
          ${cands.length ? html`
            <p class="small" style="margin:0 0 8px">직접 넣은 장소 ${cands.length}곳은 그대로 남겨요. 빼고 싶은 곳만 체크를 풀어 주세요.</p>
            <ul class="keep-list" style="list-style:none;padding:0;margin:0 0 8px">${cands.map((c, i) => html`
              <li><label class="check-line"><input type="checkbox" data-i="${i}" checked> ${c.day}일차${c.start_time ? ` ${c.start_time}` : ''} · <span data-tr="name">${c.title}</span></label></li>`)}</ul>`
            : html`<p class="small" style="margin:0 0 8px">지금 일정은 새 일정으로 바뀌어요.</p>`}
          <p class="hint" style="margin:0 0 8px">마음에 안 들면 여행 홈에서 이전 일정으로 되돌릴 수 있어요.</p>
          <div class="row-gap"><button type="button" class="btn btn-primary btn-small" id="keep-ok">새로 짜기</button><button type="button" class="btn btn-small" id="keep-no">그만두기</button></div>`);
        (root.querySelector('.auto-bar') || makeBtn).insertAdjacentElement('afterend', panel);
        panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        panel.querySelector('#keep-ok').addEventListener('click', () => {
          const keep = [...panel.querySelectorAll('input[type=checkbox]')].filter((x) => x.checked).map((x) => cands[Number(x.dataset.i)]);
          panel.remove(); resolve(keep);
        });
        panel.querySelector('#keep-no').addEventListener('click', () => { panel.remove(); resolve(null); });
      });

      makeBtn.addEventListener('click', async () => {
        let keep = [];
        if (items.length) {
          keep = await askKeep();
          if (!keep) return;
        }
        makeBtn.disabled = true;
        makeBtn.textContent = '짜는 중…';
        try {
          const cands = await cityCandidates(dest);
          const wished = wishRows.map(fromRow);
          // 정한 숙소들 위치 (없으면 이름으로 찾아 저장)
          let base, baseName;
          const nightsN = Math.max(days - 1, 1);
          const sp = stayPlan(stays, nightsN);
          for (const st of sp.picked.filter((x) => x.lat == null)) {
            const [h] = await textSearch(`${st.name} ${dest.name_en || dest.name}`, { near: dest, max: 1 }).catch(() => []);
            if (h) { st.lat = h.lat; st.lng = h.lng; store.patch('stays', st.id, { lat: h.lat, lng: h.lng }).catch(() => {}); }
          }
          // 도착 공항 위치 (첫날 공항 → 숙소, 마지막 날 숙소 → 공항)
          const booked = flights.find((f) => f.booked);
          const apCode = (booked?.to_airport || trip.airport || dest.airport || '').toUpperCase();
          let airport = null;
          if (apCode) {
            const res = await textSearch(`${apCode} airport`, { near: dest.lat != null ? dest : null, radius: 100000, max: 3 }).catch(() => []);
            const a = res.find((x) => /airport/.test([x.type, ...(x.types || [])].join(' '))) || res[0];
            if (a) airport = { name: `${apCode} 공항`, lat: a.lat, lng: a.lng, url: a.url };
          }
          const first = sp.byNight.find((x) => x?.lat != null);
          if (first) { base = { lat: first.lat, lng: first.lng }; baseName = first.name; }
          const spots = wished.filter((p) => SPOT_CATS.includes(p.cat)).sort((a, b) => score(b) - score(a));
          if (!base) {
            const pts = spots.length ? spots : wished;
            base = { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length };
            baseName = '숙소 (정하면 위치가 바뀌어요)';
          }
          const plan = planTrip({
            days, spots, eat: cands.eat, indoor: cands.indoor, base, baseName, arrive: arrive.value, depart: depart.value,
            night: wished.filter((p) => p.cat === 'night'), favEat: wished.filter((p) => p.cat === 'eat'), startDate: trip.start_date,
            stayByNight: sp.byNight,
            airport, landAt: booked?.out_arrive_time || null, flyAt: booked?.ret_depart_time || null,
          });
          // 시간이 정해진 예약(투어 등)은 그날 그 시간에 고정. 앞뒤 1시간 반 안에 다른 곳이 있으면 표시.
          const fixed = (await listBookings(trip.id).catch(() => [])).filter((b) => !['항공', '숙소'].includes(b.kind) && bookingDay(trip, b));
          const mins = (t) => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + m; };
          for (const b of fixed) {
            const d = plan.days[bookingDay(trip, b) - 1];
            if (!d) continue;
            const clash = d.filter((x) => x.category === '관광' && Math.abs(mins(x.start_time) - mins(b.at_time)) < 90);
            clash.forEach((x) => { x.note = `${x.note || ''} · ⚠ 예약한 “${b.title}”(${b.at_time})와 시간이 겹쳐요`; });
            d.push(bookingStop(b));
          }
          // 직접 넣은 장소 중 남기기로 한 곳: 원래 날짜·시간 그대로. 식사면 그 시간대 자동 식사는 뺀다.
          for (const k of keep) {
            const d = plan.days[k.day - 1];
            if (!d) continue;
            if (k.category === '식사') {
              for (let j = d.length - 1; j >= 0; j--) if (d[j].category === '식사' && k.start_time && d[j].start_time && Math.abs(mins(d[j].start_time) - mins(k.start_time)) < 90) d.splice(j, 1);
            } else if (k.start_time) {
              d.filter((x) => x.category === '관광' && x.start_time && Math.abs(mins(x.start_time) - mins(k.start_time)) < 90)
                .forEach((x) => { x.note = `${x.note || ''} · ⚠ 직접 넣은 “${k.title}”(${k.start_time})와 시간이 겹쳐요`; });
            }
            d.push({ kind: 'stop', start_time: k.start_time || null, title: k.title, category: k.category, note: k.note || null, lat: k.lat ?? null, lng: k.lng ?? null, url: k.url || null, rain_alt: k.rain_alt || null });
          }
          // 되돌리기용으로 지금 일정을 이 기기에 남겨 둔다 (여행 홈의 [이전 일정으로 되돌리기])
          if (items.length) { try { localStorage.setItem(`triplog:undo-plan:${trip.id}`, JSON.stringify({ at: Date.now(), rows: items })); } catch { /* 저장 공간 부족 */ } }
          await replaceAllDays(trip.id, plan.days);
          // 날짜별로 몇 곳 들어갔는지 (하루만 짠 것처럼 보이지 않게)
          const per = plan.days.map((d, i) => `${i + 1}일차 ${d.filter((x) => x.category === '관광').length}곳`).join(' · ');
          toast(`${days - 1}박 ${days}일 전체를 짰어요 — ${per}${plan.leftover.length ? `. 시간이 모자라 못 넣은 곳: ${plan.leftover.map((p) => p.name).join(', ')}` : ''}`, 7000);
          go(`/trip/${trip.id}?day=1`);
        } catch (err) {
          toast(err.message);
          makeBtn.disabled = false;
          makeBtn.textContent = '이대로 일정 짜기';
        }
      });
    },
  };
}
