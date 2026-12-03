// 4 일정 편집: 하루씩 장소를 찾아 넣고, 고치고, 지우고, 이동 시간을 구글로 계산한다.
// 원칙: 입력은 [추가]·[저장]을 눌러야 저장. 장소는 시간 순으로 자동 정렬, 이동 구간은 자동 생성.
import { html, fmtShort, addDays, toast } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, tripDest, saveDay } from '../data/store.js';
import { legText } from '../ui/itinerary.js';
import { hasMapsKey, mountTripMap, searchPlaces } from '../ui/gmap.js';
import { fillDayRoutes } from '../data/route-fill.js';
import { go } from '../router.js';

const CATS = ['관광', '식사', '숙소', '이동'];

// 구글 지도 링크에서 좌표 뽑기 (…/@10.21,103.96,15z 또는 ?q=10.21,103.96)
function coordsFromLink(s) {
  const m = String(s).match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || String(s).match(/[?&](?:q|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || String(s).match(/^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}

export default async function edit({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  const items = await store.getItinerary(trip.id);
  const dayCount = Math.max(1, trip.nights != null ? trip.nights + 1 : 1, ...items.map((i) => i.day));
  const day = Math.min(Math.max(Number(query.get('day')) || 1, 1), dayCount);
  const dayItems = items.filter((i) => i.day === day);
  const stops = dayItems.filter((i) => i.kind === 'stop');
  const editId = query.get('edit');
  const keyOk = hasMapsKey();
  const estimatedLegs = dayItems.filter((i) => i.kind === 'leg' && i.travel_estimated !== false).length;

  const catSelect = (name, v) => html`<select class="input input-sm" name="${name}">${CATS.map((c) => html`<option ${c === v ? 'selected' : ''}>${c}</option>`)}</select>`;

  const stopForm = (s, id) => html`
    <form class="stop-form grid-form" data-id="${id || ''}">
      <label class="field"><span class="field-label">시간</span><input class="input input-sm" type="time" name="time" value="${s.start_time || ''}"></label>
      <label class="field"><span class="field-label">분류</span>${catSelect('cat', s.category || '관광')}</label>
      <label class="field span-2"><span class="field-label">이름</span><input class="input input-sm" name="name" value="${s.title || ''}" required></label>
      <label class="field span-all"><span class="field-label">메모</span><input class="input input-sm" name="note" value="${s.note || ''}" placeholder="무엇을 하는지, 팁"></label>
      <label class="field span-2"><span class="field-label">비 오면 (대안)</span><input class="input input-sm" name="rain" value="${s.rain_alt || ''}" placeholder="예: 실내 아쿠아리움"></label>
      <label class="field span-2"><span class="field-label">링크</span><input class="input input-sm" name="url" type="url" value="${s.url || ''}" placeholder="구글 지도·맛집 글 주소"></label>
      <label class="field span-all"><span class="field-label">위치 ${s.lat != null ? html`<span class="muted">· 지정됨 ${Number(s.lat).toFixed(4)}, ${Number(s.lng).toFixed(4)}</span>` : html`<span class="muted">· 없음 (지도에 안 나와요)</span>`}</span>
        <input class="input input-sm" name="loc" placeholder="구글 지도 링크나 '위도, 경도'를 붙여 넣으면 위치가 바뀌어요"></label>
      <input type="hidden" name="lat" value="${s.lat ?? ''}"><input type="hidden" name="lng" value="${s.lng ?? ''}">
      <div class="span-all add-actions">
        <button class="btn btn-primary btn-small" type="submit">${id ? '저장' : html`${icon('plus', 18, 2)}일정에 추가`}</button>
        ${id ? html`<a class="btn btn-small" href="#/trip/${trip.id}/edit?day=${day}">취소</a>` : ''}
      </div>
    </form>`;

  const list = html`
    <ol class="edit-list">
      ${dayItems.map((it) => it.kind === 'leg'
        ? html`<li class="edit-leg">${icon(it.travel_mode === 'walking' ? 'walk' : it.travel_mode === 'sea' ? 'wave' : 'car', 16, 2)}${legText({ mode: it.travel_mode, minutes: it.travel_minutes, km: it.travel_km, estimated: it.travel_estimated })}</li>`
        : it.id === editId
          ? html`<li class="edit-stop is-editing">${stopForm(it, it.id)}</li>`
          : html`
            <li class="edit-stop" data-id="${it.id}">
              <span class="stop-time num">${it.start_time || '—'}</span>
              <div class="edit-main">
                <b>${it.title}</b> <span class="muted small">${it.category || ''}${it.lat == null ? ' · 위치 없음' : ''}</span>
                ${it.note ? html`<div class="stop-note">${it.note}</div>` : ''}
                ${it.rain_alt ? html`<div class="stop-rain">${icon('rain', 14, 2)}비 오면: ${it.rain_alt}</div>` : ''}
              </div>
              <span class="edit-actions">
                <a class="icon-btn icon-btn-sm" href="#/trip/${trip.id}/edit?day=${day}&edit=${it.id}" aria-label="${it.title} 고치기">${icon('edit', 18)}</a>
                <button type="button" class="icon-btn icon-btn-sm js-del" aria-label="${it.title} 지우기">${icon('close', 18)}</button>
              </span>
            </li>`)}
    </ol>`;

  const body = html`
    <div class="page page-wide-cards">
      <a class="crumb" href="#/trip/${trip.id}?day=${day}">${icon('back', 16, 2)}${trip.title}</a>
      <div class="row-between"><h1 class="display-sm" style="margin-top:0">일정 편집</h1>
        <a class="btn btn-small" href="#/trip/${trip.id}/import">${icon('download', 18)}일정 붙여넣기</a></div>
      <nav class="day-tabs" aria-label="일차 선택">
        ${Array.from({ length: dayCount }, (_, i) => html`
          <a class="day-tab" href="#/trip/${trip.id}/edit?day=${i + 1}" ${i + 1 === day ? html`aria-current="true"` : ''}>
            <span class="dt-top">${i + 1}일</span><span class="dt-bottom">${trip.start_date ? fmtShort(addDays(trip.start_date, i)) : ''}</span>
          </a>`)}
      </nav>
      <div class="edit-grid ${keyOk ? 'has-map' : ''}">
        <div>
          <section class="card">
            <div class="row-between"><h2 class="h3" style="margin:0">${day}일차</h2>
              ${keyOk && estimatedLegs ? html`<button type="button" class="btn btn-small" id="calc">실제 도로 경로 받기 (${estimatedLegs}구간)</button>` : ''}</div>
            ${stops.length ? list : html`<p class="muted">아직 장소가 없어요. 아래에서 찾아 넣거나, <a href="#/trip/${trip.id}/import">받아 둔 일정표를 붙여 넣거나</a>, <a href="#/trip/${trip.id}/auto">가고 싶은 곳을 찜해 자동으로 짜세요</a>.</p>`}
            <p class="hint">장소는 시간 순으로 자동 정렬되고, 장소 사이 이동 구간은 자동으로 생겨요. “약”이 붙은 이동 시간은 직선거리로 어림한 값이에요. 여행 홈에서 지도를 열면 실제 도로 경로로 자동으로 바뀌어요.</p>
          </section>

          <section class="card">
            <h2 class="h3">장소 추가</h2>
            ${keyOk ? html`
              <form id="search-form" class="inline-form" style="margin-top:0">
                <label class="field" style="flex:1;min-width:200px"><span class="field-label">구글 지도에서 찾기</span><input class="input input-sm" name="q" placeholder="예: 사오 비치, 즈엉동 야시장, 해산물 식당"></label>
                <button class="btn btn-small" type="submit">${icon('search', 18)}찾기</button>
              </form>
              <ul id="results" class="result-list result-inline" hidden></ul>`
              : html`<p class="hint" style="margin-top:0">구글 지도 키를 넣으면 장소 이름으로 검색해 위치까지 한 번에 넣을 수 있어요. 지금은 구글 지도 링크를 붙여 넣어 위치를 지정할 수 있어요.</p>`}
            ${keyOk ? html`<details class="add-fold" id="add-fold"><summary class="link-btn small">검색에 없으면 직접 입력</summary>` : ''}
            <div id="add-slot">${stopForm({ category: '관광' }, null)}</div>
            ${keyOk ? html`</details>` : ''}
          </section>
        </div>
        ${keyOk ? html`<div class="edit-map-col"><div class="map edit-map" id="edit-map"></div></div>` : ''}
      </div>
    </div>`;

  return {
    title: '일정 편집',
    active: 'trips',
    keepScroll: query.has('k') || query.has('edit'),
    body,
    mount(root) {
      const reload = (extra = {}) => go(`/trip/${trip.id}/edit?${new URLSearchParams({ day, k: Date.now(), ...extra })}`, { replace: true });
      const stopFromForm = (form) => {
        const f = new FormData(form);
        let lat = f.get('lat') === '' ? null : Number(f.get('lat'));
        let lng = f.get('lng') === '' ? null : Number(f.get('lng'));
        const loc = f.get('loc');
        if (loc) {
          const c = coordsFromLink(loc);
          if (!c) { toast('링크에서 위치를 찾지 못했어요. 구글 지도에서 장소를 연 주소를 붙여 넣어 주세요.'); return null; }
          ({ lat, lng } = c);
        }
        return {
          kind: 'stop', start_time: f.get('time') || null, category: f.get('cat'), title: f.get('name').trim(),
          note: f.get('note').trim() || null, rain_alt: f.get('rain').trim() || null, url: f.get('url') || null, lat, lng,
        };
      };

      // 고치기·추가
      root.querySelectorAll('.stop-form').forEach((form) => form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const st = stopFromForm(form);
        if (!st) return;
        const id = form.dataset.id;
        const next = id ? stops.map((s) => (s.id === id ? { ...s, ...st } : s)) : [...stops, st];
        await saveDay(trip.id, day, next);
        toast(id ? '저장했어요' : '일정에 넣었어요');
        reload();
      }));
      // 입력 중 다른 곳으로 가면 경고 (저장 안 한 내용)
      let dirty = false;
      root.querySelectorAll('.stop-form input, .stop-form select').forEach((el) => el.addEventListener('input', () => { dirty = true; }));
      root.querySelectorAll('.stop-form').forEach((f) => f.addEventListener('submit', () => { dirty = false; }));
      const guard = (e) => {
        const a = e.target.closest('a[href^="#/"]');
        if (a && dirty && !confirm('저장하지 않은 내용이 있어요. 그래도 나갈까요?')) { e.preventDefault(); e.stopPropagation(); }
      };
      root.querySelector('.page').addEventListener('click', guard, true);

      root.querySelectorAll('.edit-stop .js-del').forEach((b) => b.addEventListener('click', async () => {
        const id = b.closest('.edit-stop').dataset.id;
        const s = stops.find((x) => x.id === id);
        if (!confirm(`“${s.title}”을(를) 일정에서 지울까요?`)) return;
        await saveDay(trip.id, day, stops.filter((x) => x.id !== id));
        reload();
      }));

      // 구글 장소 검색
      const sf = root.querySelector('#search-form');
      sf?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = new FormData(sf).get('q').trim();
        if (!q) return;
        const ul = root.querySelector('#results');
        ul.hidden = false;
        ul.innerHTML = '<li class="empty">찾는 중…</li>';
        try {
          const center = stops.find((s) => s.lat != null) || dest;
          const found = await searchPlaces(q, center);
          ul.innerHTML = found.length ? String(html`${found.map((p, i) => html`
            <li><button type="button" class="result-btn" data-i="${i}"><b>${p.name}</b><span class="muted small">${p.type ? `${p.type} · ` : ''}${p.address || ''}</span></button></li>`)}`)
            : '<li class="empty">결과가 없어요. 다른 이름으로 찾아 보세요.</li>';
          ul.querySelectorAll('.result-btn').forEach((btn) => btn.addEventListener('click', () => {
            const p = found[Number(btn.dataset.i)];
            const form = root.querySelector('#add-slot .stop-form');
            const fold = root.querySelector('#add-fold');
            if (fold) fold.open = true; // 고른 장소로 채운 양식을 보여 준다 (시간만 넣으면 끝)
            form.name.value = p.name;
            form.lat.value = p.lat; form.lng.value = p.lng;
            if (p.url) form.url.value = p.url;
            if (/식당|레스토랑|카페|음식|restaurant|cafe|food/i.test(p.type)) form.cat.value = '식사';
            if (/호텔|리조트|숙박|hotel|resort|lodging/i.test(p.type)) form.cat.value = '숙소';
            ul.hidden = true;
            dirty = true;
            form.time.focus();
            toast(`${p.name} 위치를 넣었어요. 시간을 정하고 [일정에 추가]를 누르세요.`);
          }));
        } catch (err) {
          ul.innerHTML = String(html`<li class="empty">검색이 안 돼요: ${err.message}${/not enabled|API_KEY|REQUEST_DENIED|PERMISSION|403/i.test(err.message) ? '. 구글 클라우드에서 Places API (New)가 켜져 있는지 확인해 주세요.' : ''}</li>`);
        }
      });

      // 구글로 이동 시간 계산
      root.querySelector('#calc')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = '계산 중…';
        const { ok, fail, sea, lastErr } = await fillDayRoutes(trip.id, day);
        toast([ok ? `${ok}구간을 실제 도로 경로로 바꿨어요` : '', sea ? `${sea}구간은 도로가 없는 바다 구간(배·케이블카)으로 표시했어요` : '', fail ? `${fail}구간 실패: ${lastErr}` : ''].filter(Boolean).join(' · ') || '바꿀 구간이 없어요', 3500);
        reload();
      });

      // 지도
      const mapEl = root.querySelector('#edit-map');
      if (mapEl) {
        let n = 0;
        const pins = stops.filter((s) => s.lat != null).map((s) => ({ ...s, name: s.title, tag: s.category, label: s.category === '관광' ? String(++n) : s.category === '식사' ? '식' : s.category === '숙소' ? '숙' : '' }));
        const legs = legsWithEnds(dayItems);
        mountTripMap(mapEl, pins, legs, { animate: false }).catch((err) => { mapEl.innerHTML = String(html`<p class="map-error">${err.message}</p>`); });
      }
    },
  };
}

// 이동 구간마다 출발·도착 좌표를 붙인다 (지도 선 그리기용)
export function legsWithEnds(dayItems) {
  return dayItems.map((it, j) => {
    if (it.kind !== 'leg') return null;
    const from = [...dayItems.slice(0, j)].reverse().find((x) => x.kind === 'stop' && x.lat != null);
    const to = dayItems.slice(j + 1).find((x) => x.kind === 'stop' && x.lat != null);
    return from && to ? { from: { lat: from.lat, lng: from.lng }, to: { lat: to.lat, lng: to.lng }, polyline: it.route_polyline } : null;
  }).filter(Boolean);
}
