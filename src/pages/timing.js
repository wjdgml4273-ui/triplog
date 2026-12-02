// 2 시기: 후보 기간을 날씨·연차·성수기·항공권으로 나란히 비교하고 출발일을 정한다
import { html, fmtShort, addDays, parseDate, toast, localToday } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, catalog, confirmDates, tripDest } from '../data/store.js';
import { originFor, flightSearchLinks } from '../data/home-airport.js';
import { leaveDays, knownUntil, ensureHolidays, holidaySource } from '../data/holidays.js';
import { climateChart, periodWeather } from '../ui/climate.js';
import { go } from '../router.js';

const KIND_LABEL = { we: '주말', hol: '공휴일', off: '연차' };
const won = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('ko-KR'));
const ymd = (s) => s.replaceAll('-', '');

function withTimeout(p, ms, fallback) {
  return Promise.race([p, new Promise((r) => setTimeout(() => r(fallback), ms))]);
}

function analyze(opt, dest, climate) {
  const nights = opt.nights ?? Math.round((parseDate(opt.end_date) - parseDate(opt.start_date)) / 86400000);
  const info = leaveDays(opt.start_date, nights);
  const months = [...new Set(info.days.map((d) => d.m))];
  const weather = periodWeather(climate, dest.good || [], months);
  const localPeak = months.some((m) => (dest.peak || []).includes(m));
  const season = [
    info.holidays.length ? `한국 연휴(${info.holidays.join('·')}) — 항공권이 비쌀 수 있음` : null,
    localPeak ? '현지 성수기' : null,
  ].filter(Boolean).join(' · ') || '연휴·성수기 아님';
  return { opt, nights, info, months, weather, season };
}

function flightLinks(dest, opt, nights, people, origin) {
  const a = (dest.airport || '').toUpperCase();
  if (!a) return null;
  return flightSearchLinks(origin, a, opt.start_date, addDays(opt.start_date, nights), people);
}

// 앞으로 1년 안, 여행하기 좋은 달 안에서 성격이 다른 후보 3개를 고른다
//   1) 연차가 가장 적게 드는 기간 (보통 한국 연휴에 붙음 → 항공권 비쌈)
//   2) 한국 연휴를 피한 기간 중 연차 최소
//   3) 한국 연휴와 현지 성수기를 모두 피한 기간 중 연차 최소
function suggest(dest, nights, existing) {
  const until = knownUntil() || '9999-12-31';
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 14);
  const cands = [];
  for (let i = 0; i < 366; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (addDays(s, nights) > until) break;
    const info = leaveDays(s, nights);
    const months = [...new Set(info.days.map((x) => x.m))];
    if (dest.good?.length && !months.every((m) => dest.good.includes(m))) continue;
    cands.push({ s, leave: info.leave, krHoliday: info.holidays.length > 0, peak: months.some((m) => (dest.peak || []).includes(m)) });
  }
  cands.sort((x, y) => x.leave - y.leave || x.s.localeCompare(y.s));

  const out = [];
  const overlaps = (c) => [
    ...existing.map((o) => [o.start_date, o.end_date]),
    ...out.map((o) => [o.s, addDays(o.s, nights)]),
  ].some(([a, b]) => !(addDays(c.s, nights) < a || c.s > b));
  const take = (filter, why) => {
    const c = cands.find((x) => filter(x) && !overlaps(x));
    if (c) out.push({ ...c, why });
  };
  take(() => true, '추천: 연차 가장 적게');
  take((c) => !c.krHoliday, '추천: 한국 연휴 피함');
  take((c) => !c.krHoliday && !c.peak, '추천: 연휴·현지 성수기 피함');
  while (out.length < 3) {
    const before = out.length;
    take(() => true, '추천');
    if (out.length === before) break;
  }
  return out;
}

export default async function timing({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = { ...(await tripDest(trip)) };
  await (await import('../data/airports.js')).ensureTripAirport(trip, dest, store);
  if (trip.airport) dest.airport = trip.airport;
  const [options, climate, flights] = await Promise.all([
    store.listDateOptions(trip.id),
    withTimeout(catalog.getClimate(dest), 5000, null),
    store.list('flight_prices', trip.id),
  ]);
  const origin = originFor(trip, flights);
  const thisYear = new Date().getFullYear();
  await withTimeout(ensureHolidays([thisYear, thisYear + 1, thisYear + 2, ...options.map((o) => Number(o.start_date.slice(0, 4)))]), 6000, null);
  const holidayFromApi = holidaySource(thisYear + 1) === 'api';
  const people = trip.travelers || 1;
  const defNights = trip.nights ?? 4;
  const rows = options.map((o) => analyze(o, dest, climate));

  const minLeave = Math.min(...rows.map((r) => r.info.leave));
  const bestCount = rows.filter((r) => r.info.leave === minLeave).length;
  const bestId = rows.length > 1 && bestCount === 1 ? rows.find((r) => r.info.leave === minLeave).opt.id : null;
  const confirmedId = rows.find((r) => r.opt.start_date === trip.start_date && r.nights === trip.nights)?.opt.id;
  const selId = query.get('sel') || confirmedId || bestId || rows[0]?.opt.id || null;
  const sel = rows.find((r) => r.opt.id === selId);

  let summary;
  if (!rows.length) summary = '후보 기간을 넣으면 날씨, 연차, 연휴·성수기, 항공권을 나란히 비교해 드려요.';
  else if (rows.every((r) => r.weather.dry)) summary = `후보 ${rows.length}개${rows.length > 1 ? ' 모두' : '가'} 건기라서 날씨보다 연차와 항공권 가격이 관건이에요.`;
  else summary = '우기에 걸치는 후보가 있어요. 날씨를 먼저 보고 고르세요.';

  const card = (r) => {
    const { opt, info, nights } = r;
    const links = flightLinks(dest, opt, nights, people, origin);
    const y = opt.start_date.slice(0, 4);
    return html`
      <article class="period ${opt.id === selId ? 'is-sel' : ''}" data-id="${opt.id}">
        <div class="period-top">
          <label class="period-pick">
            <input type="radio" name="pick" value="${opt.id}" ${opt.id === selId ? 'checked' : ''}>
            <span>
              <span class="period-range">${fmtShort(opt.start_date)} – ${fmtShort(addDays(opt.start_date, nights))}</span>
              <span class="period-sub">${y} · ${nights}박 ${nights + 1}일 · 연차 ${info.leave}일</span>
            </span>
          </label>
          ${opt.id === bestId ? html`<span class="tag-best">연차 가장 적게</span>` : ''}
          ${opt.id === confirmedId ? html`<span class="tag-ok">확정</span>` : ''}
        </div>
        <ol class="cal" style="--cols:${Math.min(info.days.length, 7)}" aria-label="날짜별 구분">
          ${info.days.map((d) => html`<li class="cal-d k-${d.kind}" title="${d.holiday || KIND_LABEL[d.kind]}"><span>${d.w}</span><b>${d.n}</b><span class="sr-only">${d.holiday || KIND_LABEL[d.kind]}</span></li>`)}
        </ol>
        <dl class="period-dl">
          <dt>날씨</dt><dd>${r.weather.text}</dd>
          <dt>시기</dt><dd>${r.season}</dd>
          <dt>항공권</dt>
          <dd>
            <div class="price-row">
              <label class="sr-only" for="p-${opt.id}">확인한 최저가 (1인, 원)</label>
              <input id="p-${opt.id}" class="input input-sm js-price" inputmode="numeric" placeholder="확인한 최저가 (1인)" value="${won(opt.price_krw)}">
              <span class="muted small">원</span>
            </div>
            <div class="price-links small">
              ${links ? html`<a href="${links.naver}" target="_blank" rel="noopener">네이버항공권</a>
              <a href="${links.sky}" target="_blank" rel="noopener">스카이스캐너</a>` : html`<a href="#/trip/${trip.id}/plan?tab=flight">공항 코드 넣기</a>`}
              ${opt.price_checked_at ? html`<span class="muted">${fmtShort(opt.price_checked_at.slice(0, 10))} 확인</span>` : ''}
            </div>
          </dd>
          <dt>메모</dt>
          <dd><label class="sr-only" for="m-${opt.id}">메모</label><input id="m-${opt.id}" class="input input-sm js-memo" value="${opt.memo || ''}" placeholder="메모 없음"></dd>
        </dl>
        <button type="button" class="link-btn link-danger js-del">이 후보 지우기</button>
      </article>`;
  };

  const nightsSelect = (id) => html`
    <select id="${id}" class="input input-sm">
      ${[2, 3, 4, 5, 6, 7, 8, 9].map((n) => html`<option value="${n}" ${n === defNights ? 'selected' : ''}>${n}박 ${n + 1}일</option>`)}
    </select>`;

  const body = html`
    <div class="page page-wide-cards">
      <a class="crumb" href="#/trip/${trip.id}">${icon('back', 16, 2)}${trip.title}</a>
      <h1 class="display-sm" style="margin-top:0">언제 갈까요?</h1>
      <p class="lead">${summary}</p>

      <div class="timing-bar">
        <div class="legend small muted">
          <span><i class="lg lg-we"></i>주말</span>
          <span><i class="lg lg-hol"></i>공휴일</span>
          <span><i class="lg lg-off"></i>연차</span>
        </div>
        <div class="stepper" role="group" aria-label="인원">
          <span class="small muted">인원</span>
          <button type="button" class="icon-btn icon-btn-sm js-ppl" data-d="-1" aria-label="인원 줄이기" ${people <= 1 ? 'disabled' : ''}>−</button>
          <b class="num">${people}명</b>
          <button type="button" class="icon-btn icon-btn-sm js-ppl" data-d="1" aria-label="인원 늘리기">+</button>
        </div>
      </div>

      <div class="period-grid">${rows.map(card)}</div>

      <div class="add-box">
        <button type="button" class="btn-dashed" id="add-toggle" aria-expanded="false">${icon('plus', 18, 2)}후보 기간 추가</button>
        <form id="add-form" class="card add-form" hidden>
          <div class="add-fields">
            <label class="field"><span class="field-label">출발일</span><input id="add-start" class="input input-sm" type="date" required min="${localToday()}"></label>
            <label class="field"><span class="field-label">기간</span>${nightsSelect('add-nights')}</label>
          </div>
          <div class="add-actions">
            <button class="btn btn-primary btn-small" type="submit">추가</button>
            <button class="btn btn-small" type="button" id="suggest">연차 적게 드는 기간 추천받기</button>
          </div>
          <p class="hint">추천은 ${dest.name} 여행하기 좋은 달 안에서 고른 세 가지예요: 연차가 가장 적은 기간, 한국 연휴를 피한 기간, 연휴와 현지 성수기를 모두 피한 기간. 한국 공휴일은 ${holidayFromApi && knownUntil() ? `공공데이터포털에서 받아 ${knownUntil().slice(0, 4)}년까지 반영돼요.` : '아직 못 받아서 주말만 반영돼요 (인터넷 연결 후 다시 열어 주세요).'}</p>
        </form>
      </div>

      ${climate ? html`<div class="card" id="clim-card">${climateChart(climate, dest.good || [], { highlight: sel?.months || [] })}</div>` : ''}
      <div class="bottom-space"></div>
    </div>
    <div class="cta-bar">
      <button type="button" class="btn btn-primary btn-grow" id="confirm" ${sel ? '' : 'disabled'}>
        ${sel ? `${parseDate(sel.opt.start_date).getMonth() + 1}월 ${parseDate(sel.opt.start_date).getDate()}일 출발, ${sel.nights}박으로 정하기` : '후보 기간을 먼저 넣어 주세요'}
      </button>
    </div>`;

  return {
    title: '시기 비교',
    active: 'trips',
    hideTabBar: true,
    keepScroll: query.has('sel') || query.has('k'),
    body,
    mount(root, ctx) {
      const reload = (selectId) => {
        const q = new URLSearchParams({ k: Date.now() });
        if (selectId) q.set('sel', selectId);
        go(`/trip/${trip.id}/timing?${q}`, { replace: true });
      };

      // 후보 선택
      root.querySelectorAll('input[name="pick"]').forEach((r) => r.addEventListener('change', () => reload(r.value)));
      root.querySelectorAll('.period').forEach((el) => el.addEventListener('click', (e) => {
        if (e.target.closest('input, a, button, label')) return;
        if (el.dataset.id !== selId) reload(el.dataset.id);
      }));

      // 가격·메모 저장
      root.querySelectorAll('.period').forEach((el) => {
        const id = el.dataset.id;
        const price = el.querySelector('.js-price');
        price.addEventListener('change', async () => {
          const v = price.value.replace(/[^\d]/g, '');
          price.value = won(v);
          await store.updateDateOption(id, { price_krw: v ? Number(v) : null, price_checked_at: v ? new Date().toISOString() : null });
          // 항공권 가격 기록(계획 > 항공권)에도 같이 쌓는다
          const r = rows.find((x) => x.opt.id === id);
          if (v && r) await store.insert('flight_prices', {
            trip_id: trip.id, airline: '시기 비교에서 확인한 최저가', price_krw: Number(v), checked_at: new Date().toISOString(),
            depart_date: r.opt.start_date, return_date: addDays(r.opt.start_date, r.nights), booked: false, memo: 'timing',
          });
          toast('가격을 기록했어요 (항공권 기록에도 남겼어요)');
        });
        const memo = el.querySelector('.js-memo');
        memo.addEventListener('change', () => store.updateDateOption(id, { memo: memo.value.trim() }));
        el.querySelector('.js-del').addEventListener('click', async () => {
          if (!confirm('이 후보 기간을 지울까요?')) return;
          await store.deleteDateOption(id);
          reload(id === selId ? null : selId);
        });
      });

      // 인원
      root.querySelectorAll('.js-ppl').forEach((b) => b.addEventListener('click', async () => {
        await store.updateTrip(trip.id, { travelers: Math.max(1, people + Number(b.dataset.d)) });
        reload(selId);
      }));

      // 후보 추가
      const toggle = root.querySelector('#add-toggle');
      const form = root.querySelector('#add-form');
      const openForm = () => { form.hidden = false; toggle.hidden = true; root.querySelector('#add-start').focus(); };
      toggle.addEventListener('click', openForm);
      if (!rows.length) openForm();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const s = root.querySelector('#add-start').value;
        const n = Number(root.querySelector('#add-nights').value);
        if (!s) return;
        const row = await store.addDateOption({ trip_id: trip.id, start_date: s, end_date: addDays(s, n), nights: n });
        reload(row.id);
      });
      root.querySelector('#suggest').addEventListener('click', async () => {
        const n = Number(root.querySelector('#add-nights').value);
        const picks = suggest(dest, n, options);
        if (!picks.length) return toast('조건에 맞는 기간을 찾지 못했어요');
        let first = null;
        for (const p of picks) {
          const row = await store.addDateOption({ trip_id: trip.id, start_date: p.s, end_date: addDays(p.s, n), nights: n, memo: p.why });
          first ||= row;
        }
        toast(`후보 ${picks.length}개를 넣었어요`);
        reload(selId || first.id);
      });

      // 확정
      root.querySelector('#confirm').addEventListener('click', async () => {
        if (!sel) return;
        const items = await store.getItinerary(trip.id);
        const curDays = items.length ? Math.max(...items.map((i) => i.day)) : 0;
        let rebuild = false;
        if (curDays !== sel.nights + 1) {
          rebuild = !items.length || confirm(`일정이 ${curDays}일짜리예요. ${sel.nights}박 ${sel.nights + 1}일 추천 일정으로 다시 맞출까요?\n(취소하면 날짜만 바꾸고 일정은 그대로 둬요)`);
        }
        await confirmDates(trip, sel.opt.start_date, sel.nights, { rebuildPlan: rebuild });
        toast('출발일을 정했어요');
        go(`/trip/${trip.id}`);
      });
    },
  };
}
