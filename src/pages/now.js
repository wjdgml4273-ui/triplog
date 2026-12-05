// 6 여행 중: 지금 뭐 하지? — 오늘 일정에서 다음 장소, 길찾기·그랩, 오늘 날씨, 바로가기
import { isGuestTrip } from '../data/store.js';
import { tripNav } from '../ui/trip-nav.js';
import { ongoingTrip } from '../ui/shell.js';
import { html, addDays, parseDate, fmtMD, localToday } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, tripDest } from '../data/store.js';
import { getForecast } from '../data/forecast.js';
import { legText } from '../ui/itinerary.js';

const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export default async function now({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  if (!isGuestTrip(trip)) await import('../data/stay-sync.js').then((m) => m.syncStayStops(trip)).catch(() => []);
  const items = await store.getItinerary(trip.id);
  const dayCount = Math.max(1, (trip.nights ?? 0) + 1, ...items.map((i) => i.day));

  // 오늘이 여행 기간이면 그날, 아니면 고른 날(기본 1일차)을 미리보기
  const todayIso = localToday();
  let liveDay = null;
  if (trip.start_date) {
    const n = Math.round((parseDate(todayIso) - parseDate(trip.start_date)) / 86400000) + 1;
    if (n >= 1 && n <= dayCount) liveDay = n;
  }
  const day = Number(query.get('day')) || liveDay || 1;
  const live = liveDay === day;
  const dayItems = items.filter((i) => i.day === day);
  const stops = dayItems.filter((i) => i.kind === 'stop');
  const t = nowHM();
  const nextIdx = live ? Math.max(0, stops.findIndex((s) => (s.start_time || '99:99') >= t)) : 0;
  const next = stops.length ? stops[nextIdx === -1 ? stops.length - 1 : nextIdx] : null;
  const legBefore = next ? (() => { const j = dayItems.indexOf(next); const l = dayItems[j - 1]; return l?.kind === 'leg' ? l : null; })() : null;
  const date = trip.start_date ? addDays(trip.start_date, day - 1) : null;

  const nav = (s) => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}&travelmode=${legBefore?.travel_mode === 'walking' ? 'walking' : 'driving'}`;

  const body = html`
    <div class="page page-narrow now-page">
      ${tripNav(trip, 'today')}
      <div class="row-between" style="align-items:center">
        <h1 class="display-sm" style="margin:0">${live ? '지금 뭐 하지?' : '여행 당일 화면'}</h1>
        <span class="small muted">${date ? fmtMD(date) : ''}${live ? ` · ${t}` : ''}</span>
      </div>
      ${live ? '' : html`<div class="card now-explain">
        <b>여행 기간에 앱을 열면 이 화면이 먼저 나와요.</b>
        <p class="small muted" style="margin:6px 0 0">지금 시간에 맞춰 <b>다음 갈 곳</b>을 크게 보여 주고, 길찾기·그랩·오늘 날씨·경비 적기를 한 번에 눌러요. 아래는 ${day}일차로 만든 예시예요. 일정은 [일정] 탭에서 보고 고치면 돼요.</p>
      </div>`}

      <div class="weather-note" id="now-wx">${icon('sun', 16)}<span>날씨 불러오는 중…</span></div>

      ${next ? html`
        <section class="next-card">
          <span class="small">${live ? '다음 장소' : '첫 장소'}</span>
          <div class="next-time num">${next.start_time || ''}</div>
          <h2 class="next-name" data-tr="name">${next.title}</h2>
          ${next.note ? html`<p class="next-note">${next.note}</p>` : ''}
          ${next.rain_alt ? html`<p class="stop-rain">${icon('rain', 14, 2)}비 오면: ${next.rain_alt}</p>` : ''}
          ${legBefore ? html`<p class="small next-leg">${icon(legBefore.travel_mode === 'walking' ? 'walk' : legBefore.travel_mode === 'sea' ? 'wave' : 'car', 16, 2)}${legText({ mode: legBefore.travel_mode, minutes: legBefore.travel_minutes, km: legBefore.travel_km, estimated: legBefore.travel_estimated })}</p>` : ''}
          ${next.lat != null ? html`
            <div class="next-actions">
              <a class="btn btn-primary" href="${nav(next)}" target="_blank" rel="noopener">${icon('map', 18)}길찾기</a>
              <a class="btn" href="grab://open?screenType=BOOKING&dropOffKeywords=${encodeURIComponent(next.title)}">그랩 열기</a>
              ${next.url ? html`<a class="btn" href="${next.url}" target="_blank" rel="noopener">장소 정보</a>` : ''}
            </div>
            <p class="hint">그랩은 휴대폰에 앱이 깔려 있어야 열려요. 목적지가 안 들어가면 앱에서 장소 이름을 붙여 넣으세요.</p>` : ''}
        </section>` : html`<div class="card empty-card"><b>이날 일정이 없어요</b><a class="btn btn-small" href="#/trip/${trip.id}/auto">일정 짜기</a></div>`}

      ${live && stops.length > 1 ? html`
        <section class="card">
          <h2 class="h3">오늘 일정</h2>
          <ol class="mini-plan">
            ${stops.map((s, i) => html`<li class="${s === next ? 'is-next' : live && i < nextIdx ? 'is-past' : ''}"><span class="num">${s.start_time || ''}</span><span data-tr="name">${s.title}</span></li>`)}
          </ol>
        </section>` : ''}

      <ul class="quick-grid">
        <li><a href="#/trip/${trip.id}/money">${icon('archive', 22)}<b>경비 적기</b></a></li>
        <li><a href="#/trip/${trip.id}/phrases">${icon('journal', 22)}<b>현지어 카드</b></a></li>
        <li><a href="#/trip/${trip.id}/prep?tab=info">${icon('check', 22)}<b>비상 정보</b></a></li>
        <li><a href="#/trip/${trip.id}/prep?tab=docs">${icon('bookmark', 22)}<b>예약 서류</b></a></li>
      </ul>
    </div>`;

  return {
    title: '지금 뭐 하지?',
    active: ongoingTrip([trip]) ? 'today' : 'trips',
    body,
    async mount(root) {
      const el = root.querySelector('#now-wx');
      const set = (txt, rainy) => { el.lastElementChild.textContent = txt; el.classList.toggle('is-rain', !!rainy); };
      if (dest?.lat == null) return set('날씨 정보 없음');
      const fc = await getForecast(dest.lat, dest.lng);
      const f = fc?.[date || todayIso];
      if (f) set(`${live ? '오늘' : fmtMD(date)} ${f.text} · 낮 ${f.hi}° 밤 ${f.lo}° · 비 확률 ${f.rain}%`, f.rain >= 60);
      else set('예보는 16일 안의 날짜만 나와요');
    },
  };
}
