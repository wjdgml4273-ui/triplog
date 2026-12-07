// 7 다녀온 후: 날짜별 기록(사진·일기) · 자동 요약 · 장소 평점 · 다음 여행에 복사
import { tripNav } from '../ui/trip-nav.js';
import { html, addDays, fmtMD, fmtDateLong, tripRange, toast } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, tripDest } from '../data/store.js';
import { addPhoto, listPhotos, photoUrl, setBestPhoto, removePhoto } from '../data/files.js';
import { hasMapsKey, mountTripMap } from '../ui/gmap.js';
import { legsWithEnds } from './edit.js';
import { go } from '../router.js';

const TABS = [
  { key: 'diary', label: '기록' },
  { key: 'summary', label: '요약' },
  { key: 'rate', label: '장소 평점' },
  { key: 'reuse', label: '다음 여행에' },
];
const won = (n) => Number(n || 0).toLocaleString('ko-KR');

export default async function after({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  const tab = TABS.some((t) => t.key === query.get('tab')) ? query.get('tab') : 'diary';
  const [items, entries, photos, ratings, expenses] = await Promise.all([
    store.getItinerary(trip.id), store.list('journal_entries', trip.id), listPhotos(trip.id),
    store.list('places', trip.id), store.list('expenses', trip.id),
  ]);
  const dayCount = Math.max(1, (trip.nights ?? 0) + 1, ...items.map((i) => i.day));
  const dateOf = (d) => (trip.start_date ? addDays(trip.start_date, d - 1) : `day-${d}`);
  const labelOf = (d) => (trip.start_date ? `${d}일차 · ${fmtMD(dateOf(d))}` : `${d}일차`);
  const stopsAll = items.filter((i) => i.kind === 'stop');
  // "아침·점심·저녁"처럼 이름 없는 식사는 장소로 치지 않는다
  const GENERIC = /^(아침|점심|저녁|식사|숙소 조식)$/;
  const visited = [...new Map(stopsAll.filter((s) => (s.category === '관광' || s.category === '식사') && !GENERIC.test(String(s.title).trim())).map((s) => [s.title, s])).values()];

  /* 기록 (날짜별이라 여행 날짜가 있어야 함) */
  const diary = () => !trip.start_date ? html`<div class="card empty-card"><b>여행 날짜를 먼저 정해 주세요</b><p class="muted">기록은 날짜별로 남겨요.</p><a class="btn btn-primary btn-small" href="#/trip/${trip.id}/timing">날짜 정하기</a></div>` : html`
    ${Array.from({ length: dayCount }, (_, i) => {
      const d = i + 1, date = dateOf(d);
      const e = entries.find((x) => x.entry_date === date);
      const ph = photos.filter((p) => p.date === date);
      const dayStops = stopsAll.filter((s) => s.day === d && s.category !== '숙소');
      return html`
        <section class="card diary" data-date="${date}" data-id="${e?.id || ''}">
          <div class="row-between"><h2 class="h3" style="margin:0">${labelOf(d)}</h2><span class="small muted">사진 ${ph.length}장</span></div>
          ${dayStops.length ? html`<p class="small muted diary-stops">${dayStops.map((s) => s.title).join(' → ')}</p>` : ''}
          <div class="photo-grid">
            ${ph.map((p) => html`
              <figure class="ph ${p.best ? 'is-best' : ''}" data-photo="${p.id}">
                <img alt="" loading="lazy">
                <button type="button" class="ph-best" aria-label="${p.best ? '대표 사진 해제' : '대표 사진으로'}">${p.best ? '대표' : '★'}</button>
                <button type="button" class="ph-del" aria-label="사진 지우기">${icon('close', 14, 2.4)}</button>
              </figure>`)}
            <label class="ph-add">${icon('plus', 22, 2)}<span class="small">사진 추가</span><input type="file" accept="image/*" multiple class="js-photo" hidden></label>
          </div>
          <label class="field" style="margin-top:12px"><span class="field-label">그날의 일기</span>
            <textarea class="input diary-text" rows="4" placeholder="오늘 좋았던 것, 아이들 반응, 다음엔 이렇게…">${e?.body || ''}</textarea></label>
          <div class="add-actions"><button type="button" class="btn btn-primary btn-small js-save">저장</button><span class="small muted js-state"></span></div>
        </section>`;
    })}
    <p class="hint">사진은 줄여서(장당 300KB 안팎) 계정에 올라가 폰·PC 어디서나 보여요. 별(★)을 누르면 요약의 대표 사진이 돼요.</p>`;

  /* 요약 */
  const legs = items.filter((i) => i.kind === 'leg');
  const km = Math.round(legs.reduce((s, l) => s + (Number(l.travel_km) || 0), 0));
  const spent = expenses.reduce((s, e) => s + (e.amount_krw || 0), 0);
  const best = photos.find((p) => p.best) || photos[0];
  const topRated = ratings.filter((r) => r.rating >= 4).sort((a, b) => b.rating - a.rating).slice(0, 5);
  const summary = () => html`
    <section class="summary">
      <div class="sum-hero" ${best ? html`data-photo="${best.id}"` : ''}>
        ${best ? html`<img alt="">` : html`<div class="sum-noimg">${icon('trips', 40, 1.4)}<span class="small">기록 탭에서 사진을 올리면 대표 사진이 여기에 나와요</span></div>`}
        <div class="sum-title"><b>${trip.title}</b><span>${tripRange(trip)}</span></div>
      </div>
      <dl class="sum-stats">
        <div><dt>여행</dt><dd><b class="num">${trip.nights ?? dayCount - 1}</b>박 <b class="num">${dayCount}</b>일</dd></div>
        <div><dt>다녀온 곳</dt><dd><b class="num">${visited.length}</b>곳</dd></div>
        <div><dt>이동</dt><dd><b class="num">${won(km)}</b>km</dd></div>
        <div><dt>쓴 돈</dt><dd><b class="num">${spent ? won(Math.round(spent / 10000)) : '—'}</b>${spent ? '만원' : ''}</dd></div>
        <div><dt>사진</dt><dd><b class="num">${photos.length}</b>장</dd></div>
        <div><dt>일기</dt><dd><b class="num">${entries.filter((e) => e.body).length}</b>일</dd></div>
      </dl>
      <div class="map sum-map" id="sum-map"></div>
      ${topRated.length ? html`<div class="card"><h2 class="h3">좋았던 곳</h2><ul class="top-list">${topRated.map((r) => html`<li><span class="stars">${'★'.repeat(r.rating)}</span><b>${r.name}</b>${r.revisit ? html`<span class="tag-ok tag-xs">또 갈래</span>` : ''}${r.memo ? html`<span class="muted small">${r.memo}</span>` : ''}</li>`)}</ul></div>` : ''}
      <p class="hint">요약은 일정·경비·사진·평점을 모아 자동으로 만들어요.</p>
    </section>`;

  /* 평점 */
  const rate = () => html`
    <section class="card">
      <h2 class="h3">다녀온 곳 평점</h2>
      ${visited.length ? html`<ul class="rate-list">
        ${visited.map((s) => {
          const r = ratings.find((x) => x.name === s.title) || {};
          return html`
            <li data-name="${s.title}" data-id="${r.id || ''}" data-cat="${s.category}" data-lat="${s.lat ?? ''}" data-lng="${s.lng ?? ''}">
              <div class="rate-head"><b>${s.title}</b><span class="muted small">${s.category}</span></div>
              <div class="stars-input" role="radiogroup" aria-label="${s.title} 평점">
                ${[1, 2, 3, 4, 5].map((n) => html`<button type="button" class="star-btn ${r.rating >= n ? 'on' : ''}" data-n="${n}" role="radio" aria-checked="${r.rating === n}" aria-label="${n}점">★</button>`)}
                <label class="revisit"><input type="checkbox" class="js-revisit" ${r.revisit ? 'checked' : ''}>또 갈래</label>
              </div>
              <input class="input input-sm js-memo" value="${r.memo || ''}" placeholder="한 줄 메모 (맛·가격·팁)">
            </li>`;
        })}
      </ul>
      <div class="add-actions"><button type="button" class="btn btn-primary btn-small" id="rate-save">평점 저장</button></div>`
      : html`<p class="muted">일정에 장소가 없어요.</p>`}
    </section>`;

  /* 다음 여행에 */
  const reuse = () => html`
    <section class="card">
      <h2 class="h3">준비물·할 일을 다음 여행에 복사</h2>
      <p class="muted" style="margin-top:0">이번 여행의 준비물 체크리스트와 할 일을 체크 안 된 상태로 다른 여행에 넣어요. 여행마다 처음부터 다시 적지 않아도 돼요.</p>
      <form id="reuse-form" class="inline-form">
        <label class="field" style="flex:1;min-width:220px"><span class="field-label">넣을 여행</span>
          <select class="input input-sm" name="target" id="reuse-target"><option value="">불러오는 중…</option></select></label>
        <button class="btn btn-primary btn-small" type="submit">복사하기</button>
      </form>
    </section>
    <section class="card">
      <h2 class="h3">여행 마무리</h2>
      <p class="muted" style="margin-top:0">완료로 표시하면 내 여행 목록에서 “완료”로 보여요.</p>
      <button class="btn btn-small" type="button" id="done-btn">${trip.status === 'done' ? '완료 표시 취소' : '이 여행을 완료로 표시'}</button>
    </section>`;

  const body = html`
    <div class="page page-wide-cards">
      ${tripNav(trip, 'after')}
      <h1 class="display-sm" style="margin-top:0">기록 <span class="muted small" style="font-weight:500">다녀온 뒤 사진·일기·평점</span></h1>
      <nav class="tabs" aria-label="다녀온 후 항목">
        ${TABS.map((t) => html`<a class="tab" href="#/trip/${trip.id}/after?tab=${t.key}" ${t.key === tab ? html`aria-current="page"` : ''}>${t.label}</a>`)}
      </nav>
      <div class="tab-body">${tab === 'diary' ? diary() : tab === 'summary' ? summary() : tab === 'rate' ? rate() : reuse()}</div>
    </div>`;

  return {
    title: '기록',
    active: 'trips',
    keepScroll: query.has('k'),
    body,
    async mount(root) {
      const reload = () => go(`/trip/${trip.id}/after?${new URLSearchParams({ tab, k: Date.now() })}`, { replace: true });
      // 사진 그리기
      root.querySelectorAll('[data-photo]').forEach(async (el) => {
        const url = await photoUrl(el.dataset.photo);
        const img = el.querySelector('img');
        if (url && img) img.src = url;
      });

      if (tab === 'diary') {
        let dirty = false;
        root.querySelectorAll('.diary').forEach((sec) => {
          const ta = sec.querySelector('.diary-text');
          const state = sec.querySelector('.js-state');
          ta.addEventListener('input', () => { dirty = true; state.textContent = '저장 안 됨'; });
          sec.querySelector('.js-save').addEventListener('click', async () => {
            const bodyText = ta.value.trim();
            if (sec.dataset.id) await store.patch('journal_entries', sec.dataset.id, { body: bodyText });
            else { const r = await store.insert('journal_entries', { trip_id: trip.id, entry_date: sec.dataset.date, body: bodyText, photo_paths: [] }); sec.dataset.id = r.id; }
            dirty = false; state.textContent = '저장했어요';
          });
          sec.querySelector('.js-photo').addEventListener('change', async (e) => {
            const files = [...e.target.files];
            if (!files.length) return;
            state.textContent = `사진 ${files.length}장 줄여서 저장하는 중…`;
            for (const f of files) await addPhoto(trip.id, sec.dataset.date, f);
            if (dirty && !confirm('일기에 저장 안 한 글이 있어요. 사진을 넣으면 화면이 새로 그려져요. 계속할까요?')) return;
            reload();
          });
          sec.querySelectorAll('.ph').forEach((fig) => {
            fig.querySelector('.ph-best').addEventListener('click', async () => { await setBestPhoto(trip.id, fig.dataset.photo); reload(); });
            fig.querySelector('.ph-del').addEventListener('click', async () => {
              if (!confirm('이 사진을 지울까요?')) return;
              await removePhoto(fig.dataset.photo); reload();
            });
          });
        });
        root.querySelector('.page').addEventListener('click', (e) => {
          const a = e.target.closest('a[href^="#/"]');
          if (a && dirty && !confirm('저장하지 않은 일기가 있어요. 그래도 나갈까요?')) { e.preventDefault(); e.stopPropagation(); }
        }, true);
      }

      if (tab === 'summary') {
        const el = root.querySelector('#sum-map');
        const pts = stopsAll.filter((s) => s.lat != null);
        let n = 0;
        const pins = [...new Map(pts.map((s) => [`${s.lat},${s.lng}`, s])).values()]
          .map((s) => ({ ...s, name: s.title, tag: s.category, label: s.category === '관광' ? String(++n) : s.category === '식사' ? '식' : s.category === '숙소' ? '숙' : '' }));
        const allLegs = [];
        for (let d = 1; d <= dayCount; d++) allLegs.push(...legsWithEnds(items.filter((i) => i.day === d)));
        if (hasMapsKey() && pins.length) mountTripMap(el, pins, allLegs, { legMs: 350 }).catch(() => { el.remove(); });
        else el.remove();
      }

      if (tab === 'rate') {
        root.querySelectorAll('.rate-list li').forEach((li) => {
          li.querySelectorAll('.star-btn').forEach((b) => b.addEventListener('click', () => {
            const n = Number(b.dataset.n);
            li.dataset.rating = n;
            li.querySelectorAll('.star-btn').forEach((x) => { x.classList.toggle('on', Number(x.dataset.n) <= n); x.setAttribute('aria-checked', String(Number(x.dataset.n) === n)); });
          }));
        });
        root.querySelector('#rate-save')?.addEventListener('click', async () => {
          for (const li of root.querySelectorAll('.rate-list li')) {
            const old = ratings.find((x) => x.id === li.dataset.id);
            const rating = li.dataset.rating ? Number(li.dataset.rating) : old?.rating ?? null;
            const row = { rating, revisit: li.querySelector('.js-revisit').checked, memo: li.querySelector('.js-memo').value.trim() || null };
            if (!rating && !row.memo && !row.revisit && !old) continue;
            if (old) await store.patch('places', old.id, row);
            else await store.insert('places', { trip_id: trip.id, name: li.dataset.name, category: li.dataset.cat, lat: li.dataset.lat ? Number(li.dataset.lat) : null, lng: li.dataset.lng ? Number(li.dataset.lng) : null, ...row });
          }
          toast('평점을 저장했어요');
          reload();
        });
      }

      if (tab === 'reuse') {
        const sel = root.querySelector('#reuse-target');
        const others = (await store.listTrips()).filter((t) => t.id !== trip.id);
        sel.innerHTML = others.length ? String(html`${others.map((t) => html`<option value="${t.id}">${t.title} (${tripRange(t)})</option>`)}`) : '<option value="">다른 여행이 없어요 — 먼저 새 여행을 만드세요</option>';
        root.querySelector('#reuse-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const target = sel.value;
          if (!target) return toast('넣을 여행을 먼저 만들어 주세요');
          const [mine, theirs] = await Promise.all([store.list('tasks', trip.id), store.list('tasks', target)]);
          const have = new Set(theirs.map((t) => t.content));
          let n = 0;
          for (const t of mine) {
            if (have.has(t.content)) continue;
            await store.insert('tasks', { trip_id: target, content: t.content, due_offset: t.due_offset, is_packing: t.is_packing, done: false, sort: theirs.length + n++ });
          }
          await store.updateTrip(target, { prep_seeded: true });
          toast(`${n}개를 넣었어요`);
        });
        root.querySelector('#done-btn').addEventListener('click', async () => {
          await store.updateTrip(trip.id, { status: trip.status === 'done' ? 'booked' : 'done' });
          toast(trip.status === 'done' ? '완료 표시를 풀었어요' : '완료로 표시했어요');
          reload();
        });
      }
    },
  };
}
