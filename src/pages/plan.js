// 3 계획: 항공권 가격 기록 · 숙소 후보 비교 · 예산
import { isGuestTrip } from '../data/store.js';
import { tripNav } from '../ui/trip-nav.js';
import { html, fmtShort, addDays, toast, localToday, friendlyError } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, catalog, tripDest } from '../data/store.js';
import { mountLineChart } from '../ui/chart.js';
import { go } from '../router.js';
import { originFor, flightSearchLinks, HOME_AIRPORTS } from '../data/home-airport.js';
import { nearbyStays, textSearch, findPlaces, isMapsLink, placeFromMapsLink, travelHint } from '../data/places.js';
import { haversineKm } from '../data/routes.js';
import { hasMapsKey } from '../ui/gmap.js';
import { stayPlan, stayNights, defaultRange } from '../data/stays.js';
import { nearbyAirports, airportInfo, ensureTripAirport } from '../data/airports.js';
import { parseFlightText, parseStayText, parseTourText, pdfToText, lookupFlight, looksLikeFlightNo } from '../data/ticket-parse.js';
import { bookingNeeds, needLinks, getSkipped, setSkipped } from '../data/booking-needs.js';
import { BOOKING_KINDS, BOOKING_STATUS, listBookings, saveBooking, removeBooking, syncRefBooking, bookingDay, putBookingInDay } from '../data/bookings.js';

const won = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('ko-KR'));
const man = (n) => (n >= 10000 ? `${(Math.round(n / 1000) / 10).toLocaleString('ko-KR')}만원` : `${won(n)}원`);
// 예약한 항공권 총액: 실제 결제한 총액(memo에 total=…)이 있으면 그 값, 없으면 1인 가격 × 인원
const flightTotal = (f, people) => { const m = /total=(\d+)/.exec(f?.memo || ''); return m ? Number(m[1]) : f?.price_krw ? f.price_krw * Math.max(people, 1) : null; };
const withTotal = (memo, total) => [String(memo || '').replace(/\s*total=\d+/, '').trim(), total ? `total=${total}` : ''].filter(Boolean).join(' ');
const num = (v) => { const d = String(v ?? '').replace(/[^\d]/g, ''); return d ? Number(d) : null; };
const ymd = (s) => s.replaceAll('-', '');
const today = () => localToday();

export const BUDGET_CATS = ['항공', '숙소', '식비', '교통', '투어·입장료', '쇼핑', '기타'];
const TABS = [
  { key: 'flight', label: '항공권' },
  { key: 'stay', label: '숙소' },
  { key: 'book', label: '예약 모음' },
  { key: 'budget', label: '예산' },
];

export default async function plan({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  const tab = TABS.some((t) => t.key === query.get('tab')) ? query.get('tab') : 'flight';
  const [flights, stays, budgets, wishRows, items] = await Promise.all([
    store.list('flight_prices', trip.id),
    store.list('stays', trip.id),
    store.list('budgets', trip.id),
    tab === 'stay' ? store.list('places', trip.id) : [],
    tab === 'stay' || tab === 'book' ? store.getItinerary(trip.id) : [],
  ]);
  let bookings = ['book', 'stay', 'budget'].includes(tab) ? await listBookings(trip.id).catch(() => []) : [];
  // 이 기능 전에 예약 표시한 항공권도 예약 모음에 보이게
  const bookedF = flights.find((f) => f.booked);
  if (!isGuestTrip(trip) && tab === 'book' && bookedF && !bookings.some((x) => x.ref === `flight:${bookedF.id}`)) {
    await syncRefBooking(trip, `flight:${bookedF.id}`, flightBooking({ trip, people: trip.travelers || 1, origin: originFor(trip, flights) }, bookedF)).catch(() => {});
    bookings = await listBookings(trip.id);
  }
  // 숙소 기준점: 찜한 볼거리 → 일정의 장소 → 여행지 중심
  const spots = [
    ...wishRows.filter((r) => r.category !== 'eat' && r.lat != null),
    ...(wishRows.some((r) => r.category !== 'eat') ? [] : items.filter((i) => i.kind === 'stop' && i.category === '관광' && i.lat != null)),
  ].map((r) => ({ name: r.name || r.title, lat: r.lat, lng: r.lng }));
  const people = trip.travelers || 1;
  const nights = trip.nights ?? 4;
  const origin = originFor(trip, flights);
  // 도착 공항이 없으면 여행지에서 가까운 곳으로 자동
  await ensureTripAirport(trip, dest, store);
  const destAp = tab === 'flight' ? await airportInfo(trip.airport || dest?.airport) : null;
  const apOptions = tab === 'flight' && dest?.lat != null ? await nearbyAirports(dest.lat, dest.lng) : [];
  // 여행지에서 너무 먼 공항이 들어가 있으면 (예: 발리 여행에 푸꾸옥 공항) 알려 주고 바꿀 목록을 펼친다
  const apFar = destAp && dest?.lat != null ? Math.round(haversineKm(dest, destAp)) : null;
  const apWrong = apFar != null && apFar > 300;
  // 예산: 일정 메모에 적어 둔 비용(💰…)을 항목별로 모은다
  let planCostBy = null;
  if (tab === 'budget') {
    const [items, fx, pc, fxm] = await Promise.all([store.getItinerary(trip.id), import('../data/fx.js').then((m) => m.getRates()).catch(() => null), import('../data/plan-costs.js'), import('../data/fx.js')]);
    const LOCAL = { VN: 'VND', TH: 'THB', JP: 'JPY', PH: 'PHP', ID: 'IDR', TW: 'TWD', SG: 'SGD', MY: 'MYR', CN: 'CNY', HK: 'HKD', MO: 'MOP', US: 'USD', GU: 'USD', MP: 'USD', KR: 'KRW', LA: 'LAK', KH: 'USD' };
    planCostBy = pc.planCosts(items, { people, defaultUnit: LOCAL[dest?.country] || null, rates: fx?.rates, toKrw: fxm.toKrw });
  }
  const needs = tab === 'book' ? bookingNeeds({ items, bookings, trip, skipped: getSkipped(trip.id) }) : [];
  const ctx = { trip, dest, people, nights, flights, stays, budgets, query, origin, spots, bookings, destAp, apOptions, apWrong, apFar, planCostBy, needs };

  const body = html`
    <div class="page page-wide-cards">
      ${tripNav(trip, tab === 'budget' ? 'money' : 'book')}
      <h1 class="display-sm" style="margin-top:0">${tab === 'budget' ? '예산' : '항공·숙소'}</h1>
      <p class="lead">${trip.start_date ? `${fmtShort(trip.start_date)} – ${fmtShort(addDays(trip.start_date, nights))} · ${nights}박 · ${people}명` : html`날짜가 아직 없어요. <a href="#/trip/${trip.id}/timing">언제 갈지 먼저 정하면</a> 검색 링크가 날짜대로 열려요.`}</p>
      ${tab === 'budget' ? html`<p class="small"><a href="#/trip/${trip.id}/money">← 쓴 돈 보기·경비 적기</a></p>` : ''}
      <nav class="tabs" aria-label="계획 항목" ${tab === 'budget' ? 'hidden' : ''}>
        ${TABS.filter((t) => t.key !== 'budget').map((t) => html`<a class="tab" href="#/trip/${trip.id}/plan?tab=${t.key}" ${t.key === tab ? html`aria-current="page"` : ''}>${t.label}</a>`)}
      </nav>
      <div class="tab-body">
        ${tab === 'flight' ? flightTab(ctx) : tab === 'stay' ? stayTab(ctx) : tab === 'book' ? bookTab(ctx) : budgetTab(ctx)}
      </div>
    </div>`;

  return {
    title: '계획',
    active: 'trips',
    keepScroll: query.has('k'),
    body,
    mount(root) {
      const reload = (extra = {}) => {
        const q = new URLSearchParams({ tab, k: Date.now(), ...extra });
        go(`/trip/${trip.id}/plan?${q}`, { replace: true });
      };
      // 금액 입력칸: 쓰는 동안 천 단위 쉼표
      root.querySelectorAll('.js-money').forEach((el) => el.addEventListener('blur', () => { el.value = won(num(el.value)); }));
      if (tab === 'flight') mountFlight(root, ctx, reload);
      if (tab === 'stay') mountStay(root, ctx, reload);
      if (tab === 'book') mountBook(root, ctx, reload);
      if (tab === 'budget') mountBudget(root, ctx, reload);
    },
  };
}

/* ---------------- 항공권 ---------------- */

function flightLinks({ trip, dest, people, nights, origin }) {
  const a = (trip.airport || dest?.airport || '').toUpperCase();
  if (!trip.start_date || !a) return null;
  const l = flightSearchLinks(origin, a, trip.start_date, addDays(trip.start_date, nights), people);
  return [
    { name: '네이버항공권', url: l.naver },
    { name: '스카이스캐너', url: l.sky },
    { name: '구글 항공권', url: l.google },
  ];
}

// 예약한 항공편 정보 입력 (편명·시각). 시각은 모두 그 공항의 현지 시각.
function bookForm(ctx, f) {
  const { trip, dest, origin } = ctx;
  const v = (k) => f[k] ?? '';
  const from = (f.from_airport || origin.iata || 'ICN').toUpperCase();
  const to = (f.to_airport || trip.airport || dest?.airport || '').toUpperCase();
  const opts = [...new Set(['ICN', 'GMP', ...HOME_AIRPORTS.map((a) => a.iata)])];
  return html`
    <section class="card card-accent" id="book-card">
      <h2 class="h3">예약한 항공편 정보</h2>
      <p class="hint" style="margin-top:0">시각은 각 공항의 현지 시각으로 적어 주세요. 여기 적은 도착·출발 시각으로 첫날과 마지막 날 일정이 맞춰져요.</p>
      <form id="book-form" class="stack">
        <div class="grid-form">
          <label class="field"><span class="field-label">출발 공항</span><select class="input input-sm" name="from_airport">${opts.map((c) => html`<option ${c === from ? 'selected' : ''}>${c}</option>`)}</select></label>
          <label class="field"><span class="field-label">도착 공항</span>${ctx.apOptions?.length
            ? html`<select class="input input-sm" name="to_airport">${[...new Set([to, ...ctx.apOptions.map((a) => a.code)].filter(Boolean))].map((c) => { const a = ctx.apOptions.find((x) => x.code === c); return html`<option value="${c}" ${c === to ? 'selected' : ''}>${a ? `${a.name} (${c})` : c}</option>`; })}</select>`
            : html`<input class="input input-sm" name="to_airport" maxlength="3" value="${to}" style="text-transform:uppercase">`}</label>
          <label class="field"><span class="field-label">예약 번호 (선택)</span><input class="input input-sm" name="confirmation" value="${v('confirmation')}"></label>
          <label class="field"><span class="field-label">총 결제금액 (${ctx.people}명, 원)</span><input class="input input-sm" name="total" inputmode="numeric" value="${flightTotal(f, ctx.people) ? won(flightTotal(f, ctx.people)) : ''}" placeholder="예: 470,450"></label>
        </div>
        <fieldset class="grid-form"><legend class="field-label">가는 편 · ${trip.start_date ? fmtShort(f.depart_date || trip.start_date) : '출발일'}</legend>
          <label class="field"><span class="field-label">편명</span><input class="input input-sm" name="out_flight_no" value="${v('out_flight_no')}" placeholder="예: VJ975" style="text-transform:uppercase"></label>
          <label class="field"><span class="field-label">출발 (한국)</span><input class="input input-sm" type="time" name="out_depart_time" value="${v('out_depart_time')}"></label>
          <label class="field"><span class="field-label">도착 (현지)</span><input class="input input-sm" type="time" name="out_arrive_time" value="${v('out_arrive_time')}" required></label>
        </fieldset>
        <fieldset class="grid-form"><legend class="field-label">오는 편 · ${trip.end_date ? fmtShort(f.return_date || trip.end_date) : '귀국일'}</legend>
          <label class="field"><span class="field-label">편명</span><input class="input input-sm" name="ret_flight_no" value="${v('ret_flight_no')}" style="text-transform:uppercase"></label>
          <label class="field"><span class="field-label">출발 (현지)</span><input class="input input-sm" type="time" name="ret_depart_time" value="${v('ret_depart_time')}" required></label>
          <label class="field"><span class="field-label">도착 (한국)</span><input class="input input-sm" type="time" name="ret_arrive_time" value="${v('ret_arrive_time')}"></label>
        </fieldset>
        <div class="row-gap"><button class="btn btn-primary btn-small" type="submit">저장</button><a class="btn btn-small" href="#/trip/${trip.id}/plan?tab=flight">나중에</a></div>
      </form>
    </section>`;
}

// 예약한 항공권 → 예약 모음 한 줄 (가격은 인원수만큼)
function flightBooking({ trip, people, origin }, f) {
  return {
    kind: '항공', title: `${f.from_airport || origin.iata} → ${f.to_airport || trip.airport || ''} ${f.airline || ''}`.trim(),
    status: '결제 완료', price_krw: flightTotal(f, people), confirmation: f.confirmation || null,
    on_date: f.depart_date || trip.start_date, at_time: f.out_depart_time || null,
  };
}

// 항공편 시각 → 자동 일정의 '첫날 숙소 도착'·'마지막 날 숙소 출발'
//   도착 후 입국·짐·이동 2시간, 귀국 편은 3시간 전에 숙소에서 나선다
export function flightTimes(flights) {
  const b = flights.find((f) => f.booked);
  if (!b) return null;
  const shift = (t, h) => {
    if (!t) return null;
    const [H, M] = t.split(':').map(Number);
    const m = Math.min(Math.max(H * 60 + M + h * 60, 6 * 60), 22 * 60);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  return {
    arrive: shift(b.out_arrive_time, 2), depart: shift(b.ret_depart_time, -3),
    outLabel: b.out_arrive_time ? `${b.out_flight_no || '가는 편'} ${b.out_arrive_time} 도착` : null,
    retLabel: b.ret_depart_time ? `${b.ret_flight_no || '오는 편'} ${b.ret_depart_time} 출발` : null,
  };
}

function flightTab(ctx) {
  const { flights, people } = ctx;
  const links = flightLinks(ctx);
  const booking = flights.find((f) => f.id === ctx.query.get('book'));
  const booked = flights.find((f) => f.booked);
  const sorted = flights.slice().sort((a, b) => (b.checked_at || '').localeCompare(a.checked_at || ''));
  const prices = flights.map((f) => f.price_krw).filter(Boolean);
  const min = prices.length ? Math.min(...prices) : null;
  // 순서는 지금 할 일 순: 예약 전 = 찾아보기 → 가격 기록 → (이미 샀으면) 메일로 넣기
  //                     예약 후 = 예약한 항공편 → 나머지는 접어 둠
  const smartCard = booking ? '' : html`
      <details class="card fold" id="smart-card">
        <summary><span class="h3">${booked ? '항공권 다시 넣기' : '이미 예약했나요? 예약 확인 메일로 넣기'}</span></summary>
        <p class="small muted" style="margin:0 0 8px">편명을 치거나(예: VJ975), 예약 확인 메일 내용을 붙여 넣거나, e티켓 PDF를 올리면 알아서 채워요.</p>
        <form id="smart-form">
          <textarea class="input smart-input" name="t" rows="3" placeholder="VJ975  또는  예약 확인 메일 내용 붙여넣기"></textarea>
          <div class="row-gap" style="margin-top:8px">
            <label class="btn btn-small">${icon('doc', 18)}e티켓 PDF<input type="file" accept="application/pdf" hidden id="smart-pdf"></label>
            <button class="btn btn-primary btn-small" type="submit">읽기</button>
            <span class="muted small" id="smart-file"></span>
          </div>
        </form>
        <div id="smart-res"></div>
        <p class="hint" style="margin-bottom:0">아이폰은 스크린샷에서도 글자를 길게 눌러 복사할 수 있어요. 복사해서 붙여 넣으면 돼요.</p>
      </details>`;
  const bookedCard = booked && !booking ? html`
      <section class="card card-accent">
        <div class="row-between"><h2 class="h3" style="margin:0">예약한 항공편</h2><a class="link-btn" href="#/trip/${ctx.trip.id}/plan?tab=flight&book=${booked.id}">편명·시각·금액 수정</a></div>
        <p style="margin:8px 0 0">${booked.from_airport || ctx.origin.iata} → ${booked.to_airport || ctx.trip.airport || '?'} · ${booked.airline || ''}${booked.confirmation ? ` · 예약번호 ${booked.confirmation}` : ''}${flightTotal(booked, people) ? ` · 총 ${won(flightTotal(booked, people))}원` : ''}</p>
        ${booked.out_arrive_time ? html`<p class="muted small" style="margin:4px 0 0">가는 편 ${[booked.out_flight_no, [booked.out_depart_time, booked.out_arrive_time].filter(Boolean).join(' → ')].filter(Boolean).join(' ')}${booked.ret_depart_time ? ` · 오는 편 ${[booked.ret_flight_no, [booked.ret_depart_time, booked.ret_arrive_time].filter(Boolean).join(' → ')].filter(Boolean).join(' ')}` : ''}</p>`
          : html`<p class="hint" style="margin:4px 0 0">편명과 시각을 넣으면 첫날·마지막 날 일정이 비행기 시간에 맞춰져요.</p>`}
      </section>` : '';
  const searchCard = html`
    <details class="card fold" ${booked ? '' : 'open'}>
      <summary><span class="h3">가격 찾아보기</span>${booked ? html`<span class="muted small">예약 끝 · 다시 볼 때만</span>` : ''}</summary>
      <p class="small muted" style="margin:0">출발: <b style="color:var(--ink)">${ctx.origin.name || ctx.origin.label}</b> · ${ctx.origin.basis}${ctx.origin.fixed ? '' : html` · <a href="#/settings">바꾸기</a>`}</p>
      <p class="small muted" style="margin:4px 0 0">도착: <b style="color:var(--ink)"><span data-tr="name">${ctx.destAp ? ctx.destAp.name : ''}</span> ${ctx.destAp ? `(${ctx.destAp.code})` : (ctx.trip.airport || '찾는 중')}</b>${ctx.apOptions.length > (ctx.apWrong ? 0 : 1) ? html` · <button type="button" class="link-btn small" id="ap-change">다른 공항</button>` : ''}</p>
      ${ctx.apWrong ? html`<p class="small warn" style="margin:6px 0 0">이 공항은 ${ctx.dest?.name || '여행지'}에서 ${ctx.apFar.toLocaleString('ko-KR')}km 떨어져 있어요. 아래에서 맞는 공항을 골라 주세요.</p>` : ''}
      ${ctx.apOptions.length ? html`<div class="ap-pick" id="ap-pick" ${ctx.apWrong ? '' : 'hidden'}>
        ${ctx.apOptions.map((a) => html`<button type="button" class="btn btn-small js-ap-pick" data-code="${a.code}" aria-pressed="${a.code === (ctx.trip.airport || ctx.dest?.airport)}"><span data-tr="name">${a.name}</span> (${a.code})<span class="muted small"> · ${a.km}km</span></button>`)}
      </div>` : ''}
      <div style="height:12px"></div>
      ${links ? html`<div class="link-row">${links.map((l) => html`<a class="btn btn-small" href="${l.url}" target="_blank" rel="noopener">${l.name}</a>`)}</div>
        <p class="hint">날짜·인원이 채워진 검색 화면이 열려요. 실시간 최저가 자동 검색은 무료 API가 없어 링크로 대신해요. 본 가격을 아래에 적어 두면 추이가 쌓여요.</p>`
        : !(ctx.trip.airport || ctx.dest?.airport) ? '' : html`<p class="muted" style="margin:0">출발일을 정하면 날짜가 채워진 검색 링크가 생겨요.</p>`}

    </details>`;
  const recCard = html`
    <details class="card fold" ${booked ? '' : 'open'}>
      <summary class="row-between"><span class="h3">가격 기록</span>${min ? html`<span class="small muted">최저 1인 <b class="num" style="color:var(--ink)">${won(min)}원</b> · ${people}명 ${man(min * people)}</span>` : ''}</summary>
      ${flights.length >= 2 ? html`<div class="chart-box" id="flight-chart" role="img" aria-label="확인한 항공권 1인 가격 추이, 최저 ${won(min)}원"></div>` : ''}
      <details class="inline-fold"><summary class="btn btn-small">${icon('plus', 18, 2)}본 가격 적기</summary>
      <form id="flight-form" class="grid-form">
        <label class="field"><span class="field-label">확인한 날</span><input class="input input-sm" type="date" name="checked" value="${today()}" required></label>
        <label class="field"><span class="field-label">항공사·여정</span><input class="input input-sm" name="airline" placeholder="예: 비엣젯 직항" required></label>
        <label class="field"><span class="field-label">1인 왕복 가격 (원)</span><input class="input input-sm js-money" name="price" inputmode="numeric" required></label>
        <label class="field"><span class="field-label">링크 (선택)</span><input class="input input-sm" name="url" type="url" placeholder="https://"></label>
        <button class="btn btn-primary btn-small" type="submit">${icon('plus', 18, 2)}기록 추가</button>
      </form></details>
      ${sorted.length ? html`
        <ul class="rec-list">
          ${sorted.map((f) => html`
            <li class="rec ${f.booked ? 'is-booked' : ''}" data-id="${f.id}">
              <span class="rec-date num">${fmtShort((f.checked_at || '').slice(0, 10))}</span>
              <span class="rec-main"><b>${f.airline || '항공권'}</b>${f.url ? html` <a href="${f.url}" target="_blank" rel="noopener" class="small">열기</a>` : ''}${f.price_krw === min ? html`<span class="tag-best tag-xs">최저</span>` : ''}${f.booked ? html`<span class="tag-ok tag-xs">예약함</span>` : ''}</span>
              <span class="rec-price"><b class="num">${won(f.price_krw)}</b><span class="muted small">원 · ${people}명 ${man(f.price_krw * people)}</span></span>
              <span class="rec-actions">
                <button type="button" class="link-btn js-book">${f.booked ? '예약 취소' : '예약 표시'}</button>
                <button type="button" class="icon-btn icon-btn-sm js-del" aria-label="기록 지우기">${icon('close', 16)}</button>
              </span>
            </li>`)}
        </ul>` : html`<p class="muted small">찾아본 가격을 적어 두면 언제 쌌는지 추이가 쌓여요.</p>`}
    </details>`;
  return html`
    ${booking ? bookForm(ctx, booking) : ''}
    ${booked ? html`${bookedCard}${smartCard}${searchCard}${recCard}` : html`${searchCard}${recCard}${smartCard}`}`;
}

// 한 칸 입력: 편명이면 조회, 글이면 읽기, PDF면 글을 꺼내 읽기 → 미리보기 → 이대로 넣기
function mountSmart(root, ctx, reload) {
  const form = root.querySelector('#smart-form');
  if (!form) return;
  const { trip, flights, people } = ctx;
  const res = root.querySelector('#smart-res');
  const pdfIn = root.querySelector('#smart-pdf');
  let pdfFile = null;
  pdfIn.addEventListener('change', () => {
    pdfFile = pdfIn.files[0] || null;
    root.querySelector('#smart-file').textContent = pdfFile ? pdfFile.name : '';
    if (pdfFile) form.requestSubmit();
  });
  const t2 = (s) => s || '?';
  const legLine = (l) => (l ? `${l.flight_no || ''} ${t2(l.from)} → ${t2(l.to)} · ${l.date ? fmtShort(l.date) : '날짜 ?'} ${t2(l.depart)} → ${t2(l.arrive)}` : '');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = new FormData(form).get('t').trim();
    if (!text && !pdfFile) return toast('편명이나 메일 내용을 넣어 주세요');
    res.innerHTML = '<p class="muted small">읽는 중…</p>';
    try {
      let r;
      const nos = text.toUpperCase().split(/[\s,/]+/).filter(Boolean);
      if (!pdfFile && nos.length <= 2 && nos.every(looksLikeFlightNo)) {
        // 편명 조회: 가는 편은 출발일, 오는 편은 마지막 날
        if (!trip.start_date) throw new Error('먼저 여행 날짜를 정해 주세요. 편명은 날짜가 있어야 찾을 수 있어요.');
        const a = await lookupFlight(nos[0], trip.start_date);
        if (a.unavailable) throw new Error('편명 조회가 아직 켜지지 않았어요. 예약 확인 메일 내용이나 e티켓 PDF를 넣어 주세요.');
        const b = nos[1] ? await lookupFlight(nos[1], trip.end_date) : null;
        r = { found: true, airline: a.airline, confirmation: null, total_krw: null, out: a, ret: b && !b.unavailable ? b : null };
      } else {
        const body = pdfFile ? `${await pdfToText(pdfFile)}\n${text}` : text;
        r = await parseFlightText(body, { yearHint: Number((trip.start_date || localToday()).slice(0, 4)) });
      }
      if (!r.found || !r.out) {
        res.innerHTML = String(html`<p class="small warn">항공편을 찾지 못했어요. 메일 전체를 복사해 붙여 넣거나, 편명만 쳐 보세요.</p>`);
        return;
      }
      const datesDiffer = trip.start_date && r.out.date && r.out.date !== trip.start_date;
      res.innerHTML = String(html`
        <div class="smart-prev">
          <p><b>가는 편</b> ${legLine(r.out)}</p>
          ${r.ret ? html`<p><b>오는 편</b> ${legLine(r.ret)}</p>` : html`<p class="muted small">오는 편은 못 찾았어요 (편도이거나 메일에 없음).</p>`}
          <p class="small muted">${[r.airline, r.confirmation && `예약번호 ${r.confirmation}`].filter(Boolean).join(' · ') || '항공사·예약번호는 못 찾았어요'}</p>
          <label class="field" style="margin-top:6px"><span class="field-label">총 결제금액 (${people}명, 원)${r.total_krw ? '' : ' · 메일에 없어서 직접 넣어 주세요'}</span><input class="input input-sm" id="smart-total" inputmode="numeric" value="${r.total_krw ? won(r.total_krw) : ''}" placeholder="예: 470,450"></label>
          ${datesDiffer || (!trip.start_date && r.out.date) ? html`<label class="small check-line"><input type="checkbox" id="smart-dates" checked> 여행 날짜를 항공권에 맞추기 (${fmtShort(r.out.date)}${r.ret?.date ? ` ~ ${fmtShort(r.ret.date)}` : ''})</label>` : ''}
          <div class="row-gap" style="margin-top:8px">
            <button type="button" class="btn btn-primary btn-small" id="smart-ok">이대로 넣기</button>
            <span class="muted small">틀린 칸은 넣은 뒤 [편명·시각 수정]에서 고칠 수 있어요</span>
          </div>
        </div>`);
      root.querySelector('#smart-ok').addEventListener('click', async (ev) => {
        ev.currentTarget.disabled = true;
        r.total_krw = num(root.querySelector('#smart-total').value) || null;
        const row = {
          trip_id: trip.id, airline: r.airline || [r.out.flight_no, r.ret?.flight_no].filter(Boolean).join(' / '),
          price_krw: r.total_krw ? Math.round(r.total_krw / Math.max(people, 1)) : null, checked_at: new Date().toISOString(), booked: true,
          depart_date: r.out.date || trip.start_date, return_date: r.ret?.date || trip.end_date, memo: withTotal('smart', r.total_krw),
          from_airport: r.out.from, to_airport: r.out.to, confirmation: r.confirmation,
          out_flight_no: r.out.flight_no, out_depart_time: r.out.depart, out_arrive_time: r.out.arrive,
          ret_flight_no: r.ret?.flight_no || null, ret_depart_time: r.ret?.depart || null, ret_arrive_time: r.ret?.arrive || null,
        };
        try {
          for (const x of flights.filter((x) => x.booked)) { await store.patch('flight_prices', x.id, { booked: false }); await syncRefBooking(trip, `flight:${x.id}`, null); }
          const saved = await store.insert('flight_prices', row);
          const tripPatch = { airport: r.out.to || trip.airport, origin_airport: r.out.from || trip.origin_airport };
          if (root.querySelector('#smart-dates')?.checked && r.out.date) {
            const end = r.ret?.date || addDays(r.out.date, trip.nights ?? 3);
            Object.assign(tripPatch, { start_date: r.out.date, end_date: end, nights: Math.max(1, Math.round((new Date(end) - new Date(r.out.date)) / 864e5)) });
          }
          await store.updateTrip(trip.id, tripPatch);
          await syncRefBooking({ ...trip, ...tripPatch }, `flight:${saved.id}`, flightBooking(ctx, { ...row, price_krw: row.price_krw }));
          // e티켓은 예약 서류에도 보관
          if (pdfFile) await import('../data/files.js').then((m) => m.addDoc(trip.id, '항공권', pdfFile, pdfFile.name)).catch(() => {});
          toast('예약한 항공권을 넣었어요');
          const items = await store.getItinerary(trip.id);
          if (items.length && confirm('비행기 시간에 맞춰 첫날·마지막 날 일정을 다시 짤까요?')) return go(`/trip/${trip.id}/auto`);
          reload();
        } catch (err) {
          toast(friendlyError(err, '항공편을 저장하지 못했어요. 잠시 뒤 다시 해 주세요.'));
          ev.currentTarget.disabled = false;
        }
      });
    } catch (err) {
      res.innerHTML = String(html`<p class="small warn">${err.message}</p>`);
    } finally {
      pdfFile = null; pdfIn.value = '';
    }
  });
}

function mountFlight(root, ctx, reload) {
  const { trip, flights } = ctx;
  mountSmart(root, ctx, reload);
  const pts = flights.filter((f) => f.price_krw).slice()
    .sort((a, b) => (a.checked_at || '').localeCompare(b.checked_at || ''))
    .map((f) => ({ x: f.checked_at.slice(0, 10), y: f.price_krw, note: f.airline }));
  mountLineChart(root.querySelector('#flight-chart'), pts, { format: (v) => `${won(v)}원`, label: (p) => fmtShort(p.x) });

  root.querySelector('#ap-change')?.addEventListener('click', () => { const p = root.querySelector('#ap-pick'); p.hidden = !p.hidden; });
  root.querySelectorAll('.js-ap-pick').forEach((b) => b.addEventListener('click', async () => {
    await store.updateTrip(trip.id, { airport: b.dataset.code });
    toast(`도착 공항을 ${b.dataset.code}(으)로 바꿨어요`);
    reload();
  }));
  root.querySelector('#book-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = ctx.query.get('book');
    const before = flights.find((x) => x.id === id);
    const f = Object.fromEntries(new FormData(e.target));
    const total = num(f.total); delete f.total;
    f.price_krw = total ? Math.round(total / Math.max(ctx.people, 1)) : before.price_krw ?? null;
    f.memo = total ? withTotal(before.memo, total) : before.memo ?? null;
    for (const k of ['from_airport', 'to_airport', 'out_flight_no', 'ret_flight_no']) f[k] = (f[k] || '').trim().toUpperCase() || null;
    for (const k of ['out_depart_time', 'out_arrive_time', 'ret_depart_time', 'ret_arrive_time', 'confirmation']) f[k] = (f[k] || '').trim() || null;
    await store.patch('flight_prices', id, { ...f, booked: true, depart_date: before.depart_date || trip.start_date, return_date: before.return_date || trip.end_date });
    await store.updateTrip(trip.id, { airport: f.to_airport, origin_airport: f.from_airport });
    await syncRefBooking(trip, `flight:${id}`, flightBooking(ctx, { ...before, ...f }));
    const changed = before.out_arrive_time !== f.out_arrive_time || before.ret_depart_time !== f.ret_depart_time;
    const items = await store.getItinerary(trip.id);
    if (changed && items.length) {
      if (confirm('비행기 시간이 정해졌어요. 첫날·마지막 날 일정을 이 시간에 맞춰 다시 짤까요?')) return go(`/trip/${trip.id}/auto`);
    }
    toast('항공편 정보를 저장했어요');
    reload();
  });
  root.querySelector('#flight-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const price = num(f.get('price'));
    if (!price) return toast('가격을 넣어 주세요');
    await store.insert('flight_prices', {
      trip_id: trip.id, airline: f.get('airline').trim(), price_krw: price,
      checked_at: new Date(`${f.get('checked')}T12:00:00`).toISOString(),
      url: f.get('url') || null, depart_date: trip.start_date, return_date: trip.end_date, booked: false,
    });
    toast('가격을 기록했어요');
    reload();
  });
  root.querySelectorAll('.rec').forEach((li) => {
    const id = li.dataset.id;
    const row = flights.find((x) => x.id === id);
    li.querySelector('.js-book').addEventListener('click', async () => {
      // 예약은 한 건만
      if (!row.booked) for (const x of flights.filter((x) => x.booked)) await store.patch('flight_prices', x.id, { booked: false });
      await store.patch('flight_prices', id, { booked: !row.booked });
      for (const x of flights.filter((x) => x.booked && x.id !== id)) await syncRefBooking(trip, `flight:${x.id}`, null);
      await syncRefBooking(trip, `flight:${id}`, row.booked ? null : flightBooking(ctx, row));
      // 예약했으면 바로 편명·시각 입력으로
      reload(row.booked ? {} : { book: id });
    });
    li.querySelector('.js-del').addEventListener('click', async () => {
      if (!confirm('이 기록을 지울까요?')) return;
      await store.remove('flight_prices', id);
      reload();
    });
  });
}

/* ---------------- 숙소 ---------------- */

const avgKm = (s, spots) => (s.lat != null && spots.length ? Math.round(spots.reduce((a, p) => a + haversineKm(s, p), 0) / spots.length * 10) / 10 : null);

function stayLinks({ trip, dest, people, nights }) {
  const city = dest?.name_en || dest?.name || '';
  const inD = trip.start_date, outD = trip.start_date ? addDays(trip.start_date, nights) : null;
  const q = (o) => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v != null))).toString();
  return [
    { name: '아고다', url: `https://www.agoda.com/ko-kr/search?${q({ textToSearch: city, checkIn: inD, checkOut: outD, adults: people, rooms: 1 })}` },
    { name: '부킹닷컴', url: `https://www.booking.com/searchresults.ko.html?${q({ ss: city, checkin: inD, checkout: outD, group_adults: people, no_rooms: 1 })}` },
    { name: '트립닷컴', url: `https://kr.trip.com/hotels/list?${q({ keyword: city, checkin: inD?.replaceAll('-', '/'), checkout: outD?.replaceAll('-', '/'), adult: people })}` },
    { name: '에어비앤비', url: `https://www.airbnb.co.kr/s/${encodeURIComponent(city)}/homes?${q({ checkin: inD, checkout: outD, adults: people })}` },
  ];
}

// 숙소 하나를 그 날짜로 바로 찾는 예약 사이트 링크
function hotelLinks(name, ci, co, people) {
  const q = (o) => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v != null))).toString();
  return [
    { name: '아고다', url: `https://www.agoda.com/ko-kr/search?${q({ textToSearch: name, checkIn: ci, checkOut: co, adults: people, rooms: 1 })}` },
    { name: '부킹닷컴', url: `https://www.booking.com/searchresults.ko.html?${q({ ss: name, checkin: ci, checkout: co, group_adults: people, no_rooms: 1 })}` },
    { name: '트립닷컴', url: `https://kr.trip.com/hotels/list?${q({ keyword: name, checkin: ci?.replaceAll('-', '/'), checkout: co?.replaceAll('-', '/'), adult: people })}` },
  ];
}

function stayTab(ctx) {
  const { stays, nights, dest, query, spots, trip } = ctx;
  const center = spots.length ? { lat: spots.reduce((a, p) => a + p.lat, 0) / spots.length, lng: spots.reduce((a, p) => a + p.lng, 0) / spots.length } : null;
  // 예약한 숙소 (예약 모음에 stay:id로 들어간 것)
  const bookedStay = new Set(ctx.bookings.filter((b) => b.status !== '취소' && String(b.ref || '').startsWith('stay:')).map((b) => b.ref.slice(5)));
  const spAll = stayPlan(stays, nights);
  const allBooked = spAll.picked.length > 0 && spAll.none.length === 0 && spAll.picked.every((x) => bookedStay.has(x.id));
  const finder = html`
    <details class="card fold" ${allBooked ? '' : 'open'}>
      <summary><span class="h3">숙소 찾아보기</span>${allBooked ? html`<span class="muted small">모든 밤 예약 끝 · 다시 볼 때만</span>` : ''}</summary>
      <p class="small muted" style="margin-top:0">${trip.start_date ? `${fmtShort(trip.start_date)} 체크인 · ${nights}박 · ${ctx.people}명으로 채워진 검색이 열려요.` : '날짜를 정하면 체크인 날짜까지 채워져요.'}</p>
      <form id="stay-search" class="find-row">
        <input class="input input-sm" name="q" placeholder="가고 싶은 숙소 이름 또는 구글 지도 링크" aria-label="숙소 이름 또는 구글 지도 링크" autocomplete="off">
        <button class="btn btn-small" type="submit">${icon('search', 18)}찾기</button>
      </form>
      <div id="stay-search-res"></div>
      <p class="small muted" style="margin:12px 0 6px">예약 사이트에서 둘러보기</p>
      <div class="link-row">${stayLinks(ctx).map((l) => html`<a class="btn btn-small" href="${l.url}" target="_blank" rel="noopener">${l.name}</a>`)}</div>
      ${hasMapsKey() ? html`
        <div style="margin-top:14px">
          <button type="button" class="btn btn-small btn-primary" id="find-stays">${icon('map', 18)}${spots.length ? `찜한 ${spots.length}곳과 가까운 숙소 보기` : `${dest?.name || ''} 숙소 보기 (구글 지도)`}</button>
          ${spots.length ? '' : html`<p class="hint">먼저 <a href="#/trip/${trip.id}/auto">가고 싶은 곳</a>을 찜하면, 그곳들 한가운데 가까운 숙소를 찾아 드려요.</p>`}
        </div>
        <div id="stay-found" data-center='${center ? JSON.stringify(center) : ''}'></div>` : ''}
    </details>`;
  const editing = stays.find((s) => s.id === query.get('edit'));
  const list = stays.slice().sort((a, b) => Number(b.picked) - Number(a.picked) || (a.night_from || 0) - (b.night_from || 0) || (a.price_krw ?? 1e12) - (b.price_krw ?? 1e12));
  const sp = stayPlan(stays, nights);
  const nightDate = (k) => (trip.start_date ? fmtShort(addDays(trip.start_date, k - 1)) : `${k}박째`);
  const nightOpts = (sel) => Array.from({ length: nights }, (_, i) => html`<option value="${i + 1}" ${i + 1 === sel ? 'selected' : ''}>${i + 1}박${trip.start_date ? ` · ${fmtShort(addDays(trip.start_date, i))}` : ''}</option>`);
  const timeline = sp.picked.length ? html`
    <section class="card">
      <h2 class="h3" style="margin-top:0">밤마다 묵는 곳</h2>
      <ol class="night-line">${sp.byNight.map((st, i) => html`
        <li class="${st ? '' : 'is-empty'} ${sp.double.includes(i + 1) ? 'is-double' : ''}"><span class="muted small">${i + 1}박 · ${nightDate(i + 1)}</span>${st ? html`<b data-tr="name">${st.name}</b>` : html`<b>정한 숙소 없음</b>`}</li>`)}</ol>
      ${sp.none.length ? html`<p class="small warn" style="margin:8px 0 0">${sp.none.map((k) => `${k}박째`).join(', ')} 밤에 묵을 숙소가 없어요. 숙소 카드에서 몇 박째에 묵는지 정해 주세요.</p>` : ''}
      ${sp.double.length ? html`<p class="small warn" style="margin:8px 0 0">${sp.double.map((k) => `${k}박째`).join(', ')} 밤에 숙소가 두 곳이에요. 한 곳만 남기세요.</p>` : ''}
      <p class="hint">숙소를 옮기는 날은 아침에 체크아웃하고 저녁에 새 숙소로 가도록 일정이 짜여요.</p>
    </section>` : '';
  const cheapest = Math.min(...stays.map((s) => s.price_krw).filter(Boolean));
  const v = (k) => editing?.[k] ?? '';
  const smart = editing ? '' : html`
    <details class="card fold" id="stay-smart">
      <summary><span class="h3">이미 예약했나요? 예약 확인 메일로 넣기</span></summary>
      <p class="small muted" style="margin:0 0 8px">아고다·부킹닷컴·에어비앤비 같은 예약 확인 메일 내용을 붙여 넣거나 바우처 PDF를 올리면, 숙소·날짜·금액을 알아서 채워요.</p>
      <form id="ss-form">
        <textarea class="input smart-input" name="t" rows="3" placeholder="예약 확인 메일 내용 붙여넣기"></textarea>
        <div class="row-gap" style="margin-top:8px">
          <label class="btn btn-small">${icon('doc', 18)}바우처 PDF<input type="file" accept="application/pdf" hidden id="ss-pdf"></label>
          <button class="btn btn-primary btn-small" type="submit">읽기</button>
          <span class="muted small" id="ss-file"></span>
        </div>
      </form>
      <div id="ss-res"></div>
    </details>`;
  const cards = html`
    <div class="stay-grid">
      ${list.map((s) => html`
        <article class="stay ${s.picked ? 'is-picked' : ''}" data-id="${s.id}">
          ${s.photo_url ? html`<img class="stay-img" src="${s.photo_url}" alt="" loading="lazy">` : html`<div class="stay-img stay-img-empty" aria-hidden="true">${icon('trips', 28, 1.4)}</div>`}
          <div class="stay-body">
            <div class="row-between">
              <div><b class="stay-name" data-tr="name">${s.name}</b>${s.area ? html`<div class="muted small">${s.area}</div>` : ''}</div>
              ${bookedStay.has(s.id) ? html`<span class="tag-ok">✓ 예약 완료</span>` : s.picked ? html`<span class="tag-ok">정함</span>` : s.price_krw && s.price_krw === cheapest && stays.length > 1 ? html`<span class="tag-best">가장 쌈</span>` : ''}
            </div>
            <div class="stay-price">
              ${s.price_krw ? html`<span><b class="num">${won(s.price_krw)}</b><span class="muted small">원/1박</span></span>${(() => { const n = s.picked ? stayNights(s, nights).count : nights; return html`<span class="muted small">${n}박 합계 <b class="num" style="color:var(--ink)">${man(s.price_krw * n)}</b></span>`; })()}` : html`<span class="muted small">가격 미입력</span>`}
            </div>
            ${s.picked && nights > 1 ? (() => { const r = stayNights(s, nights); return html`
              <div class="stay-range">
                <label><span class="sr-only">부터</span><select class="input input-sm js-from">${nightOpts(r.from)}</select></label>
                <span class="muted small">~</span>
                <label><span class="sr-only">까지</span><select class="input input-sm js-to">${nightOpts(r.to)}</select></label>
                <span class="small muted range-n">${r.count}박 묵음</span>
              </div>`; })() : ''}
            ${avgKm(s, spots) != null ? html`<p class="stay-dist">찜한 곳까지 평균 <b class="num">${avgKm(s, spots)}km</b>${(() => { const w = spots.filter((p) => haversineKm(s, p) <= 1.2).length; return w ? ` · 걸어서 갈 곳 ${w}곳` : ''; })()}</p>` : ''}
            ${s.pros ? html`<p class="pc pc-pro"><span>장점</span>${s.pros}</p>` : ''}
            ${s.cons ? html`<p class="pc pc-con"><span>단점</span>${s.cons}</p>` : ''}
            <div class="stay-links small">
              <span class="muted">예약 사이트</span>
              ${s.url && !/google\.|goo\.gl/.test(s.url) ? html`<a href="${s.url}" target="_blank" rel="noopener">예약 페이지</a>` : ''}
              ${(() => {
                // 이 숙소 이름 + 묵는 날짜(정한 밤)로 바로 검색되는 예약 사이트
                const r = stayNights(s, nights);
                const ci = trip.start_date ? addDays(trip.start_date, (s.picked && s.night_from ? r.from : 1) - 1) : null;
                const co = trip.start_date ? addDays(trip.start_date, s.picked && s.night_from ? r.to : nights) : null;
                return hotelLinks(s.name, ci, co, ctx.people).map((l) => html`<a href="${l.url}" target="_blank" rel="noopener">${l.name}</a>`);
              })()}
              <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} ${dest?.name_en || dest?.name || ''}`)}" target="_blank" rel="noopener">구글 지도</a>
            </div>
            <div class="stay-actions">
              ${!s.picked ? html`<button type="button" class="btn btn-small btn-primary js-pick">${sp.picked.length ? '여기서도 묵기' : '이걸로 정하기'}</button>`
                : bookedStay.has(s.id) ? html`<a class="btn btn-small" href="#/trip/${ctx.trip.id}/plan?tab=book">예약 정보</a>`
                : html`<a class="btn btn-small btn-primary" href="#/trip/${ctx.trip.id}/plan?tab=book&stay=${s.id}">예약했어요</a>`}
              ${s.picked && s.lat != null ? html`<a class="btn btn-small" href="#/trip/${ctx.trip.id}/auto?sort=stay">주변 가볼 곳</a>` : ''}
              <details class="menu more-menu">
                <summary class="icon-btn icon-btn-sm" aria-label="더 보기">${icon('more', 20)}</summary>
                <div class="menu-pop">
                  ${s.picked ? html`<button type="button" class="js-pick">정한 것 취소</button>` : ''}
                  <a href="#/trip/${ctx.trip.id}/plan?tab=stay&edit=${s.id}">가격·장단점 고치기</a>
                  <button type="button" class="link-danger js-del">후보에서 지우기</button>
                </div>
              </details>
            </div>
          </div>
        </article>`)}
    </div>
    ${stays.length ? '' : html`<p class="muted">마음에 드는 숙소를 [후보에 넣기] 하면 가격·위치·장단점을 나란히 비교해요.</p>`}`;
  // 예약 끝 = 묵는 곳·카드 먼저, 아직이면 찾아보기 먼저
  return html`
    ${allBooked ? html`${timeline}${cards}${smart}${finder}` : html`${finder}${timeline}${cards}${smart}`}
    ${editing ? '' : html`<details class="card fold"><summary><span class="h3">${icon('plus', 18, 2)} 숙소 직접 추가</span><span class="muted small">검색에 안 나오는 숙소</span></summary>`}
    <form id="stay-form" class="${editing ? 'card ' : ''}grid-form grid-form-wide" ${editing ? html`data-edit="${editing.id}"` : ''}>
      <h2 class="h3 span-all" style="margin:0">${editing ? `“${editing.name}” 수정` : '숙소 후보 추가'}</h2>
      <label class="field"><span class="field-label">이름</span><input class="input input-sm" name="name" required value="${v('name')}" placeholder="리조트·호텔 이름"></label>
      <label class="field"><span class="field-label">1박 가격 (원)</span><input class="input input-sm js-money" name="price" inputmode="numeric" value="${won(editing?.price_krw)}"></label>
      <label class="field"><span class="field-label">지역</span><input class="input input-sm" name="area" value="${v('area')}" placeholder="예: 롱비치, 북부"></label>
      <label class="field"><span class="field-label">예약 페이지 링크</span><input class="input input-sm" name="url" type="url" value="${v('url')}" placeholder="https://"></label>
      <label class="field"><span class="field-label">장점</span><input class="input input-sm" name="pros" value="${v('pros')}" placeholder="예: 해변 바로 앞, 키즈풀"></label>
      <label class="field"><span class="field-label">단점</span><input class="input input-sm" name="cons" value="${v('cons')}" placeholder="예: 시내까지 30분"></label>
      <label class="field span-all"><span class="field-label">사진 주소 (선택)</span><input class="input input-sm" name="photo" type="url" value="${v('photo_url')}" placeholder="이미지 링크를 붙여 넣으면 카드에 보여요"></label>
      <div class="span-all add-actions" style="margin-top:4px">
        <button class="btn btn-primary btn-small" type="submit">${editing ? '저장' : html`${icon('plus', 18, 2)}후보 추가`}</button>
        ${editing ? html`<a class="btn btn-small" href="#/trip/${ctx.trip.id}/plan?tab=stay">취소</a>` : ''}
      </div>
    </form>
    ${editing ? '' : html`</details>`}`;
}

// 숙소 예약 확인 메일 → 미리보기 → 이대로 넣기 (숙소 후보 + 정함 + 묵는 밤 + 예약 모음)
function mountStaySmart(root, ctx, reload) {
  const form = root.querySelector('#ss-form');
  if (!form) return;
  const { trip, stays, dest } = ctx;
  const res = root.querySelector('#ss-res');
  const pdfIn = root.querySelector('#ss-pdf');
  let pdfFile = null;
  pdfIn.addEventListener('change', () => {
    pdfFile = pdfIn.files[0] || null;
    root.querySelector('#ss-file').textContent = pdfFile ? pdfFile.name : '';
    if (pdfFile) form.requestSubmit();
  });
  const dayDiff = (a, b) => Math.round((new Date(a) - new Date(b)) / 864e5);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = new FormData(form).get('t').trim();
    if (!text && !pdfFile) return toast('예약 확인 메일 내용을 넣어 주세요');
    res.innerHTML = '<p class="muted small">읽는 중…</p>';
    const file = pdfFile;
    try {
      const body = file ? `${await pdfToText(file)}\n${text}` : text;
      const r = parseStayText(body, { yearHint: Number((trip.start_date || localToday()).slice(0, 4)) });
      if (!r.found) { res.innerHTML = String(html`<p class="small warn">숙소 정보를 찾지 못했어요. 메일 전체를 복사해 붙여 넣어 보세요.</p>`); return; }
      const outside = trip.start_date && r.checkIn && (r.checkIn < trip.start_date || r.checkOut > trip.end_date);
      res.innerHTML = String(html`
        <div class="smart-prev">
          <label class="field"><span class="field-label">숙소 이름</span><input class="input input-sm" id="ss-name" value="${r.name || ''}" placeholder="숙소 이름을 넣어 주세요"></label>
          <div class="grid-form" style="margin-top:6px">
            <label class="field"><span class="field-label">체크인</span><input class="input input-sm" type="date" id="ss-in" value="${r.checkIn || ''}"></label>
            <label class="field"><span class="field-label">체크아웃</span><input class="input input-sm" type="date" id="ss-out" value="${r.checkOut || ''}"></label>
            <label class="field"><span class="field-label">총 결제금액 (원)${r.total_krw ? '' : ' · 직접 넣어 주세요'}</span><input class="input input-sm" id="ss-total" inputmode="numeric" value="${r.total_krw ? won(r.total_krw) : ''}" placeholder="예: 312,540"></label>
            <label class="field"><span class="field-label">예약 번호</span><input class="input input-sm" id="ss-conf" value="${r.confirmation || ''}"></label>
          </div>
          ${!trip.start_date || outside ? html`<label class="small check-line"><input type="checkbox" id="ss-dates" checked> 여행 날짜를 숙소 날짜에 맞춰 늘리기</label>` : ''}
          <div class="row-gap" style="margin-top:8px"><button type="button" class="btn btn-primary btn-small" id="ss-ok">이대로 넣기</button><span class="muted small">틀린 칸은 여기서 바로 고치면 돼요</span></div>
        </div>`);
      root.querySelector('#ss-ok').addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const name = root.querySelector('#ss-name').value.trim();
        const cin = root.querySelector('#ss-in').value, cout = root.querySelector('#ss-out').value;
        const total = num(root.querySelector('#ss-total').value);
        const conf = root.querySelector('#ss-conf').value.trim() || null;
        if (!name) return toast('숙소 이름을 넣어 주세요');
        if (!cin || !cout || cout <= cin) return toast('체크인·체크아웃 날짜를 확인해 주세요');
        btn.disabled = true;
        try {
          // 여행 날짜: 없으면 숙소 날짜로, 벗어나면 (체크했을 때) 늘린다
          let t = { ...trip };
          if (!trip.start_date || root.querySelector('#ss-dates')?.checked) {
            const start = !trip.start_date || cin < trip.start_date ? cin : trip.start_date;
            const end = !trip.end_date || cout > trip.end_date ? cout : trip.end_date;
            if (start !== trip.start_date || end !== trip.end_date) {
              const patch = { start_date: start, end_date: end, nights: Math.max(1, dayDiff(end, start)) };
              // 시작일이 앞당겨지면 이미 정한 숙소들의 '몇 박째'도 같이 민다
              const shift = trip.start_date ? dayDiff(trip.start_date, start) : 0;
              if (shift > 0) for (const x of stays.filter((x) => x.picked && x.night_from)) await store.patch('stays', x.id, { night_from: x.night_from + shift, night_to: (x.night_to || x.night_from) + shift });
              await store.updateTrip(trip.id, patch);
              t = { ...t, ...patch };
            }
          }
          const n = Math.max(1, t.nights ?? dayDiff(t.end_date, t.start_date));
          const from = Math.min(Math.max(1, dayDiff(cin, t.start_date) + 1), n);
          const to = Math.min(Math.max(from, dayDiff(cout, t.start_date)), n);
          const count = dayDiff(cout, cin);
          // 이미 후보에 있는 숙소면 그걸 쓰고, 없으면 구글 지도에서 위치·사진을 찾아 새로 넣는다
          const low = name.toLowerCase();
          let st = stays.find((x) => x.name && (x.name.toLowerCase().includes(low) || low.includes(x.name.toLowerCase())));
          if (!st) {
            let h = null;
            if (hasMapsKey()) h = (await findPlaces(name, dest).catch(() => []))[0] || null;
            st = await store.insert('stays', { trip_id: trip.id, name, lat: h?.lat ?? null, lng: h?.lng ?? null, location: h?.address || null, url: h?.url || null, photo_url: h?.photo || null, picked: false });
          }
          // 같은 밤에 '정함'으로 돼 있던 다른 숙소(아직 예약 안 한 것)는 그 밤을 비워 준다
          const booked = new Set((await store.list('bookings', trip.id)).map((b) => b.ref));
          for (const x of stays.filter((x) => x.picked && x.id !== st.id && !booked.has(`stay:${x.id}`))) {
            const xr = stayNights(x, n);
            if (xr.to < from || xr.from > to) continue;
            if (xr.from >= from && xr.to <= to) await store.patch('stays', x.id, { picked: false });
            else if (xr.from < from) await store.patch('stays', x.id, { night_from: xr.from, night_to: from - 1 });
            else await store.patch('stays', x.id, { night_from: to + 1, night_to: xr.to });
          }
          await store.patch('stays', st.id, { picked: true, night_from: from, night_to: to, ...(total ? { price_krw: Math.round(total / Math.max(count, 1)) } : {}) });
          await syncRefBooking(t, `stay:${st.id}`, { kind: '숙소', title: st.name, status: '결제 완료', on_date: cin, at_time: null, price_krw: total, confirmation: conf, place_name: st.name, lat: st.lat ?? null, lng: st.lng ?? null, url: st.url || null });
          if (file) await import('../data/files.js').then((m) => m.addDoc(trip.id, '숙소', file, file.name)).catch(() => {});
          toast(`${st.name} 예약을 넣었어요 (${fmtShort(cin)} ~ ${fmtShort(cout)}, ${count}박)`);
          const items = await store.getItinerary(trip.id);
          if (items.length && confirm('숙소에 맞춰 일정을 다시 짤까요?')) return go(`/trip/${trip.id}/auto`);
          reload();
        } catch (err) {
          toast(friendlyError(err, '숙소 예약을 저장하지 못했어요. 잠시 뒤 다시 해 주세요.'));
          btn.disabled = false;
        }
      });
    } catch (err) {
      res.innerHTML = String(html`<p class="small warn">${err.message}</p>`);
    } finally { pdfFile = null; pdfIn.value = ''; }
  });
}

function mountStay(root, ctx, reload) {
  const { trip, stays } = ctx;
  mountStaySmart(root, ctx, reload);
  const form = root.querySelector('#stay-form');
  // 구글 지도로 숙소 찾기 → 후보에 넣기
  const found = root.querySelector('#stay-found');
  const findBtn = root.querySelector('#find-stays');
  findBtn?.addEventListener('click', async () => {
    findBtn.disabled = true;
    found.innerHTML = '<p class="muted">찾는 중…</p>';
    const center = found.dataset.center ? JSON.parse(found.dataset.center) : (ctx.dest?.lat != null ? { lat: ctx.dest.lat, lng: ctx.dest.lng } : null);
    try {
      // 찜한 곳들이 퍼져 있는 만큼 넓게 찾고(6~20km), 평점 낮거나 리뷰 적은 곳은 뒤로
      const spread = center && ctx.spots.length ? Math.max(...ctx.spots.map((p) => haversineKm(center, p))) : 0;
      const raw = (await nearbyStays(center, ctx.dest?.name_en || ctx.dest?.name, Math.min(20000, Math.max(6000, spread * 1000))))
        .map((h) => ({ ...h, avg: avgKm(h, ctx.spots), fromC: center ? haversineKm(center, h) : 0 }));
      const good = (h) => (h.rating || 0) >= 4.0 && (h.reviews || 0) >= 50;
      const list = raw.sort((a, b) => (good(b) - good(a)) || ((a.avg ?? a.fromC) - (b.avg ?? b.fromC))).slice(0, 10);
      const has = new Set(stays.map((x) => x.name));
      found.innerHTML = String(html`
        <p class="small muted" style="margin:12px 0 0">${ctx.spots.length ? `찜한 ${ctx.spots.length}곳까지 평균 거리가 가까운 순` : '여행지 중심에서 가까운 순'} · 평점 4.0 이상·리뷰 50개 이상을 먼저 보여 줘요.</p>
        <div class="cand-grid stay-grid">${list.map((h, i) => html`
          <div class="cand">
            ${h.photo ? html`<img src="${h.photo}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'cand-noimg'}))">` : html`<span class="cand-noimg"></span>`}
            <span class="cand-body">
              <b><span data-tr="name">${h.name}</span></b>
              ${h.rating ? html`<span class="muted small one-line"><span class="star">★</span> ${h.rating} · 리뷰 ${won(h.reviews)}</span>` : ''}
              <span class="small stay-km">${h.avg != null ? `찜한 곳까지 평균 ${travelHint(h.avg)}` : h.address || ''}</span>
              <span class="cand-links">
                ${h.url ? html`<a class="small" href="${h.url}" target="_blank" rel="noopener">구글 지도에서 보기 (사진·리뷰)</a>` : ''}
                ${has.has(h.name) ? html`<span class="tag-ok tag-xs">후보에 있음</span>` : html`<button type="button" class="btn btn-small" data-i="${i}">후보에 넣기</button>`}
              </span>
            </span>
          </div>`)}</div>
        <p class="hint">가격은 위 예약 사이트에서 확인해 후보 카드에 적어 두세요.</p>`);
      found.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', async () => {
        const h = list[Number(b.dataset.i)];
        await store.insert('stays', { trip_id: trip.id, name: h.name, lat: h.lat, lng: h.lng, location: h.address || null, url: h.url || null, photo_url: h.photo || null, picked: false });
        toast(`${h.name}을(를) 후보에 넣었어요`);
        reload();
      }));
    } catch (err) { found.innerHTML = `<p class="muted">${err.message}</p>`; }
  });

  // 이름(또는 구글 지도 링크)으로 숙소 찾기 → 후보에 넣기
  const sres = root.querySelector('#stay-search-res');
  root.querySelector('#stay-search')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = new FormData(e.target).get('q').trim();
    if (!q) return;
    sres.innerHTML = '<p class="muted small">찾는 중…</p>';
    try {
      const res = isMapsLink(q) ? [await placeFromMapsLink(q)] : await findPlaces(q, ctx.dest);
      if (!res.length) { sres.innerHTML = '<p class="small muted">찾지 못했어요. 영어 이름으로 찾거나 구글 지도 앱의 공유 링크를 붙여 넣어 보세요.</p>'; return; }
      const has = new Set(stays.map((x) => x.name));
      sres.innerHTML = String(html`<div class="cand-grid stay-grid">${res.slice(0, 6).map((h, i) => {
        const near = ctx.spots.length ? Math.min(...ctx.spots.map((p) => haversineKm(h, p))) : null;
        const walk = ctx.spots.filter((p) => haversineKm(h, p) <= 1.2).length;
        return html`<div class="cand">
          ${h.photo ? html`<img src="${h.photo}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'cand-noimg'}))">` : html`<span class="cand-noimg"></span>`}
          <span class="cand-body">
            <b><span data-tr="name">${h.name}</span></b>
            ${h.rating ? html`<span class="muted small one-line"><span class="star">★</span> ${h.rating} · 리뷰 ${won(h.reviews)}</span>` : ''}
            ${near != null ? html`<span class="small stay-km">가장 가까운 찜한 곳 ${travelHint(near)}${walk ? ` · 걸어서 갈 곳 ${walk}곳` : ''}</span>` : h.address ? html`<span class="muted small">${h.address}</span>` : ''}
            <span class="cand-links">
              ${h.url ? html`<a class="small" href="${h.url}" target="_blank" rel="noopener">구글 지도에서 보기 (사진·리뷰)</a>` : ''}
              ${has.has(h.name) ? html`<span class="tag-ok tag-xs">후보에 있음</span>` : html`<button type="button" class="btn btn-small" data-i="${i}">후보에 넣기</button>`}
            </span>
          </span>
        </div>`;
      })}</div>`);
      sres.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', async () => {
        const h = res[Number(b.dataset.i)];
        b.disabled = true;
        await store.insert('stays', { trip_id: trip.id, name: h.name, lat: h.lat, lng: h.lng, location: h.address || null, url: h.url || null, photo_url: h.photo || null, picked: false });
        toast(`${h.name}을(를) 후보에 넣었어요`);
        reload();
      }));
    } catch (err) { sres.innerHTML = `<p class="small">${err.message}</p>`; }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const row = {
      name: f.get('name').trim(), price_krw: num(f.get('price')), area: f.get('area').trim() || null,
      url: f.get('url') || null, pros: f.get('pros').trim() || null, cons: f.get('cons').trim() || null,
      photo_url: f.get('photo') || null,
    };
    // 위치를 찾아 둔다 (거리 비교·일정 출발점·비상 카드 주소)
    const prev = stays.find((x) => x.id === form.dataset.edit);
    if (hasMapsKey() && (!prev || prev.name !== row.name || prev.lat == null)) {
      const near = ctx.dest?.lat != null ? { lat: ctx.dest.lat, lng: ctx.dest.lng } : null;
      const [h] = await textSearch(`${row.name} ${ctx.dest?.name_en || ctx.dest?.name || ''}`, { near, max: 1 }).catch(() => []);
      if (h) Object.assign(row, { lat: h.lat, lng: h.lng, location: h.address || null, photo_url: row.photo_url || h.photo || null });
    }
    if (form.dataset.edit) await store.patch('stays', form.dataset.edit, row);
    else await store.insert('stays', { ...row, trip_id: trip.id, picked: false });
    toast(form.dataset.edit ? '저장했어요' : '후보를 넣었어요');
    reload();
  });
  root.querySelectorAll('.stay').forEach((el) => {
    const id = el.dataset.id;
    const row = stays.find((x) => x.id === id);
    el.querySelector('.js-pick').addEventListener('click', async () => {
      // 여러 곳 가능: 새로 정하면 아직 숙소가 없는 밤으로 (다 차 있으면 마지막 밤, 겹친 밤은 카드에서 조정)
      try {
        await store.patch('stays', id, row.picked ? { picked: false } : { picked: true, ...defaultRange(stays, ctx.nights) });
      } catch (err) {
        // 몇 박째 칸이 아직 DB에 없으면(업데이트 SQL 전) 정하기만
        if (!/night_|column|schema/i.test(err.message)) throw err;
        await store.patch('stays', id, { picked: !row.picked });
        console.warn('[Trip Log] stays.night_from 칸 없음 (update-2026-12b.sql 필요)');
      }
      if (!row.picked) {
        // 비상 카드의 숙소 칸이 비어 있으면 채워 둔다
        const em = trip.emergency || {};
        if (!em.stay) await store.updateTrip(trip.id, { emergency: { ...em, stay: [row.name, row.location].filter(Boolean).join(' · ') } }).catch(() => {});
        const items = await store.getItinerary(trip.id);
        if (items.length && confirm(`${row.name}(으)로 정했어요. 일정의 출발·도착점을 이 숙소로 바꿔 다시 짤까요?`)) return go(`/trip/${trip.id}/auto`);
      }
      toast(row.picked ? '취소했어요' : `${row.name}(으)로 정했어요`);
      reload();
    });
    const from = el.querySelector('.js-from'), to = el.querySelector('.js-to');
    const saveRange = async () => {
      let f = Number(from.value), t = Number(to.value);
      if (t < f) [f, t] = [t, f];
      try { await store.patch('stays', id, { night_from: f, night_to: t }); }
      catch (err) { return toast(friendlyError(err, '묵는 날짜를 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.')); }
      reload();
    };
    from?.addEventListener('change', saveRange);
    to?.addEventListener('change', saveRange);
    el.querySelector('.js-del').addEventListener('click', async () => {
      if (!confirm(`“${row.name}”을(를) 지울까요?`)) return;
      await store.remove('stays', id);
      reload();
    });
  });
  if (ctx.query.get('edit')) form.scrollIntoView({ block: 'center' });
}

/* ---------------- 예약 모음 ---------------- */

const STATUS_CLS = { 예약함: 'tag-ok', '결제 완료': 'tag-best', 취소: 'tag-off' };

function bookTab(ctx) {
  const { trip, bookings, stays, query, nights } = ctx;
  const editing = bookings.find((b) => b.id === query.get('edit'));
  // 숙소 카드의 '예약했어요'로 들어오면 그 숙소로 채운 양식
  const fromStay = stays.find((x) => x.id === query.get('stay'));
  const pre = editing || (fromStay ? {
    kind: '숙소', title: fromStay.name, price_krw: fromStay.price_krw ? fromStay.price_krw * stayNights(fromStay, nights).count : null,
    on_date: trip.start_date ? addDays(trip.start_date, stayNights(fromStay, nights).from - 1) : null, place_name: fromStay.name, lat: fromStay.lat, lng: fromStay.lng, url: fromStay.url, ref: `stay:${fromStay.id}`,
  } : null);
  // '예약할 것'의 [예약했어요]로 들어오면 그 항목으로 채운 양식
  const fromNeed = !pre && ctx.needs.find((n) => n.key === query.get('need'));
  const pre2 = pre || (fromNeed ? { kind: fromNeed.kind, title: fromNeed.label, on_date: fromNeed.kind === '보험' ? trip.start_date : fromNeed.date, at_time: fromNeed.kind === '투어·입장권' ? fromNeed.time : null, status: '결제 완료' } : null);
  const v = (k) => pre2?.[k] ?? '';
  const live = bookings.filter((b) => b.status !== '취소');
  const total = live.reduce((a, b) => a + (b.price_krw || 0), 0);
  const paid = live.filter((b) => b.status === '결제 완료').reduce((a, b) => a + (b.price_krw || 0), 0);
  const missing = ['항공', '숙소', '보험'].filter((k) => !live.some((b) => b.kind === k));
  return html`
    ${editing || fromStay || fromNeed ? '' : needsCard(ctx)}
    ${editing || fromStay || fromNeed ? '' : tourSmartCard()}
    <section class="card">
      <div class="row-between"><h2 class="h3" style="margin:0">예약 ${live.length}건</h2>${total ? html`<span class="small muted">합계 <b class="num" style="color:var(--ink)">${man(total)}</b> · 결제 완료 ${man(paid)}</span>` : ''}</div>
      ${missing.length ? html`<p class="small muted" style="margin:6px 0 0">아직 없는 예약: ${missing.join(' · ')}</p>` : ''}
      ${bookings.length ? html`<ul class="book-list">${bookings.map((b) => {
        const day = bookingDay(trip, b);
        return html`
        <li class="${b.status === '취소' ? 'is-off' : ''}" data-id="${b.id}">
          <span class="book-kind">${b.kind}</span>
          <span class="book-main">
            <b data-tr="name">${b.title}</b>
            <span class="muted small">${[b.on_date && `${fmtShort(b.on_date)}${b.at_time ? ` ${b.at_time}` : ''}`, b.confirmation && `예약번호 ${b.confirmation}`, b.price_krw && `${won(b.price_krw)}원`].filter(Boolean).join(' · ')}</span>
            <span class="book-acts">
              <span class="${STATUS_CLS[b.status] || 'tag-ok'} tag-xs">${b.status}</span>
              ${b.url ? html`<a class="link-btn small" href="${b.url}" target="_blank" rel="noopener">예약 페이지</a>` : ''}
              ${day && !['항공', '숙소'].includes(b.kind) ? html`<button type="button" class="link-btn small js-day">${day}일차 일정에 넣기</button>` : ''}
              <a class="link-btn small" href="#/trip/${trip.id}/plan?tab=book&edit=${b.id}">수정</a>
              <button type="button" class="link-btn link-danger small js-del">지우기</button>
            </span>
          </span>
        </li>`;
      })}</ul>` : html`<p class="muted">항공권은 [항공권]에서 예약 표시를 하면, 숙소는 정한 숙소의 [예약했어요]를 누르면 여기에 모여요. 투어·보험·렌터카는 아래에서 넣어 주세요.</p>`}
      <p class="hint">예약을 넣으면 준비 > 할 일의 해당 항목이 체크되고, 결제 완료는 경비에 미리 쓴 돈으로 들어가요. e티켓·바우처 파일은 <a href="#/trip/${trip.id}/prep?tab=docs">예약 서류</a>에 올려 두세요.</p>
    </section>

    ${editing || fromStay || fromNeed ? '' : html`<details class="card fold"><summary><span class="h3">${icon('plus', 18, 2)} 투어·보험·렌터카 직접 넣기</span></summary>`}
    <form id="book-form" class="${editing || fromStay || fromNeed ? 'card ' : ''}grid-form grid-form-wide" ${editing ? html`data-edit="${editing.id}"` : ''} data-ref="${pre2?.ref || editing?.ref || ''}">
      <h2 class="h3 span-all" style="margin:0">${editing ? '예약 수정' : fromStay ? `${fromStay.name} 예약 넣기` : fromNeed ? `${fromNeed.label} 예약 넣기` : '예약 넣기'}</h2>
      ${fromNeed ? html`<p class="hint span-all" style="margin:0">예약 확인 메일이 있으면 위의 [예약 확인 메일로 넣기]에 붙여 넣는 게 더 빨라요.</p>` : ''}
      <label class="field"><span class="field-label">종류</span><select class="input input-sm" name="kind">${BOOKING_KINDS.map((k) => html`<option ${k === (v('kind') || '투어·입장권') ? 'selected' : ''}>${k}</option>`)}</select></label>
      <label class="field"><span class="field-label">이름</span><input class="input input-sm" name="title" required value="${v('title')}" placeholder="예: 빈원더스 입장권, 여행자 보험"></label>
      <label class="field"><span class="field-label">상태</span><select class="input input-sm" name="status">${BOOKING_STATUS.map((k) => html`<option ${k === (v('status') || '예약함') ? 'selected' : ''}>${k}</option>`)}</select></label>
      <label class="field"><span class="field-label">날짜</span><input class="input input-sm" type="date" name="on_date" value="${v('on_date')}"></label>
      <label class="field"><span class="field-label">시간 (정해진 경우)</span><input class="input input-sm" type="time" name="at_time" value="${v('at_time')}"></label>
      <label class="field"><span class="field-label">가격 (원, 총액)</span><input class="input input-sm js-money" name="price" inputmode="numeric" value="${won(pre2?.price_krw)}"></label>
      <label class="field"><span class="field-label">예약 번호</span><input class="input input-sm" name="confirmation" value="${v('confirmation')}"></label>
      <label class="field"><span class="field-label">장소 (투어 집결지 등)</span><input class="input input-sm" name="place_name" value="${v('place_name')}" placeholder="이름으로 위치를 찾아요"></label>
      <label class="field"><span class="field-label">예약 페이지 링크</span><input class="input input-sm" name="url" type="url" value="${v('url')}" placeholder="https://"></label>
      <div class="span-all add-actions">
        <button class="btn btn-primary btn-small" type="submit">${editing ? '저장' : html`${icon('plus', 18, 2)}넣기`}</button>
        ${editing || fromStay || fromNeed ? html`<a class="btn btn-small" href="#/trip/${trip.id}/plan?tab=book">취소</a>` : ''}
      </div>
    </form>
    ${editing || fromStay || fromNeed ? '' : html`</details>`}`;
}

function mountBook(root, ctx, reload) {
  const { trip, bookings, dest } = ctx;
  const form = root.querySelector('#book-form');
  if (ctx.query.get('edit') || ctx.query.get('stay') || ctx.query.get('need')) form.scrollIntoView({ block: 'center' });
  mountNeeds(root, ctx, reload);
  mountTourSmart(root, ctx, reload);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    const f = Object.fromEntries(new FormData(form));
    const old = bookings.find((b) => b.id === form.dataset.edit);
    const row = {
      kind: f.kind, title: f.title.trim(), status: f.status, on_date: f.on_date || null, at_time: f.at_time || null,
      price_krw: num(f.price), confirmation: f.confirmation.trim() || null, place_name: f.place_name.trim() || null, url: f.url || null,
      ref: form.dataset.ref || null,
    };
    // 장소 이름이 바뀌었으면 위치를 찾아 둔다 (일정·지도에 쓰임)
    if (row.place_name && hasMapsKey() && row.place_name !== old?.place_name) {
      const near = dest?.lat != null ? { lat: dest.lat, lng: dest.lng } : null;
      const [h] = await textSearch(`${row.place_name} ${dest?.name_en || dest?.name || ''}`, { near, max: 1 }).catch(() => []);
      if (h) Object.assign(row, { lat: h.lat, lng: h.lng, url: row.url || h.url || null });
    }
    try {
      const b = await saveBooking(trip.id, row, old?.id || null);
      const day = bookingDay(trip, b);
      // 시간이 정해진 투어는 그날 일정에 바로 넣는다 (같은 장소가 있으면 그 줄에 '예약함'만 표시)
      const put = day && !['항공', '숙소'].includes(b.kind) && (!old || old.on_date !== b.on_date || old.at_time !== b.at_time) ? await putBookingInDay(trip, b).catch(() => null) : null;
      toast(put ? `${old ? '저장했어요' : '예약을 넣었어요'} · ${put}일차 일정에도 넣었어요` : old ? '저장했어요' : '예약을 넣었어요');
      go(`/trip/${trip.id}/plan?tab=book&k=${Date.now()}`, { replace: true });
    } catch (err) {
      toast(friendlyError(err, '예약을 저장하지 못했어요. 잠시 뒤 다시 해 주세요.'));
      btn.disabled = false;
    }
  });
  root.querySelectorAll('.book-list li').forEach((li) => {
    const b = bookings.find((x) => x.id === li.dataset.id);
    li.querySelector('.js-del').addEventListener('click', async () => {
      if (!confirm(`“${b.title}” 예약을 지울까요? (경비에 들어간 금액도 같이 빠져요)`)) return;
      await removeBooking(trip.id, b);
      reload();
    });
    li.querySelector('.js-day')?.addEventListener('click', async () => {
      const day = await putBookingInDay(trip, b);
      toast(`${day}일차 일정에 넣었어요`);
    });
  });
}

/* ---------------- 예약할 것 (일정 보고 찾기) ---------------- */

const NEED_TAG = { done: ['tag-best', '예약함'], todo: ['tag-ok', '예약하셨나요?'], skip: ['tag-off', '필요 없음'] };

function needsCard(ctx) {
  const { trip, needs } = ctx;
  if (!needs.length) return '';
  const todo = needs.filter((n) => n.state === 'todo');
  const done = needs.filter((n) => n.state === 'done');
  const head = todo.length ? `아직 확인 안 한 예약 ${todo.length}개` : '예약할 것을 모두 확인했어요';
  return html`
    <section class="card ${todo.length ? 'card-accent' : ''}" id="needs-card">
      <div class="row-between"><h2 class="h3" style="margin:0">${head}</h2><span class="small muted">예약함 ${done.length} / ${needs.length}</span></div>
      <p class="small muted" style="margin:4px 0 0">항공·숙소 말고, 일정에 들어간 곳 중 미리 예약하면 좋은 것을 찾았어요. 예약했으면 [예약했어요]나 위의 메일 붙여넣기로 넣어 주세요.</p>
      <ul class="need-list">${needs.map((n) => {
        const [cls, label] = NEED_TAG[n.state];
        const when = n.day ? `${n.day}일차${n.time ? ` ${n.time}` : ''} 일정` : n.always ? '여행 전에' : '';
        return html`
        <li class="need-item is-${n.state}" data-key="${n.key}">
          <div class="row-between"><b>${n.label}</b><span class="${cls} tag-xs">${label}</span></div>
          <div class="small muted">${[when, n.optional ? '선택' : ''].filter(Boolean).join(' · ')}${n.bookings.length ? html` · ${n.bookings.map((b) => `${b.title}${b.price_krw ? ` ${won(b.price_krw)}원` : ''}`).join(', ')}` : ''}</div>
          ${n.state === 'done' ? '' : html`
          <div class="small" style="margin-top:4px"><b>추천 예약 방법</b> ${n.where}</div>
          <div class="small"><b>금액</b> ${n.price}</div>
          ${n.tip ? html`<div class="small muted">${n.tip}</div>` : ''}
          <div class="row-gap" style="margin-top:6px">
            ${n.state === 'todo' ? html`<a class="btn btn-primary btn-small" href="#/trip/${trip.id}/plan?tab=book&need=${n.key}">예약했어요</a>` : ''}
            ${needLinks(n).map((l) => html`<a class="link-btn small" href="${l.url}" target="_blank" rel="noopener">${l.name}에서 찾기</a>`)}
            ${n.state === 'todo' ? html`<button type="button" class="link-btn small js-skip">필요 없어요</button>` : html`<button type="button" class="link-btn small js-unskip">다시 보기</button>`}
          </div>`}
        </li>`;
      })}</ul>
      <p class="hint">금액은 2026년 12월에 찾아본 값이라 바뀔 수 있어요. 예약하기 전에 예약처에서 날짜를 넣고 확인해 주세요. 동(VND)은 약 1,000,000동 = 5.1만 원으로 어림했어요.</p>
    </section>`;
}

function mountNeeds(root, ctx, reload) {
  root.querySelectorAll('.need-item').forEach((li) => {
    const key = li.dataset.key;
    li.querySelector('.js-skip')?.addEventListener('click', () => { setSkipped(ctx.trip.id, key, true); reload(); });
    li.querySelector('.js-unskip')?.addEventListener('click', () => { setSkipped(ctx.trip.id, key, false); reload(); });
  });
}

// 투어·보험·렌터카 예약 확인 메일 → 미리보기 → 이대로 넣기 (예약 모음 + 경비 + 그날 일정)
function tourSmartCard() {
  return html`
    <details class="card fold" id="tour-smart">
      <summary><span class="h3">예약 확인 메일로 넣기 (투어·입장권·보험·렌터카)</span></summary>
      <p class="small muted" style="margin:0 0 8px">와그·클룩·KKday·마이리얼트립·보험사 등에서 받은 확인 메일 내용을 붙여 넣거나 바우처 PDF를 올리면, 이름·날짜·시간·예약번호·금액을 알아서 채워요. 시간이 정해진 투어는 그날 일정에도 들어가요.</p>
      <form id="ts-form">
        <textarea class="input smart-input" name="t" rows="3" placeholder="예약 확인 메일 내용 붙여넣기"></textarea>
        <div class="row-gap" style="margin-top:6px">
          <button class="btn btn-primary btn-small" type="submit">읽어 오기</button>
          <label class="btn btn-small">${icon('doc', 18)}바우처 PDF<input type="file" accept="application/pdf" hidden id="ts-pdf"></label>
          <span class="muted small" id="ts-file"></span>
        </div>
      </form>
      <div id="ts-res"></div>
    </details>`;
}

function mountTourSmart(root, ctx) {
  const form = root.querySelector('#ts-form');
  if (!form) return;
  const { trip, dest } = ctx;
  const res = root.querySelector('#ts-res');
  const pdfIn = root.querySelector('#ts-pdf');
  let pdfFile = null;
  pdfIn.addEventListener('change', () => {
    pdfFile = pdfIn.files[0] || null;
    root.querySelector('#ts-file').textContent = pdfFile ? pdfFile.name : '';
    if (pdfFile) form.requestSubmit();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = new FormData(form).get('t').trim();
    if (!text && !pdfFile) return toast('예약 확인 메일 내용을 넣어 주세요');
    res.innerHTML = '<p class="muted small">읽는 중…</p>';
    try {
      const body = pdfFile ? `${await pdfToText(pdfFile)}\n${text}` : text;
      const r = parseTourText(body, { yearHint: Number((trip.start_date || localToday()).slice(0, 4)) });
      if (!r.found) { res.innerHTML = String(html`<p class="small warn">예약 정보를 찾지 못했어요. 메일 전체를 복사해 붙여 넣거나, 아래 [직접 넣기]를 써 주세요.</p>`); return; }
      const outside = trip.start_date && r.onDate && r.kind !== '보험' && (r.onDate < trip.start_date || r.onDate > addDays(trip.start_date, ctx.nights));
      res.innerHTML = String(html`
        <div class="smart-prev">
          <div class="grid-form">
            <label class="field"><span class="field-label">종류</span><select class="input input-sm" id="ts-kind">${BOOKING_KINDS.filter((k) => !['항공', '숙소'].includes(k)).map((k) => html`<option ${k === r.kind ? 'selected' : ''}>${k}</option>`)}</select></label>
            <label class="field"><span class="field-label">이름</span><input class="input input-sm" id="ts-title" value="${r.title || ''}"></label>
            <label class="field"><span class="field-label">${r.kind === '보험' ? '보험 시작일' : '이용 날짜'}</span><input class="input input-sm" type="date" id="ts-date" value="${r.onDate || ''}"></label>
            <label class="field"><span class="field-label">시간${r.kind === '보험' ? ' (없으면 비워 두기)' : ''}</span><input class="input input-sm" type="time" id="ts-time" value="${r.atTime || ''}"></label>
            <label class="field"><span class="field-label">결제 금액 (원)${r.price_krw ? '' : r.price_foreign ? ` · 메일엔 ${r.price_foreign}` : ' · 직접 넣어 주세요'}</span><input class="input input-sm" id="ts-price" inputmode="numeric" value="${r.price_krw ? won(r.price_krw) : ''}"></label>
            <label class="field"><span class="field-label">예약 번호</span><input class="input input-sm" id="ts-conf" value="${r.confirmation || ''}"></label>
            <label class="field"><span class="field-label">장소 (집결지 등)</span><input class="input input-sm" id="ts-place" value="${r.place || ''}"></label>
          </div>
          ${outside ? html`<p class="small warn">이용 날짜가 여행 날짜 밖이에요. 날짜를 확인해 주세요.</p>` : ''}
          <p class="small muted" style="margin:6px 0 0">${[r.provider && `${r.provider} 예약`, r.endDate && `보험 기간 ~ ${fmtShort(r.endDate)}`].filter(Boolean).join(' · ')}</p>
          <div class="row-gap" style="margin-top:8px"><button type="button" class="btn btn-primary btn-small" id="ts-ok">이대로 넣기</button><span class="muted small">틀린 칸은 여기서 바로 고치면 돼요</span></div>
        </div>`);
      root.querySelector('#ts-ok').addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const val = (id) => root.querySelector(id).value.trim();
        const title = val('#ts-title');
        if (!title) return toast('이름을 넣어 주세요');
        btn.disabled = true;
        const price = num(val('#ts-price'));
        const row = {
          kind: val('#ts-kind'), title, status: price ? '결제 완료' : '예약함',
          on_date: val('#ts-date') || null, at_time: val('#ts-time') || null, price_krw: price,
          confirmation: val('#ts-conf') || null, place_name: val('#ts-place') || null, url: null, ref: null,
        };
        if (row.place_name && hasMapsKey()) {
          const near = dest?.lat != null ? { lat: dest.lat, lng: dest.lng } : null;
          const [h] = await textSearch(`${row.place_name} ${dest?.name_en || dest?.name || ''}`, { near, max: 1 }).catch(() => []);
          if (h) Object.assign(row, { lat: h.lat, lng: h.lng, url: h.url || null });
        }
        try {
          const b = await saveBooking(trip.id, row);
          const day = bookingDay(trip, b) && !['항공', '숙소', '보험'].includes(b.kind) ? await putBookingInDay(trip, b).catch(() => null) : null;
          toast(day ? `예약을 넣었어요 · ${day}일차 일정에도 넣었어요` : '예약을 넣었어요');
          go(`/trip/${trip.id}/plan?tab=book&k=${Date.now()}`, { replace: true });
        } catch (err) {
          toast(friendlyError(err, '예약을 저장하지 못했어요. 잠시 뒤 다시 해 주세요.'));
          btn.disabled = false;
        }
      });
    } catch (err) {
      res.innerHTML = String(html`<p class="small warn">${friendlyError(err, '읽지 못했어요. 메일 내용을 붙여 넣어 주세요.')}</p>`);
    } finally {
      pdfFile = null;
      pdfIn.value = '';
    }
  });
}

/* ---------------- 예산 ---------------- */

function suggestions({ flights, stays, people, nights, bookings = [] }) {
  const booked = flights.find((f) => f.booked);
  const prices = flights.map((f) => f.price_krw).filter(Boolean);
  const pickedAll = stays.filter((s) => s.picked);
  const paid = (s) => bookings.find((b) => b.ref === `stay:${s.id}` && b.status !== '취소' && b.price_krw)?.price_krw;
  const stayPrices = stays.map((s) => s.price_krw).filter(Boolean);
  const out = {};
  if (flightTotal(booked, people)) out['항공'] = { v: flightTotal(booked, people), why: /total=/.test(booked.memo || '') ? '예약한 항공권 결제액' : `예약한 항공권 × ${people}명` };
  else if (prices.length) out['항공'] = { v: Math.min(...prices) * people, why: `기록한 최저가 × ${people}명` };
  // 숙소: 정한 숙소마다 (예약 금액 또는 1박 가격 × 묵는 밤) 더하기
  if (pickedAll.some((x) => paid(x) || x.price_krw)) {
    const v = pickedAll.reduce((sum, x) => sum + (paid(x) || (x.price_krw || 0) * stayNights(x, nights).count), 0);
    out['숙소'] = { v, why: pickedAll.length > 1 ? `정한 숙소 ${pickedAll.length}곳 합계` : `${pickedAll[0].name}${paid(pickedAll[0]) ? ' 예약 금액' : ` × ${stayNights(pickedAll[0], nights).count}박`}` };
  }
  else if (stayPrices.length) out['숙소'] = { v: Math.min(...stayPrices) * nights, why: `가장 싼 후보 × ${nights}박` };
  return out;
}

// 예산 항목마다 근거: 예약·숙소에서 계산한 내역, 직접 넣은 금액은 적어 둔 메모(여행에 저장)
function budgetBasis(ctx) {
  const { flights, stays, people, nights, bookings = [] } = ctx;
  const out = {};
  const f = flights.find((x) => x.booked);
  if (f && flightTotal(f, people)) out['항공'] = [`${[f.airline, [f.out_flight_no, f.ret_flight_no].filter(Boolean).join('·')].filter(Boolean).join(' ')} 예약 — ${/total=/.test(f.memo || '') ? '결제한 총액' : `1인 ${won(f.price_krw)}원 × ${people}명`} ${won(flightTotal(f, people))}원`];
  const picked = stays.filter((x) => x.picked);
  if (picked.length) {
    out['숙소'] = picked.map((x) => {
      const r = stayNights(x, nights);
      const paid = bookings.find((b) => b.ref === `stay:${x.id}` && b.status !== '취소' && b.price_krw)?.price_krw;
      const where = x.night_from ? `${r.from}${r.to !== r.from ? `~${r.to}` : ''}박째 · ${r.count}박` : `${r.count}박`;
      return paid ? `${x.name} (${where}) — 예약 금액 ${won(paid)}원`
        : x.price_krw ? `${x.name} (${where}) — 1박 ${won(x.price_krw)}원 × ${r.count}박 = ${won(x.price_krw * r.count)}원` : `${x.name} (${where}) — 가격 미입력`;
    });
  }
  const byKind = (k) => bookings.filter((b) => b.kind === k && b.status !== '취소' && b.price_krw);
  const tours = byKind('투어·입장권');
  if (tours.length) out['투어·입장료'] = tours.map((b) => `${b.title} — ${won(b.price_krw)}원 (예약)`);
  const cars = byKind('교통·렌터카');
  if (cars.length) out['교통'] = cars.map((b) => `${b.title} — ${won(b.price_krw)}원 (예약)`);
  const etc = [...byKind('보험'), ...byKind('기타')];
  if (etc.length) out['기타'] = etc.map((b) => `${b.title} — ${won(b.price_krw)}원 (예약)`);
  return out;
}

function budgetTab(ctx) {
  const { budgets, people, trip, nights } = ctx;
  const sug = suggestions(ctx);
  const basis = budgetBasis(ctx);
  const pcs = (c) => ctx.planCostBy?.[c] || [];
  const pcSum = (c) => (pcs(c).length && pcs(c).every((x) => x.krw != null) ? pcs(c).reduce((s2, x) => s2 + x.krw, 0) : null);
  const amount = (cat) => budgets.find((b) => b.category === cat)?.amount_krw ?? null;
  const total = BUDGET_CATS.reduce((s, c) => s + (amount(c) || 0), 0);
  return html`
    <section class="card">
      <div class="budget-total">
        <div><span class="muted small">총 예산</span><b class="num">${won(total)}<small>원</small></b></div>
        <div><span class="muted small">1인당</span><b class="num">${won(Math.round(total / people))}<small>원</small></b></div>
      </div>
      <ul class="budget-list">
        ${BUDGET_CATS.map((c) => html`
          <li data-cat="${c}">
            <label for="b-${c}">${c}</label>
            <div class="budget-input"><input id="b-${c}" class="input input-sm js-money js-budget" inputmode="numeric" value="${won(amount(c))}" placeholder="0"><span class="muted small">원</span></div>
            ${sug[c] && sug[c].v !== amount(c) ? html`<button type="button" class="link-btn small js-apply" data-v="${sug[c].v}">${won(sug[c].v)}원 넣기 <span class="muted">(${sug[c].why})</span></button>` : html`<span></span>`}
            <div class="budget-why">
              ${basis[c] ? html`<ul>${basis[c].map((t) => html`<li>${t}</li>`)}</ul>` : ''}
              ${pcs(c).length ? html`
                <details class="bw-plan">
                  <summary class="small">📅 일정에서 찾은 비용 <b>${pcs(c).length}건</b> · 합계 <b>${pcSum(c) != null ? `≈ ${won(pcSum(c))}원` : '환율 없음'}</b></summary>
                  <ul>${pcs(c).map((x) => html`<li><span class="muted">${x.day}일차 ${x.time}</span> <span data-tr="name">${x.title}</span> — ${x.what} <span class="num">${x.raw}${x.unit && !/[동원]$/.test(x.raw) ? ` ${x.unit}` : ''}</span>${x.krw ? html` <span class="muted">≈ ${won(x.krw)}원</span>` : ''}</li>`)}</ul>
                </details>
                ${pcSum(c) && pcSum(c) !== amount(c) && !(sug[c] && sug[c].v !== amount(c)) ? html`<button type="button" class="link-btn small js-apply" data-v="${pcSum(c)}">일정 기준 ${won(pcSum(c))}원 넣기</button>` : ''}` : ''}
            </div>
          </li>`)}
      </ul>
      <p class="hint">입력하면 바로 저장돼요. 근거는 예약(항공·숙소·투어)과 일정 메모의 💰 금액(예: 💰2인 약 35만 동)에서 자동으로 찾아요. 원화는 오늘 환율로 어림한 값이에요.</p>
    </section>`;
}

function mountBudget(root, ctx, reload) {
  const { trip, budgets } = ctx;
  const save = async (cat, value) => {
    const row = budgets.find((b) => b.category === cat);
    if (row) await store.patch('budgets', row.id, { amount_krw: value || 0 });
    else await store.insert('budgets', { trip_id: trip.id, category: cat, amount_krw: value || 0 });
  };
  const ba = () => import('../data/budget-auto.js');
  root.querySelectorAll('.js-budget').forEach((el) => el.addEventListener('change', async () => {
    const cat = el.closest('li').dataset.cat;
    await save(cat, num(el.value));
    await ba().then((m) => m.markBudgetEdited(trip.id, cat, num(el.value) || 0)).catch(() => {}); // 직접 고친 항목은 예약이 바뀌어도 그대로
    reload();
  }));
  // 예약(항공·숙소·투어·렌터카·보험) 금액을 예산에 맞춘다 — 직접 고친 항목은 빼고
  if (!isGuestTrip(trip)) ba().then((m) => m.syncAutoBudget(trip.id)).then((changed) => { if (changed) reload(); }).catch(() => {});
  root.querySelectorAll('.js-apply').forEach((b) => b.addEventListener('click', async () => {
    const cat = b.closest('li').dataset.cat;
    await save(cat, Number(b.dataset.v));
    await ba().then((m) => m.markBudgetEdited(trip.id, cat, Number(b.dataset.v))).catch(() => {});
    reload();
  }));
}
