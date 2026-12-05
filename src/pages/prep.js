// 5 준비: D-day 할 일 · 준비물 · 입국·비상 정보 · 예약 서류
import { isGuestTrip } from '../data/store.js';
import { tripNav } from '../ui/trip-nav.js';
import { html, addDays, fmtMD, dday, parseDate, toast } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, tripDest } from '../data/store.js';
import { TODO_TEMPLATE, PACK_TEMPLATE, EMERGENCY_NUMBERS, CONSULAR_CALL } from '../data/templates.js';
import { countrySafety, ALARM } from '../data/country-info.js';
import { docsSection, mountDocs } from './archive.js';
import { go } from '../router.js';

const TABS = [
  { key: 'todo', label: '할 일' },
  { key: 'pack', label: '준비물' },
  { key: 'docs', label: '예약 서류' },
  { key: 'info', label: '입국·비상' },
];

export default async function prep({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  const tab = TABS.some((t) => t.key === query.get('tab')) ? query.get('tab') : 'todo';
  let tasks = await store.list('tasks', trip.id);
  // 숙소는 정한 숙소에서 그때그때 (밤마다 다른 숙소면 날짜별로) — 저장해 둔 글이 아니라
  const allStays = await store.list('stays', trip.id).catch(() => []);
  const { stayPlan, stayNights } = await import('../data/stays.js');
  const nightsN = Math.max(1, trip.nights ?? 1);
  const stayRows = stayPlan(allStays, nightsN).picked.map((x) => ({ s: x, r: stayNights(x, nightsN) }));

  // 처음 열면 기본 목록을 넣어 준다 (이미 있는 항목 이름은 건너뜀)
  if (!trip.prep_seeded && !isGuestTrip(trip)) {
    const names = new Set(tasks.map((t) => t.content));
    let n = tasks.length;
    // 한 번에 넣기 (한 줄씩 넣으면 40번 왕복이라 느리다)
    const rows = [];
    for (const [off, content] of TODO_TEMPLATE) if (!names.has(content)) rows.push({ trip_id: trip.id, content, due_offset: off, done: false, is_packing: false, sort: n++ });
    for (const [cat, list] of PACK_TEMPLATE) for (const item of list) {
      const content = `${cat} · ${item}`;
      if (!names.has(content)) rows.push({ trip_id: trip.id, content, due_offset: null, done: false, is_packing: true, sort: n++ });
    }
    await store.insertMany('tasks', rows);
    await import('../data/bookings.js').then((m) => m.syncTasksFromBookings(trip.id)).catch(() => {});
    await store.updateTrip(trip.id, { prep_seeded: true });
    tasks = await store.list('tasks', trip.id);
  }

  // 여행에 맞춰 할 일·준비물 더하기 (바다·더운 곳·추운 때·저가항공, 공항 도착 시각, 바우처 자동 완료)
  const smart = isGuestTrip(trip) ? null : await import('../data/prep-smart.js').then((m) => m.smartPrep(trip, dest)).catch(() => null);
  if (smart?.changed) tasks = await store.list('tasks', trip.id);
  const why = smart ? [smart.conditions.beach && '바다', smart.conditions.hot && '더운 곳', smart.conditions.cold && '추운 날씨', smart.conditions.lcc && '저가항공'].filter(Boolean) : [];

  const todos = tasks.filter((t) => !t.is_packing).sort((a, b) => (a.due_offset ?? 0) - (b.due_offset ?? 0) || a.sort - b.sort);
  const packs = tasks.filter((t) => t.is_packing).sort((a, b) => a.sort - b.sort);
  const today = new Date(new Date().toDateString());
  const dueDate = (t) => (trip.start_date && t.due_offset != null ? addDays(trip.start_date, t.due_offset) : null);

  const todoTab = () => html`
    <section class="card">
      <div class="row-between"><h2 class="h3" style="margin:0">출발 전 할 일</h2><span class="small muted">${todos.filter((t) => t.done).length} / ${todos.length} 완료</span></div>
      ${trip.start_date ? html`<p class="hint">할 일 날짜·비행기·예약을 <button type="button" class="link-btn" id="to-cal">휴대폰 캘린더에 넣으면</button> 그날 알림이 와요. 할 일을 바꿨으면 한 번 더 넣으세요.</p>` : html`<p class="hint">출발일을 정하면 할 일마다 날짜가 붙어요. <a href="#/trip/${trip.id}/timing">날짜 정하기</a></p>`}
      ${(() => {
        // 언제 할지로 묶기: 놓친 것 → 2주 안 → 나중에 → 끝낸 것(접기)
        const soonEnd = new Date(today.getTime() + 14 * 864e5);
        const g = { late: [], soon: [], later: [], done: [] };
        for (const t of todos) {
          const d = dueDate(t);
          if (t.done) g.done.push(t);
          else if (d && parseDate(d) < today) g.late.push(t);
          else if (!d || parseDate(d) <= soonEnd) g.soon.push(t);
          else g.later.push(t);
        }
        const row = (t) => {
          const d = dueDate(t);
          const late = d && !t.done && parseDate(d) < today;
          return html`
            <li class="${t.done ? 'is-done' : ''}" data-id="${t.id}">
              <label><input type="checkbox" class="js-done" ${t.done ? 'checked' : ''}><span>${t.content}</span></label>
              <span class="due ${late ? 'late' : ''}">${d ? `${fmtMD(d)}${late ? ' · 지남' : ''}` : t.due_offset != null ? `D${t.due_offset}` : ''}</span>
              <button type="button" class="icon-btn icon-btn-sm js-del" aria-label="${t.content} 지우기">${icon('close', 16)}</button>
            </li>`;
        };
        const block = (title, list, cls = '') => (list.length ? html`<h3 class="todo-group ${cls}">${title} <span>${list.length}</span></h3><ul class="check-list">${list.map(row)}</ul>` : '');
        return html`
          ${block('놓친 일', g.late, 'is-late')}
          ${block('지금 할 일 (2주 안)', g.soon)}
          ${block('나중에', g.later)}
          ${g.done.length ? html`<details class="todo-done"><summary>끝낸 일 ${g.done.length}개</summary><ul class="check-list">${g.done.map(row)}</ul></details>` : ''}`;
      })()}
      <form class="inline-form js-add" data-packing="0">
        <label class="field" style="flex:1;min-width:200px"><span class="field-label">할 일 추가</span><input class="input input-sm" name="content" required placeholder="예: 공항 주차 예약"></label>
        <label class="field" style="width:110px"><span class="field-label">출발 며칠 전</span><input class="input input-sm" name="off" type="number" min="0" max="365" value="7"></label>
        <button class="btn btn-small" type="submit">${icon('plus', 18, 2)}추가</button>
      </form>
    </section>`;

  const packTab = () => {
    const groups = new Map();
    for (const t of packs) {
      const [cat, ...rest] = t.content.split(' · ');
      const g = rest.length ? cat : '기타';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ ...t, label: rest.length ? rest.join(' · ') : t.content });
    }
    return html`
      <section class="card">
        <div class="row-between"><h2 class="h3" style="margin:0">준비물</h2><span class="small muted">${packs.filter((t) => t.done).length} / ${packs.length} 챙김</span></div>
        ${why.length ? html`<p class="hint" style="margin:4px 0 0">이번 여행(${why.join('·')})에 맞춰 필요한 것을 더 넣었어요. 필요 없는 건 지우면 다시 안 생겨요.</p>` : ''}
        <div class="pack-groups">
          ${[...groups].map(([g, list]) => html`
            <div class="pack-group">
              <h3 class="small muted">${g}</h3>
              <ul class="check-list">
                ${list.map((t) => html`
                  <li class="${t.done ? 'is-done' : ''}" data-id="${t.id}">
                    <label><input type="checkbox" class="js-done" ${t.done ? 'checked' : ''}><span>${t.label}</span></label>
                    <span></span>
                    <button type="button" class="icon-btn icon-btn-sm js-del" aria-label="${t.label} 지우기">${icon('close', 16)}</button>
                  </li>`)}
              </ul>
            </div>`)}
        </div>
        <form class="inline-form js-add" data-packing="1">
          <label class="field" style="width:130px"><span class="field-label">분류</span><input class="input input-sm" name="cat" list="pack-cats" value="옷·물건"></label>
          <datalist id="pack-cats">${PACK_TEMPLATE.map(([c]) => html`<option value="${c}"></option>`)}</datalist>
          <label class="field" style="flex:1;min-width:180px"><span class="field-label">준비물 추가</span><input class="input input-sm" name="content" required placeholder="예: 아기 수영 기저귀"></label>
          <button class="btn btn-small" type="submit">${icon('plus', 18, 2)}추가</button>
        </form>
        <p class="hint">체크한 상태는 이 여행에만 저장돼요. 다녀온 뒤 [다녀온 후 > 다음 여행에]에서 이 목록을 새 여행에 그대로 복사할 수 있어요.</p>
      </section>`;
  };

  const em = trip.emergency || {};
  // 예전에 첫 숙소 이름이 자동으로 저장된 경우(예: 노보텔 …)는 지운다 — 이제 위 목록이 자동
  // 예전 자동 글은 '숙소 이름 · 주소(쉼표 있는)' 모양 — 지운 숙소여도 알아본다
  const staysText = (t) => (!t ? '' : allStays.some((x) => x.name && String(t).startsWith(x.name)) || /^[^·]+ · [^·]*,/.test(t) ? '' : t);
  const nums = EMERGENCY_NUMBERS[dest.country] || null;
  const infoTab = () => html`
    <section class="card">
      <h2 class="h3">입국 요건</h2>
      <div id="entry"><p class="muted">외교부 정보를 불러오는 중…</p></div>
      <ul class="info-list">
        <li>여권 유효기간: 입국일 기준 <b>6개월 이상</b> 남아 있어야 하는 나라가 많아요.${trip.start_date ? ` (이번 여행 기준 ${fmtMD(addDays(trip.start_date, 183))} 이후 만료면 안전)` : ''}</li>
        <li><a href="https://www.0404.go.kr/dev/country.mofa" target="_blank" rel="noopener">외교부 해외안전여행 국가별 정보</a>에서 최신 내용을 한 번 더 확인하세요.</li>
      </ul>
    </section>
    <section class="card emergency">
      <h2 class="h3">비상 정보 카드</h2>
      <dl class="kv">
        <div><dt>${CONSULAR_CALL[0]}</dt><dd><a href="tel:${CONSULAR_CALL[1].replace(/[^+\d]/g, '')}">${CONSULAR_CALL[1]}</a></dd></div>
        ${nums ? nums.map(([l, n]) => html`<div><dt>현지 ${l}</dt><dd><a href="tel:${n}">${n}</a></dd></div>`) : html`<div><dt>현지 긴급번호</dt><dd><a href="https://www.0404.go.kr/dev/country.mofa" target="_blank" rel="noopener">외교부에서 확인</a></dd></div>`}
      </dl>
      <form id="em-form" class="grid-form grid-form-wide">
        <div class="span-all em-stays">
          <span class="field-label">숙소 (정한 숙소가 바뀌면 여기도 자동으로 바뀌어요)</span>
          ${stayRows.length ? html`<ul>${stayRows.map(({ s: x, r }) => html`<li><span class="muted small">${trip.start_date ? `${fmtMD(addDays(trip.start_date, r.from - 1))} ~ ${fmtMD(addDays(trip.start_date, r.to))}` : `${r.from}~${r.to}박째`}</span> <b data-tr="name">${x.name}</b>${x.location ? html`<div class="small muted">${x.location}</div>` : ''}</li>`)}</ul>`
            : html`<p class="small muted" style="margin:4px 0 0">아직 정한 숙소가 없어요. [항공·숙소 > 숙소]에서 정하면 여기 나와요.</p>`}
        </div>
        <label class="field span-all"><span class="field-label">추가 메모 (선택 · 숙소가 바뀌어도 그대로 남는 글이에요. 위 숙소 목록은 자동)</span><input class="input input-sm" name="stay" value="${staysText(em.stay)}" placeholder="예: 빈홀리데이즈 +84 297 …"></label>
        <input type="hidden" name="stayTel" value="${em.stayTel || ''}">
        <label class="field"><span class="field-label">보험사 긴급 번호</span><input class="input input-sm" name="ins" value="${em.ins || ''}" inputmode="tel"></label>
        <label class="field span-all"><span class="field-label">메모 (혈액형·복용 약·알레르기 등 가족 비상 메모)</span><input class="input input-sm" name="memo" value="${em.memo || ''}"></label>
        <div class="span-all"><button class="btn btn-primary btn-small" type="submit">저장</button></div>
      </form>
      <p class="hint">이 정보와 예약 서류는 한 번 열면 인터넷이 없어도 보여요. 여권 사본은 [예약 서류]에 올려 두세요.</p>
    </section>`;

  const d = dday(trip.start_date);
  const body = html`
    <div class="page page-wide-cards">
      ${tripNav(trip, 'prep')}
      <h1 class="display-sm" style="margin-top:0">준비 ${d ? html`<span class="badge-amber" style="font-size:16px;vertical-align:middle">${d}</span>` : ''}</h1>
      <nav class="tabs" aria-label="준비 항목">
        ${TABS.map((t) => html`<a class="tab" href="#/trip/${trip.id}/prep?tab=${t.key}" ${t.key === tab ? html`aria-current="page"` : ''}>${t.label}</a>`)}
      </nav>
      <div class="tab-body">
        ${tab === 'todo' ? todoTab() : tab === 'pack' ? packTab() : tab === 'docs' ? html`<div id="docs-slot">${docsSection(trip)}</div>` : infoTab()}
      </div>
    </div>`;

  return {
    title: '준비',
    active: 'trips',
    keepScroll: query.has('k'),
    body,
    mount(root) {
      const reload = () => go(`/trip/${trip.id}/prep?${new URLSearchParams({ tab, k: Date.now() })}`, { replace: true });
      root.querySelectorAll('.check-list li').forEach((li) => {
        li.querySelector('.js-done')?.addEventListener('change', async (e) => {
          li.classList.toggle('is-done', e.target.checked);
          store.patch('tasks', li.dataset.id, { done: e.target.checked }).catch((err) => toast(err.message));
        });
        li.querySelector('.js-del')?.addEventListener('click', async () => {
          if (!confirm('이 항목을 지울까요?')) return;
          li.remove();
          store.remove('tasks', li.dataset.id).catch((err) => toast(err.message));
        });
      });
      root.querySelectorAll('.js-add').forEach((form) => form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = new FormData(form);
        const packing = form.dataset.packing === '1';
        const content = packing ? `${(f.get('cat') || '기타').trim()} · ${f.get('content').trim()}` : f.get('content').trim();
        await store.insert('tasks', { trip_id: trip.id, content, due_offset: packing ? null : -Math.abs(Number(f.get('off') || 0)), done: false, is_packing: packing, sort: tasks.length });
        reload();
      }));
      root.querySelector('#to-cal')?.addEventListener('click', async () => {
        const { openCalendar } = await import('../data/calendar.js');
        await openCalendar(trip);
      });
      root.querySelector('#em-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        const cur = (await store.getTrip(trip.id))?.emergency || {};
        await store.updateTrip(trip.id, { emergency: { ...Object.fromEntries(Object.entries(cur).filter(([k]) => k.startsWith('_'))), ...f } });
        toast('비상 정보를 저장했어요');
      });
      const entry = root.querySelector('#entry');
      if (entry) countrySafety(dest.country).then((s) => {
        const a = s.alarm ? ALARM[s.alarm.level] || ALARM[0] : null;
        entry.innerHTML = String(html`
          ${s.visa ? html`<p style="margin:0"><b>${s.visa.visaFree === true ? '무비자 입국' : s.visa.visaFree === false ? '비자 필요' : '입국'}</b> ${s.visa.text || ''}</p>${s.visa.remark ? html`<p class="small muted">${s.visa.remark}</p>` : ''}` : ''}
          ${a ? html`<div class="alarm ${a.cls}"><b>${a.label}</b></div>` : ''}`);
      }).catch((err) => {
        entry.innerHTML = String(html`<p class="muted small">외교부 정보를 불러오지 못했어요 (${err.message}). 공공데이터포털 활용신청 직후라면 길게는 1시간쯤 뒤에 나와요.</p>`);
      });
      if (tab === 'docs') mountDocs(root.querySelector('#docs-slot'), trip);
    },
  };
}
