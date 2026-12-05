// 인쇄용 여행 안내서: 고른 항목만 A4에 모아 인쇄하거나 PDF로 저장 (들고 다니면서 보기)
import { isGuestTrip } from '../data/store.js';
import { tripNav } from '../ui/trip-nav.js';
import { html, fmtShort, addDays, tripRange } from '../ui/util.js';

const won = (n) => Number(n).toLocaleString('ko-KR');
import { icon } from '../ui/icons.js';
import { store, tripDest } from '../data/store.js';
import { normalize, legText } from '../ui/itinerary.js';
import { listBookings } from '../data/bookings.js';
import { EMERGENCY_NUMBERS, CONSULAR_CALL, PHRASES, COUNTRY_LANG, LANG_NAME } from '../data/templates.js';
import { go } from '../router.js';
import { hoursText } from '../data/places.js';
import { savePdf } from '../data/make-pdf.js';

const PARTS = [
  { key: 'plan', label: '일정표', on: true },
  { key: 'photo', label: '　└ 장소마다 사진 넣기 (사진 3장·평점·영업시간)', on: true },
  { key: 'pageDay', label: '　└ 일차마다 새 페이지 (하루 끝나면 그 장만 버리기)', on: true },
  { key: 'book', label: '예약 정보 (항공·숙소·예약번호)', on: true },
  { key: 'stay', label: '숙소 주소 카드 (택시 기사에게 보여 주기)', on: true },
  { key: 'sos', label: '비상 연락처', on: true },
  { key: 'pack', label: '준비물 체크리스트', on: false },
  { key: 'talk', label: '현지어 한마디', on: false },
];
const KEY = 'triplog:print:v1';

export default async function print({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  if (!isGuestTrip(trip)) await import('../data/stay-sync.js').then((m) => m.syncStayStops(trip)).catch(() => []);
  const [dest, items, flights, stays, bookings, tasks] = await Promise.all([
    tripDest(trip),
    store.getItinerary(trip.id),
    store.list('flight_prices', trip.id).catch(() => []),
    store.list('stays', trip.id).catch(() => []),
    listBookings(trip.id).catch(() => []),
    store.list('tasks', trip.id).catch(() => []),
  ]);
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* 기본값 */ }
  const on = Object.fromEntries(PARTS.map((p) => [p.key, query.has(p.key) ? query.get(p.key) === '1' : saved[p.key] ?? p.on]));

  const dayCount = Math.max(1, trip.nights != null ? trip.nights + 1 : 1, ...items.map((i) => i.day));
  const dateOf = (d) => (trip.start_date ? fmtShort(addDays(trip.start_date, d - 1)) : '');
  const f = flights.find((x) => x.booked);
  const picked = stays.filter((s) => s.picked).sort((a, b) => (a.night_from || 0) - (b.night_from || 0));
  const live = bookings.filter((b) => b.status !== '취소').sort((a, b) => String(a.on_date || '').localeCompare(String(b.on_date || '')));
  const em = trip.emergency || {};
  const nums = EMERGENCY_NUMBERS[dest?.country] || null;
  const lang = COUNTRY_LANG[dest?.country] || 'en';
  const packs = tasks.filter((t) => t.is_packing).sort((a, b) => a.sort - b.sort);

  // 사진·설명을 붙일 장소 (숙소·공항 이동은 빼고)
  const detStops = [];
  const wantDet = on.plan && on.photo;
  // 일정: 하루가 한 덩어리(행). 일차마다 새 장이면 둘째 날부터 앞에서 끊는다
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const wdOf = (d) => { if (!trip.start_date) return ''; const [y, m, dd] = addDays(trip.start_date, d - 1).split('-').map(Number); return WD[new Date(y, m - 1, dd).getDay()]; };
  const dayRows = [];
  for (let d = 1; d <= dayCount && items.length; d++) {
    const list = items.filter((x) => x.day === d).map(normalize);
    if (!list.length) continue;
    const places = list.filter((x) => x.kind === 'stop' && !['숙소', '이동'].includes(x.tag)).length;
    dayRows.push({ brk: on.pageDay && dayRows.length > 0, html: html`
      <div class="pr-day">
        <div class="pr-dayhead">
          <span class="pr-daynum">DAY ${d}</span>
          <span class="pr-daydate">${dateOf(d)}${wdOf(d) ? ` (${wdOf(d)})` : ''}</span>
          <span class="pr-daycount">${places ? `${places}곳` : ''}</span>
        </div>
        <table class="pr-table pr-tl">
          ${list.map((it) => it.kind === 'leg'
            ? html`<tr class="pr-leg"><td></td><td>${legText(it)}</td></tr>`
            : html`<tr class="pr-stop"><td class="pr-time">${it.time || ''}</td><td><b data-tr="name">${it.name}</b>${it.tag ? html` <span class="pr-tag t-${it.tag}">${it.tag}</span>` : ''}${it.note ? html`<div class="pr-note">${it.note}</div>` : ''}${
              wantDet && !['숙소', '이동'].includes(it.tag) && !/공항|airport/i.test(it.name || '')
                ? html`<div class="pr-det" data-det="${detStops.push({ ...it, date: trip.start_date ? addDays(trip.start_date, d - 1) : null }) - 1}"><span class="pr-muted">사진 불러오는 중…</span></div>` : ''}</td></tr>`)}
        </table>
      </div>` });
  }
  const planPart = dayRows.length ? null : html`<section class="pr-sec"><p class="pr-muted">아직 짠 일정이 없어요.</p></section>`;

  const bookPart = html`
    <section class="pr-sec">
      <h2>예약 정보</h2>
      ${f ? html`
        <div class="pr-box">
          <b>항공 ${f.airline || ''}${f.confirmation ? ` · 예약번호 ${f.confirmation}` : ''}</b>
          <div>가는 편 ${f.out_flight_no || ''} ${f.from_airport || ''} → ${f.to_airport || ''} · ${f.depart_date ? fmtShort(f.depart_date) : ''} ${f.out_depart_time || ''} 출발 · ${f.out_arrive_time || ''} 도착</div>
          ${f.ret_flight_no || f.ret_depart_time ? html`<div>오는 편 ${f.ret_flight_no || ''} ${f.to_airport || ''} → ${f.from_airport || ''} · ${f.return_date ? fmtShort(f.return_date) : ''} ${f.ret_depart_time || ''} 출발 · ${f.ret_arrive_time || ''} 도착</div>` : ''}
          <div class="pr-muted">출국 2~3시간 전 공항 도착 · 시각은 모두 현지 시각</div>
        </div>` : ''}
      ${live.filter((b) => !String(b.ref || '').startsWith('flight:')).length ? html`
        <table class="pr-table pr-list">
          <tr><th>종류</th><th>이름</th><th>날짜</th><th>예약번호</th><th>금액</th></tr>
          ${live.filter((b) => !String(b.ref || '').startsWith('flight:')).map((b) => html`
            <tr><td>${b.kind}</td><td data-tr="name">${b.title}</td><td>${b.on_date ? fmtShort(b.on_date) : ''} ${b.at_time || ''}</td><td>${b.confirmation || ''}</td><td>${b.price_krw ? `${won(b.price_krw)}원` : ''}</td></tr>`)}
        </table>` : ''}
      ${!f && !live.length ? html`<p class="pr-muted">아직 넣은 예약이 없어요.</p>` : ''}
    </section>`;

  const stayPart = html`
    <section class="pr-sec">
      <h2>숙소 주소 카드</h2>
      ${picked.length ? picked.map((s) => html`
        <div class="pr-card">
          <div class="pr-muted">${s.night_from ? `${s.night_from}${s.night_to && s.night_to !== s.night_from ? `~${s.night_to}` : ''}박째${trip.start_date ? ` · ${fmtShort(addDays(trip.start_date, s.night_from - 1))} 체크인` : ''}` : ''}</div>
          <div class="pr-big">${s.name}</div>
          ${s.location ? html`<div class="pr-addr">${s.location}</div>` : ''}
          <div class="pr-muted">Please take me to this hotel. · 이 숙소로 가 주세요.</div>
        </div>`) : html`<p class="pr-muted">정한 숙소가 없어요.</p>`}
    </section>`;

  const sosPart = html`
    <section class="pr-sec">
      <h2>비상 연락처</h2>
      <table class="pr-table pr-kv">
        <tr><th>${CONSULAR_CALL[0]}</th><td>${CONSULAR_CALL[1]}</td></tr>
        ${(nums || []).map(([l, n]) => html`<tr><th>현지 ${l}</th><td>${n}</td></tr>`)}
        ${picked.map((x) => html`<tr><th>숙소${x.night_from && trip.start_date ? ` ${fmtShort(addDays(trip.start_date, x.night_from - 1))}~` : ''}</th><td><span data-tr="name">${x.name}</span>${x.location ? ` · ${x.location}` : ''}</td></tr>`)}
        ${em.stay && !stays.some((x) => x.name && em.stay.startsWith(x.name)) && !/^[^·]+ · [^·]*,/.test(em.stay) ? html`<tr><th>숙소 메모</th><td>${em.stay}${em.stayTel ? ` · ${em.stayTel}` : ''}</td></tr>` : ''}
        ${em.ins ? html`<tr><th>보험사 긴급</th><td>${em.ins}</td></tr>` : ''}
        ${em.memo ? html`<tr><th>메모</th><td>${em.memo}</td></tr>` : ''}
      </table>
      <p class="pr-muted">여권을 잃어버리면 가까운 대한민국 대사관·영사관으로. 영사콜센터가 연결해 줘요.</p>
    </section>`;

  const packPart = html`
    <section class="pr-sec">
      <h2>준비물 체크리스트</h2>
      ${packs.length ? html`<ul class="pr-check">${packs.map((t) => html`<li><span class="pr-sq">${t.done ? '✓' : ''}</span>${t.content}</li>`)}</ul>` : html`<p class="pr-muted">준비 화면을 한 번 열면 기본 목록이 생겨요.</p>`}
    </section>`;

  const talkPart = html`
    <section class="pr-sec">
      <h2>현지어 한마디 (${LANG_NAME[lang] || lang})</h2>
      <table class="pr-table pr-list">${(PHRASES[lang] || PHRASES.en).slice(0, 18).map(([ko, local, say]) => html`<tr><td>${ko}</td><td><b>${local}</b>${say ? html`<div class="pr-muted">${say}</div>` : ''}</td></tr>`)}</table>
    </section>`;

  const parts = { book: bookPart, stay: stayPart, sos: sosPart, pack: packPart, talk: talkPart };

  const body = html`
    <div class="page page-narrow print-page">
      <div class="no-print">
        ${tripNav(trip, 'home')}
        <h1 class="display-sm" style="margin-top:0">인쇄·PDF로 들고 다니기</h1>
        <section class="card">
          <p class="small muted" style="margin-top:0">넣을 항목을 고르고 [인쇄]를 누르세요. 휴대폰은 인쇄 화면에서 'PDF로 저장'이나 공유를 고르면 파일로 갖고 다닐 수 있어요.</p>
          <div class="pr-pick">${PARTS.map((p) => html`<label class="check-line"><input type="checkbox" data-k="${p.key}" ${on[p.key] ? 'checked' : ''}> ${p.label}</label>`)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            <button type="button" class="btn btn-primary" id="do-pdf">${icon('download', 18)}PDF 파일로 저장</button>
            <button type="button" class="btn" id="do-print">프린터로 인쇄</button>
          </div>
          <p class="small muted" id="pdf-msg" style="margin:8px 0 0" hidden></p>
        </section>
        <p class="hint">아래가 인쇄될 모습이에요.</p>
      </div>
      <article class="pr-doc">
        <table class="pr-frame">
          <thead><tr><td><div class="pr-run"><span>${trip.title}</span><span class="pr-brand">TRIP LOG</span></div></td></tr></thead>
          <tfoot><tr><td><div class="pr-runf">즐거운 여행 되세요 · Trip Log</div></td></tr></tfoot>
          <tbody>
            <tr><td>
              <header class="pr-cover">
                <div class="pr-kicker">TRAVEL PLAN · ${dest?.name_en || dest?.name || ''}</div>
                <h1>${trip.title}</h1>
                <div class="pr-chips">
                  <span>${dest?.name || ''}</span>
                  <span>${tripRange(trip)}</span>
                  ${trip.people ? html`<span>${trip.people}명</span>` : ''}
                  ${f ? html`<span>✈ ${f.out_flight_no || ''} ${f.out_depart_time || ''} 출발</span>` : ''}
                </div>
              </header>
            </td></tr>
            ${on.plan ? (planPart ? html`<tr><td>${planPart}</td></tr>` : dayRows.map((r) => html`<tr class="${r.brk ? 'pr-break' : ''}"><td>${r.html}</td></tr>`)) : ''}
            ${PARTS.filter((p) => p.key !== 'plan' && on[p.key] && parts[p.key]).map((p, i) => html`<tr class="${i === 0 && on.plan && on.pageDay ? 'pr-break' : ''}"><td>${parts[p.key]}</td></tr>`)}
          </tbody>
        </table>
      </article>
    </div>`;

  return {
    title: '인쇄',
    active: 'trips',
    body,
    mount(root) {
      root.querySelectorAll('.pr-pick input').forEach((c) => c.addEventListener('change', () => {
        const next = Object.fromEntries([...root.querySelectorAll('.pr-pick input')].map((x) => [x.dataset.k, x.checked]));
        try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 저장 못 해도 이번엔 반영 */ }
        go(`/trip/${trip.id}/print?${new URLSearchParams(Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v ? '1' : '0'])))}`, { replace: true });
      }));
      // 인쇄 창은 누른 순간 바로 불러야 뜬다 (아이폰 홈 화면 앱에선 인쇄 자체가 막혀 있어 숨김)
      const btn = root.querySelector('#do-print');
      const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isIOS && (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches)) btn.hidden = true;
      btn.addEventListener('click', () => window.print());
      // PDF 파일: 1) 만들기(몇 초) 2) 다 되면 [저장·공유]를 한 번 더 눌러 저장 (공유 창은 누른 순간에만 열려서 두 번 누름)
      const pdfBtn = root.querySelector('#do-pdf');
      const msg = root.querySelector('#pdf-msg');
      const pdfLabel = pdfBtn.innerHTML;
      let ready = null;
      pdfBtn.addEventListener('click', async () => {
        if (ready) {
          const r = await savePdf(ready, trip.title).catch(() => 'fail');
          msg.hidden = false;
          msg.textContent = r === 'download' ? '내려받았어요. 다운로드 폴더(파일 앱)에서 열어 보세요.' : r === 'fail' ? '저장하지 못했어요. 다시 눌러 보세요.' : r === 'shared' ? '저장했어요.' : '';
          return;
        }
        pdfBtn.disabled = true; btn.disabled = true;
        msg.hidden = false; msg.textContent = '사진이 많으면 10~30초쯤 걸려요. 화면을 끄지 말고 기다려 주세요.';
        try {
          const { makePdf } = await import('../data/make-pdf.js');
          ready = await makePdf(root.querySelector('.pr-doc'), { onProgress: (d, n) => { pdfBtn.textContent = `PDF 만드는 중 ${Math.round((d / n) * 100)}%`; } });
          pdfBtn.innerHTML = `${icon('download', 18)}다 됐어요 · 저장·공유하기`;
          msg.textContent = `PDF ${(ready.size / 1048576).toFixed(1)}MB. 아이폰은 [저장·공유] → '파일에 저장'을 고르면 돼요.`
            + (ready.photoFail ? ` (사진 ${ready.photoTotal}장 중 ${ready.photoFail}장은 못 넣었어요)` : '');
        } catch (e) {
          pdfBtn.innerHTML = pdfLabel;
          msg.textContent = 'PDF를 만들지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.';
          console.error(e);
        } finally { pdfBtn.disabled = false; btn.disabled = false; }
      });
      if (detStops.length) fillDetails(root, detStops, pdfBtn);
    },
  };
}

// 장소별 사진·설명 채우기 (3곳씩 동시에). 다 끝날 때까지 인쇄 버튼에 진행 표시
async function fillDetails(root, stops, btn) {
  const { stopDetails } = await import('../data/stop-details.js');
  const label = btn.innerHTML;
  let done = 0;
  const show = () => { btn.innerHTML = done < stops.length ? `사진·설명 불러오는 중 ${done}/${stops.length}` : label; btn.disabled = done < stops.length; };
  show();
  const one = async (i) => {
    const st = stops[i];
    const el = root.querySelector(`[data-det="${i}"]`);
    const d = await stopDetails(st, { wiki: false }).catch(() => null);
    if (el && el.isConnected) {
      const hrs = d?.hours ? hoursText({ hours: d.hours }, st.date) : '';
      const info = [d?.type, d?.rating ? `★ ${d.rating} (${Number(d.reviews || 0).toLocaleString('ko-KR')})` : '', hrs && `영업 ${hrs}`].filter(Boolean).join(' · ');
      const pics = d?.photo ? [d.photo, ...d.photos.slice(0, 2)] : [];
      el.innerHTML = !pics.length && !info ? '' : String(html`
        ${pics.length ? html`<div class="pr-photos n${pics.length}">${pics.map((u) => html`<img src="${u}" alt="">`)}</div>` : ''}
        ${info || d.address ? html`<div class="pr-meta">${info}${d.address ? html`<span class="pr-muted">${d.address}</span>` : ''}</div>` : ''}`);
    }
    done++; show();
  };
  let next = 0;
  await Promise.all([0, 1, 2].map(async () => { while (next < stops.length) await one(next++); }));
  // 사진이 다 뜬 뒤 인쇄되도록 이미지 로딩을 잠깐 기다린다
  await Promise.all([...root.querySelectorAll('.pr-det img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 5000); }))));
  done = stops.length; show();
}
