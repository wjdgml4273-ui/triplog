// 4 여행 홈: 항공 요약 카드 + 일차 탭 + 동선 지도 + 일정
// 지도는 M3에서 구글 Maps JavaScript API + Routes API로 교체한다. 지금은 좌표로 그린 미리보기.
import { isGuestTrip } from '../data/store.js';
import { tripNav } from '../ui/trip-nav.js';
import { html, dday, tripRange, fmtShort, addDays, parseDate, gmapsRouteUrl, toast, friendlyError } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, catalog, tripDest } from '../data/store.js';
import { itineraryList, dayStops, dayTotals } from '../ui/itinerary.js';
import { go } from '../router.js';
import { hasMapsKey, mountTripMap } from '../ui/gmap.js';
import { legsWithEnds } from './edit.js';
import { getForecast, FORECAST_DAYS } from '../data/forecast.js';
import { fillDayRoutes } from '../data/route-fill.js';
import { originFor } from '../data/home-airport.js';
import { saveDay } from '../data/store.js';
import { nearbyFood, openAt, hoursText } from '../data/places.js';
import { fromRow } from './auto.js';

export const STAGES = [
  { key: 'timing', label: '시기', desc: '후보 기간 비교', m: null },
  { key: 'plan', label: '계획', desc: '항공권·숙소·예산', m: null },
  { key: 'prep', label: '준비', desc: '할 일·준비물·서류·비상', m: null },
  { key: 'now', label: '여행 중', desc: '지금 뭐 하지?·경비·현지어', m: null },
  { key: 'after', label: '다녀온 후', desc: '사진·일기·요약·평점', m: null },
];

export default async function trip({ params, query }) {
  const t = await store.getTrip(params.id);
  if (!t) throw new Error('여행을 찾을 수 없어요.');
  // 숙소를 바꿨으면 이미 짠 일정의 숙소 줄도 새 숙소로 (조용히)
  const guest = isGuestTrip(t);
  const staySynced = guest ? [] : await import('../data/stay-sync.js').then((m) => m.syncStayStops(t)).catch(() => []);
  const [dest, items, counts, flights] = await Promise.all([
    tripDest(t),
    store.getItinerary(t.id),
    store.tripCounts(t.id),
    store.list('flight_prices', t.id),
  ]);
  const origin = originFor(t, flights);
  const bookedFlight = flights.find((f) => f.booked);

  const dayCount = Math.max(1, t.nights != null ? t.nights + 1 : 1, ...items.map((i) => i.day));
  const day = Math.min(Math.max(Number(query.get('day')) || 1, 1), dayCount);
  const dayItems = items.filter((i) => i.day === day);
  const stops = dayStops(dayItems);
  const totals = dayTotals(dayItems);
  const d = dday(t.start_date);
  const dateFor = (i) => (t.start_date ? fmtShort(addDays(t.start_date, i)) : '—');

  const ticket = html`
    <section class="ticket" aria-label="여행 요약">
      <div class="ticket-top">
        <div class="ticket-row">
          <span class="muted small">${tripRange(t)}</span>
          ${d ? html`<span class="badge-amber">${d}</span>` : html`<a class="small strong" href="#/trip/${t.id}/timing">${t.start_date ? '기간 보기' : '날짜 정하기'}</a>`}
        </div>
        <div class="ticket-route">
          <div><div class="iata">${origin.iata}</div><div class="muted small">${origin.label}${origin.unset ? html` · <a href="#/settings">바꾸기</a>` : ''}</div></div>
          <svg width="110" height="40" viewBox="0 0 110 40" aria-hidden="true"><path d="M4 30 Q55 -2 106 30" fill="none" stroke="#9FB3BF" stroke-width="1.5" stroke-dasharray="3 5"/><path d="M51 9l8 4-8 4 2-4z" fill="#17607C"/></svg>
          <div class="ta-r"><div class="iata iata-sea">${t.airport || dest?.airport || '—'}</div><div class="muted small">${dest?.name || ''}</div></div>
        </div>
      </div>
      <div class="ticket-tear" aria-hidden="true"></div>
      <div class="ticket-links">
        <a href="#/trip/${t.id}/plan?tab=flight"><span>항공권</span><b>${counts.bookedFlight ? `예약 ${Math.round(counts.bookedFlight / 10000)}만원` : counts.minFlight ? `최저 ${Math.round(counts.minFlight / 10000)}만원` : '검색 전'}</b></a>
        <a href="#/trip/${t.id}/plan?tab=stay"><span>숙소</span><b class="ellipsis">${counts.pickedStay || (counts.stays ? `후보 ${counts.stays}곳` : '후보 없음')}</b></a>
        <a href="#/trip/${t.id}/prep"><span>할 일</span><b>${counts.tasksTotal ? `${counts.tasksTotal}개 중 ${counts.tasksDone}개` : t.prep_seeded ? '없음' : '목록 보기'}</b></a>
      </div>
    </section>`;

  // 진행 단계: 무엇을 했고 다음에 뭘 하면 되는지
  const hasPlan = items.some((i) => i.kind === 'stop' && i.category === '관광');
  const todayIso = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const endIso = t.start_date ? addDays(t.start_date, t.nights ?? 0) : null;
  const phase = !t.start_date ? 'before' : todayIso < t.start_date ? 'before' : todayIso <= endIso ? 'during' : 'after';
  const steps = [
    { label: '날짜', done: !!t.start_date, href: `#/trip/${t.id}/timing`, next: '언제 갈지 정하기', why: '후보 기간을 넣으면 날씨·연차·연휴를 비교해 드려요.' },
    { label: '항공권', done: !!bookedFlight, href: `#/trip/${t.id}/plan?tab=flight`, next: '항공권 찾아보고 예약 표시하기', why: `${origin.label} 출발로 날짜가 채워진 검색 링크가 있어요. 예약하면 비행기 시간에 맞춰 일정이 짜여요.` },
    { label: '숙소', done: !!counts.pickedStay, href: `#/trip/${t.id}/plan?tab=stay`, next: '숙소 후보 비교하고 정하기', why: '정한 숙소가 일정의 출발·도착점이 돼요.' },
    { label: '일정', done: hasPlan, href: `#/trip/${t.id}/auto`, next: '가고 싶은 곳 찜하고 일정 자동으로 짜기', why: '명소·맛집·카페·야경·숨은 명소 중 찜한 곳으로 날짜별 일정을 짜 드려요.' },
    { label: '준비', done: counts.tasksTotal > 0 && counts.tasksDone === counts.tasksTotal, href: `#/trip/${t.id}/prep`, next: '준비할 일 챙기기', why: counts.tasksTotal ? `할 일 ${counts.tasksTotal}개 중 ${counts.tasksDone}개 했어요.` : '여권·보험·환전 같은 할 일 목록을 만들어 드려요.' },
    { label: '여행 중', done: phase === 'after', href: `#/trip/${t.id}/now`, next: '오늘 일정 보기', why: '지금 시간에 맞춰 다음 장소·길찾기·경비 적기·현지어 카드를 한 화면에서 봐요.' },
    { label: '다녀온 후', done: false, href: `#/trip/${t.id}/after`, next: '사진·일기로 여행 기록 남기기', why: '날마다 사진과 한 줄 일기를 남기고, 다녀온 곳에 평점을 매겨요.' },
  ];
  // 여행 중·다녀온 뒤에는 그 단계가 '다음 할 일' (준비가 덜 됐어도)
  const nextStep = phase === 'during' ? steps.at(-2) : phase === 'after' ? steps.at(-1) : steps.slice(0, -2).find((x) => !x.done) || null;
  const flightTimeMissing = bookedFlight && !bookedFlight.out_arrive_time;
  const progress = html`
    <section class="progress card" aria-label="준비 진행">
      <ol class="steps">
        ${steps.map((x) => html`<li class="${x.done ? 'is-done' : ''} ${x === nextStep ? 'is-next' : ''}"><a href="${x.href}"><i aria-hidden="true">${x.done ? icon('check', 12, 3) : ''}</i><span>${x.label}</span></a></li>`)}
      </ol>
      ${!guest && nextStep ? html`
        <a class="next-act" href="${nextStep.href}">
          <span><span class="muted small">다음 할 일</span><b>${nextStep.next}</b><span class="muted small">${nextStep.why}</span></span>
          ${icon('chevron', 20, 2)}
        </a>` : guest ? '' : html`<p class="muted small" style="margin:10px 0 0">준비가 다 됐어요. 출발하면 앱을 열자마자 오늘 일정이 나와요.</p>`}
      ${flightTimeMissing ? html`<a class="small strong" href="#/trip/${t.id}/plan?tab=flight&book=${bookedFlight.id}">예약한 항공편의 도착·출발 시각을 넣어 주세요 →</a>` : ''}
    </section>`;

  const tabs = html`
    <nav class="day-tabs" aria-label="여행 날짜">
      ${Array.from({ length: dayCount }, (_, i) => html`
        <a class="day-tab day-tab-tall" href="#/trip/${t.id}?day=${i + 1}" ${i + 1 === day ? html`aria-current="true"` : ''}>
          <span class="dt-top">${i + 1}일</span><span class="dt-bottom num">${dateFor(i)}</span>${(() => { const n = items.filter((x) => x.day === i + 1 && x.kind === 'stop' && x.category === '관광').length; return html`<span class="dt-n">${n ? `${n}곳` : ''}</span>`; })()}
        </a>`)}
    </nav>`;

  const mapBox = html`
    <div class="map">
      ${routePreview(stops, day)}
      <div class="map-info">
        <div class="muted small">${day}일차 동선${t.start_date ? ` · ${fmtShort(addDays(t.start_date, day - 1))}` : ''}</div>
        <div class="map-totals"><span>이동 <b class="num">${totals.time}</b></span><span>거리 <b class="num">${totals.km}km</b></span></div>
      </div>
      <div class="map-tools">
        <a class="map-btn map-btn-text" href="${gmapsRouteUrl(stops)}" target="_blank" rel="noopener">구글 지도에서 열기</a>
        <button class="map-btn js-replay" type="button" aria-label="동선 다시 재생">${icon('replay', 20)}</button>
      </div>
      ${hasMapsKey() ? '' : html`<span class="map-note">간단한 동선 미리보기예요</span>`}
    </div>`;

  const planCol = html`
    <section class="trip-plan" aria-label="일정">
      <div class="plan-head">
        <div class="weather-note" id="wx">${icon('sun', 16)}<span>날씨 불러오는 중…</span></div>
        <span class="plan-btns">
          ${guest ? '' : html`<a class="btn btn-small" href="#/trip/${t.id}/auto">${icon('replay', 18)}자동으로 짜기</a>
          <a class="btn btn-small" href="#/trip/${t.id}/edit?day=${day}">${icon('edit', 18)}일정 편집</a>`}
          ${items.length ? html`<a class="btn btn-small" href="#/trip/${t.id}/print">${icon('download', 18)}인쇄·PDF</a>` : ''}
        </span>
      </div>
      ${dayItems.length ? html`<div class="card card-plan">${hasMapsKey() ? html`<p class="hint" style="margin:0 0 6px">이동이나 장소를 누르면 지도에서 그 구간을 그려 보여 줘요. 다시 누르면 전체로.</p>` : ''}${itineraryList(dayItems, { links: true, mealSwap: true })}</div>`
        : html`<div class="card empty-card"><b>${day}일차 일정이 비어 있어요</b><p class="muted">가고 싶은 곳을 찜하면 순서·식사·이동까지 자동으로 짜 드려요. 직접 넣어도 돼요.</p><span class="plan-btns"><a class="btn btn-primary btn-small" href="#/trip/${t.id}/auto">가고 싶은 곳 찜하고 짜기</a><a class="btn btn-small" href="#/trip/${t.id}/edit?day=${day}">직접 넣기</a></span></div>`}
    </section>`;

  // 일정을 새로 짠 직후: 이전 일정으로 되돌리기 (3일 동안, 이 기기에서)
  const undoKey = `triplog:undo-plan:${t.id}`;
  let undo = null;
  try { undo = JSON.parse(localStorage.getItem(undoKey) || 'null'); } catch { undo = null; }
  if (undo && (!Array.isArray(undo.rows) || Date.now() - undo.at > 3 * 864e5)) { localStorage.removeItem(undoKey); undo = null; }
  const undoBar = !guest && undo ? html`
    <div class="card row-between" id="undo-bar" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">
      <span class="small">일정을 새로 짰어요. 마음에 안 들면 전에 있던 일정으로 돌아갈 수 있어요.</span>
      <span class="row-gap"><button type="button" class="btn btn-small" id="undo-plan">이전 일정으로 되돌리기</button><button type="button" class="link-btn small" id="undo-x">닫기</button></span>
    </div>` : '';

  const body = html`
    <div class="page trip-page">
      ${tripNav(t, 'home')}
      ${undoBar}
      <div class="trip-head">
        <h1 class="h1">${t.title}</h1>
        ${guest ? '' : html`
          <details class="menu share-menu">
            <summary class="share-chip ${t.visibility === 'family' || t.share_token ? 'on' : ''}">${icon('send', 16)}${t.visibility === 'family' || t.share_token ? '공유 중' : '공유'}</summary>
            <div class="menu-pop share-pop">
              <button type="button" id="share-link"><b>🔗 링크로 보여 주기${t.share_token ? ' · 켜짐' : ''}</b><span>로그인 없이 링크만 열면 봐요 (보기 전용)</span></button>
              <button type="button" id="share-fam"><b>👪 가족 계정과 공유${t.visibility === 'family' ? ' · 켜짐' : ''}</b><span>가족이 가입해서 같이 봐요 · 경비는 같이, 기록은 따로</span></button>
            </div>
          </details>`}
        <details class="menu" ${guest ? 'hidden' : ''}>
          <summary class="icon-btn" aria-label="여행 설정">${icon('more', 22)}</summary>
          <div class="menu-pop">
            <a href="#/trip/${t.id}/timing">날짜·기간 바꾸기</a>
            <a href="#/trip/${t.id}/plan?tab=book">예약 모음</a>
            <a href="#/trip/${t.id}/print">인쇄·PDF로 들고 다니기</a>
            <button type="button" data-act="cal">휴대폰 캘린더에 넣기 (알림)</button>
            <button type="button" data-act="rename">이름 바꾸기</button>
            <button type="button" data-act="delete" class="danger">여행 삭제</button>
          </div>
        </details>
      </div>
      <div class="trip-grid">
        <div class="trip-left">${ticket}${progress}${tabs}<div class="only-mobile">${mapBox}</div>${planCol}</div>
        <div class="trip-right only-desktop">${mapBox}</div>
      </div>
    </div>`;

  return {
    title: t.title,
    active: 'trips',
    wide: true,
    body,
    keepScroll: query.has('day'),
    mount(root, ctx) {
      root.querySelector('#undo-x')?.addEventListener('click', () => { localStorage.removeItem(undoKey); root.querySelector('#undo-bar')?.remove(); });
      root.querySelector('#undo-plan')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try {
          await store.replaceItinerary(t.id, undo.rows);
          localStorage.removeItem(undoKey);
          toast('이전 일정으로 되돌렸어요');
          ctx.rerender();
        } catch (err) { toast(friendlyError(err, '되돌리지 못했어요. 잠시 뒤 다시 해 주세요.')); e.currentTarget.disabled = false; }
      });
      // 보기 전용 링크: 로그인 없이 이 여행을 볼 수 있는 주소
      root.querySelector('#share-link')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        let tok = t.share_token;
        if (tok && confirm('이미 링크로 공유 중이에요.\n[확인] 링크 다시 보내기 · [취소] 다음 단계에서 링크 끄기 선택')) {
          // 아래에서 보내기
        } else if (tok) {
          if (confirm('링크 공유를 끌까요? 보낸 링크로는 더 이상 안 보여요.')) {
            await store.updateTrip(t.id, { share_token: null }).catch((err) => toast(err.message));
            toast('링크 공유를 껐어요'); return ctx.rerender();
          }
          return;
        }
        if (!tok) {
          btn.disabled = true;
          tok = crypto.randomUUID();
          try { await store.updateTrip(t.id, { share_token: tok }); }
          catch (err) {
            btn.disabled = false;
            return toast(friendlyError(err, '지금은 링크를 만들 수 없어요. 잠시 뒤 다시 해 주세요.'));
          }
        }
        const url = `${location.origin}/#/s/${tok}`;
        const text = `${t.title} 일정이에요. 로그인 없이 바로 볼 수 있어요.\n${url}`;
        if (navigator.share) await navigator.share({ title: t.title, text }).catch(() => {});
        else { await navigator.clipboard?.writeText(url).catch(() => {}); toast('링크를 복사했어요. 카톡에 붙여 넣으세요.'); }
        ctx.rerender();
      });
      // 가족과 공유 켜기·끄기
      root.querySelector('#share-fam')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const fam = await store.family().catch(() => null);
        if (!fam) return toast('가족 공유는 이메일 계정으로 로그인했을 때만 돼요.');
        if (!fam.me?.family_id) { if (confirm('먼저 가족을 만들고 초대 링크를 보내야 해요. 설정으로 갈까요?')) go('/settings'); return; }
        const on = t.visibility !== 'family';
        if (!on && !confirm('가족 공유를 끌까요? 가족 화면에서 이 여행이 안 보이게 돼요.')) return;
        btn.disabled = true;
        try {
          await store.shareTrip(t.id, on);
          Object.keys(localStorage).filter((k) => k.startsWith('triplog:off:') && (k.includes(t.id) || k.includes('listTrips'))).forEach((k) => localStorage.removeItem(k));
          toast(on ? `가족(${fam.members.length}명)이 이 여행을 볼 수 있어요. 기록은 각자 따로예요.` : '가족 공유를 껐어요');
          ctx.rerender();
        } catch (err) { toast(err.message); btn.disabled = false; }
      });
      if (staySynced.length) toast(`바뀐 숙소를 ${staySynced.join("·")}일차 일정에 반영했어요`);
      const svgs = [...root.querySelectorAll('.map-svg[data-line]')];
      const drawAll = (animate) => svgs.forEach((svg) => drawRoute(svg, animate));
      drawAll(true);
      const ro = new ResizeObserver(() => drawAll(false));
      svgs.forEach((svg) => ro.observe(svg));
      let gReplay = null;
      root.querySelectorAll('.js-replay').forEach((b) => b.addEventListener('click', () => (gReplay ? gReplay() : drawAll(true))));

      // 구글 지도 (키가 있을 때): 보이는 지도 상자에만 올린다
      if (hasMapsKey() && stops.some((s) => s.lat != null)) {
        const box = [...root.querySelectorAll('.map')].find((m) => m.offsetParent !== null);
        if (box) {
          const holder = document.createElement('div');
          holder.className = 'gmap';
          box.prepend(holder);
          let n = 0;
          const pins = stops.filter((s) => s.lat != null).map((s) => ({ ...s, label: s.tag === '관광' ? String(++n) : s.tag === '식사' ? '식' : s.tag === '숙소' ? '숙' : s.tag === '이동' ? '✈' : '' }));
          mountTripMap(holder, pins, legsWithEnds(dayItems))
            .then(async (g) => {
              gReplay = g.replay;
              // 일정 목록을 누르면 지도에서 그 구간·지점을 강조 (다시 누르면 전체로)
              let sel = null;
              root.querySelectorAll('.plan li[data-leg], .plan li[data-stop]').forEach((li) => li.addEventListener('click', (e) => {
                if (e.target.closest('a, button, .meal-slot')) return;
                root.querySelectorAll('.plan li.is-sel').forEach((x) => x.classList.remove('is-sel'));
                if (sel === li) { sel = null; g.reset(); return; }
                sel = li;
                li.classList.add('is-sel');
                if (li.dataset.leg != null) g.focusLeg(Number(li.dataset.leg)); else g.focusStop(Number(li.dataset.stop));
                // 폰에서는 지도가 화면 밖이면 지도까지 올려서 보여 준다
                const r = box.getBoundingClientRect();
                if (r.bottom < 60 || r.top > window.innerHeight - 100) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }));
              box.querySelector('.map-bg')?.remove();
              // 직선(어림값)인 구간이 있으면 실제 도로 경로를 받아 저장하고 다시 그린다
              if (!guest && dayItems.some((i) => i.kind === 'leg' && i.travel_estimated !== false)) {
                const note = document.createElement('span');
                note.className = 'map-note';
                note.textContent = '실제 도로 경로를 받는 중…';
                box.appendChild(note);
                const r = await fillDayRoutes(t.id, day);
                if (r.ok || r.sea) ctx.rerender();
                else { if (r.lastErr) console.warn('[Trip Log] 도로 경로', r.lastErr); note.textContent = r.fail ? '도로 경로를 못 받아 직선으로 보여요' : ''; }
              }
            })
            .catch((err) => { holder.remove(); console.warn(err); });
        }
      }

      // 식사: 근처 식당 3곳 중에서 바꾸기 (찜한 맛집이 가까우면 먼저)
      root.querySelectorAll('.js-meal').forEach((btn) => btn.addEventListener('click', async () => {
        const slot = btn.nextElementSibling;
        const row = dayItems.find((x) => x.id === btn.dataset.id);
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        slot.textContent = '근처 식당 찾는 중…';
        try {
          const here = { name: row.title, lat: row.lat, lng: row.lng };
          const [near, wished] = await Promise.all([nearbyFood(here, 'eat'), store.list('places', t.id)]);
          const { haversineKm } = await import('../data/routes.js');
          const fav = wished.filter((r) => r.category === 'eat').map(fromRow).filter((p) => haversineKm(here, p) < 5)
            .map((p) => ({ ...p, km: Math.round(haversineKm(here, p) * 10) / 10, fav: true }));
          const date = t.start_date ? addDays(t.start_date, day - 1) : null;
          const opts = [...fav, ...near.filter((p) => !fav.some((f) => f.gid === p.gid))].filter((p) => p.name !== row.title).slice(0, 3);
          if (!opts.length) { slot.textContent = '근처에서 다른 식당을 찾지 못했어요.'; return; }
          slot.innerHTML = String(html`<div class="meal-pick">${opts.map((p, i) => {
            const closed = openAt(p, date, row.start_time) === false;
            return html`<button type="button" class="btn btn-small" data-i="${i}">${p.fav ? '♥ ' : ''}${p.name} · ${p.km}km${p.rating ? ` · ★${p.rating}` : ''}${closed ? ` · ⚠ 이 시간 영업 안 함 (${hoursText(p, date)})` : ''}</button>`;
          })}</div>`);
          slot.querySelectorAll('button').forEach((b) => b.addEventListener('click', async () => {
            const p = opts[Number(b.dataset.i)];
            const label = (row.note || '').split(' · ')[0] || '식사';
            const stops = dayItems.filter((x) => x.kind === 'stop').map((x) => (x.id === row.id
              ? { ...x, title: p.name, lat: p.lat, lng: p.lng, url: p.url || null, note: `${label}${p.fav ? ' · 찜한 곳' : ''}${p.rating ? ` · 구글 평점 ${p.rating}` : ''}` }
              : x));
            await saveDay(t.id, day, stops);
            toast(`${p.name}(으)로 바꿨어요`);
            ctx.rerender();
          }));
        } catch (err) { slot.textContent = err.message; }
      }));

      // 날씨: 여행 날짜가 16일 안이면 예보, 아니면 그 달 평년값
      fillWeather(root, t, dest, day);
      root.querySelector('[data-act="cal"]').addEventListener('click', async () => {
        const { openCalendar } = await import('../data/calendar.js');
        if (!t.start_date) return toast('날짜를 먼저 정해 주세요');
        await openCalendar(t);
      });
      root.querySelector('[data-act="rename"]').addEventListener('click', async () => {
        const name = prompt('여행 이름', t.title);
        if (name && name.trim()) { await store.updateTrip(t.id, { title: name.trim() }); ctx.rerender(); }
      });
      root.querySelector('[data-act="delete"]').addEventListener('click', async () => {
        if (!confirm(`“${t.title}”을(를) 삭제할까요? 일정도 함께 지워져요.`)) return;
        await store.deleteTrip(t.id);
        toast('여행을 삭제했어요.');
        go('/trips');
      });
    },
  };
}

async function fillWeather(root, t, dest, day) {
  const el = root.querySelector('#wx');
  if (!el) return;
  const set = (txt, rainy = false) => {
    el.lastElementChild.textContent = txt;
    el.classList.toggle('is-rain', rainy);
    root.querySelector('.trip-plan')?.classList.toggle('rainy', rainy);
  };
  const date = t.start_date ? addDays(t.start_date, day - 1) : null;
  const daysAway = date ? Math.round((parseDate(date) - new Date(new Date().toDateString())) / 86400000) : null;
  if (date && daysAway >= 0 && daysAway < FORECAST_DAYS && dest?.lat != null) {
    const fc = await getForecast(dest.lat, dest.lng);
    const f = fc?.[date];
    if (f) {
      const rainy = f.rain >= 60;
      return set(`예보 ${f.text} · 낮 ${f.hi}° 밤 ${f.lo}° · 비 확률 ${f.rain}%${rainy ? ' — 일정의 “비 오면” 대안을 확인하세요' : ''}`, rainy);
    }
  }
  const cl = dest ? await catalog.getClimate(dest).catch(() => null) : null;
  const m = date ? parseDate(date).getMonth() + 1 : null;
  if (cl && m) return set(`${m}월 평년: 낮 ${cl.hi[m - 1]}° · 밤 ${cl.lo[m - 1]}° · 월 강수 ${cl.rain[m - 1]}mm · 예보는 출발 ${FORECAST_DAYS}일 전부터`);
  set(date ? '날씨 정보를 불러오지 못했어요' : '날짜를 정하면 그 날의 날씨를 보여드려요');
}

// 실제 픽셀 크기에 맞춰 동선 선을 그린다 (크기가 바뀌면 다시 그림)
function drawRoute(svg, animate) {
  const w = svg.clientWidth, h = svg.clientHeight;
  if (!w || !h) return;
  const pts = JSON.parse(svg.dataset.line);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * w / 100).toFixed(1)} ${(y * h / 100).toFixed(1)}`).join(' ');
  const coast = `M0 ${h * 0.74} C${w * 0.3} ${h * 0.68} ${w * 0.6} ${h * 0.82} ${w} ${h * 0.72}`;
  svg.innerHTML = `<path d="${coast}" fill="none" stroke="#A6CDDD" stroke-width="1.2"/>`
    + `<path class="${animate ? 'route' : ''}" pathLength="1" d="${d}" fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1"/>`
    + `<path class="${animate ? 'route' : ''}" pathLength="1" d="${d}" fill="none" stroke="#0F5E7D" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1"/>`;
}

// 좌표를 상자 비율(%)로 바꿔 동선 미리보기를 그린다 (지도 타일 없이).
// 선은 SVG, 핀과 이름은 HTML이라 PC·폰 어느 크기에서도 글자 크기가 그대로다.
function routePreview(stops, day) {
  const pts = stops.filter((s) => s.lat != null);
  if (pts.length < 2) return html`<div class="map-bg" aria-hidden="true"></div>`;

  const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const spanLat = Math.max(maxLat - minLat, 0.01), spanLng = Math.max(maxLng - minLng, 0.01);
  const pos = (p) => ({ x: 14 + ((p.lng - minLng) / spanLng) * 72, y: 26 + ((maxLat - p.lat) / spanLat) * 52 });

  // 가까운 곳(예: 케이블카역과 선셋타운)은 핀 하나로 묶는다
  const groups = [];
  let n = 0;
  for (const p of pts) {
    const q = pos(p);
    const label = p.tag === '관광' ? String(++n) : p.tag === '식사' ? '식' : p.tag === '숙소' ? '숙' : '';
    const g = groups.find((x) => Math.hypot(x.x - q.x, x.y - q.y) < 3);
    if (g) {
      if (label && !g.labels.includes(label)) g.labels.push(label);
      if (p.tag !== '식사' && !g.names.includes(p.name)) g.names.push(p.name);
      if (p.tag === '관광') g.kind = 'see';
    } else {
      groups.push({ ...q, labels: label ? [label] : [], names: p.tag === '식사' ? [] : [p.name], kind: p.tag === '관광' ? 'see' : p.tag === '식사' ? 'meal' : 'base' });
    }
  }

  return html`
    <div class="map-bg" role="img" aria-label="${day}일차 동선: ${pts.map((p) => p.name).join(', ')}">
      <svg class="map-svg" aria-hidden="true" data-line='${JSON.stringify(pts.map(pos).map((q) => [+q.x.toFixed(2), +q.y.toFixed(2)]))}'></svg>
      ${groups.map((g) => html`
        <span class="pin pin-${g.kind} ${g.x > 62 ? 'pin-left' : ''}" style="left:${g.x.toFixed(2)}%;top:${g.y.toFixed(2)}%">
          <i>${g.labels.filter((l) => l !== '식' || g.kind === 'meal').join('·')}</i>
          ${g.names.length ? html`<b>${g.names.join(' · ')}</b>` : ''}
        </span>`)}
    </div>`;
}
