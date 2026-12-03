// 일정 붙여넣기: 채팅·메모·표에 적힌 일정을 붙여 넣으면 → 날짜별로 나누고 → 구글 지도에서 장소를 찾아 →
// 미리보기에서 확인 → [이대로 넣기] 한 번으로 여러 날 일정을 채운다.
// 원칙: 미리보기 전에는 아무것도 저장하지 않는다. 장소는 여행지 근처 결과 중에서 고르고, 사람이 바꿀 수 있다.
import { html, fmtShort, addDays, toast } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, tripDest, buildDay, stamp } from '../data/store.js';
import { hasMapsKey } from '../ui/gmap.js';
import { findPlaces } from '../data/places.js';
import { parseItinerary, CATS } from '../data/itinerary-import.js';
import { go } from '../router.js';

const EXAMPLE = `1일째 (2/12)
12:00 숙소 Novotel Phu Quoc Resort - 짐 맡기고 점심
18:30 식사 Sonasea Night Market - 걸어서 5분
2일째
08:00 관광 Hon Thom Departure Terminal - 호핑+케이블카 투어`;

export default async function importPage({ params }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  const items = await store.getItinerary(trip.id);
  const dayCount = Math.max(1, trip.nights != null ? trip.nights + 1 : 1);
  const keyOk = hasMapsKey();
  const dayLabel = (d) => `${d}일째${trip.start_date ? ` · ${fmtShort(addDays(trip.start_date, d - 1))}` : ''}`;

  const body = html`
    <div class="page">
      <a class="crumb" href="#/trip/${trip.id}/edit">${icon('back', 16, 2)}일정 편집</a>
      <h1 class="display-sm" style="margin-top:0">일정 붙여넣기</h1>
      <section class="card">
        <p style="margin-top:0">채팅에서 받은 일정표, 메모, 엑셀에서 복사한 표를 그대로 붙여 넣으세요. 날짜별로 나누고 구글 지도에서 장소 위치까지 찾아 줘요.</p>
        <form id="imp-form">
          <textarea class="input smart-input" name="t" rows="10" placeholder="${EXAMPLE}"></textarea>
          <p class="hint">날짜는 “1일째”, “Day 1”, “2/12” 어떤 모양이든 돼요. 시간이 “오전·점심·저녁”처럼 말로 적혀 있으면 대략의 시각으로 넣고 메모에 남겨요.</p>
          <button class="btn btn-primary btn-small" type="submit">${icon('search', 18)}읽고 장소 찾기</button>
        </form>
        ${keyOk ? '' : html`<p class="small warn">구글 지도 키가 없어 위치는 찾지 못해요. 이름·시간만 들어가요.</p>`}
      </section>
      <div id="imp-res"></div>
    </div>`;

  return {
    title: '일정 붙여넣기',
    active: 'trips',
    body,
    mount(root) {
      const res = root.querySelector('#imp-res');
      let rows = []; // { day, time, cat, name, note, cands: [], pick: index | -1, on: true }

      const render = () => {
        const days = [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b);
        const over = days.filter((d) => d > dayCount);
        const filled = days.filter((d) => items.some((i) => i.day === d && i.kind === 'stop'));
        res.innerHTML = String(html`
          <section class="card">
            <h2 class="h3" style="margin-top:0">미리보기 · ${rows.length}곳</h2>
            ${over.length ? html`<p class="small warn">${over.join(', ')}일째는 여행 기간(${dayCount}일)을 넘어서 빼고 넣어요.</p>` : ''}
            ${days.filter((d) => d <= dayCount).map((d) => html`
              <h3 class="h4" style="margin:16px 0 6px">${dayLabel(d)}</h3>
              <ol class="imp-list">
                ${rows.map((r, i) => (r.day !== d ? '' : html`
                  <li class="imp-row" data-i="${i}">
                    <input type="checkbox" class="js-on" ${r.on ? 'checked' : ''} aria-label="${r.name} 넣기">
                    <input class="input input-sm js-time" type="time" value="${r.time || ''}">
                    <select class="input input-sm js-cat">${CATS.map((c) => html`<option ${c === r.cat ? 'selected' : ''}>${c}</option>`)}</select>
                    <div class="imp-main">
                      <b>${r.name}</b>
                      ${r.note ? html`<div class="stop-note">${r.note}</div>` : ''}
                      ${r.searching ? html`<div class="muted small">장소 찾는 중…</div>`
                        : html`<select class="input input-sm js-pick">
                            ${r.cands.map((p, k) => html`<option value="${k}" ${k === r.pick ? 'selected' : ''}>📍 ${p.name}${p.km != null ? ` · 여행지에서 ${p.km}km` : ''}${p.reviews ? ` · 리뷰 ${p.reviews}` : ''}</option>`)}
                            <option value="-1" ${r.pick === -1 ? 'selected' : ''}>${r.cands.length ? '위치 없이 이름만 넣기' : '찾지 못함 · 이름만 넣기'}</option>
                          </select>
                          ${r.pick >= 0 && r.cands[r.pick]?.address ? html`<div class="muted small">${r.cands[r.pick].address}</div>` : ''}`}
                    </div>
                  </li>`))}
              </ol>`)}
            <fieldset style="border:0;padding:0;margin:16px 0 8px">
              <label class="small"><input type="radio" name="mode" value="replace" checked> 이 날짜들(${days.filter((d) => d <= dayCount).map((d) => `${d}일째`).join(', ')}) 일정을 새로 바꾸기</label><br>
              <label class="small"><input type="radio" name="mode" value="add"> 기존 일정에 더하기</label>
              ${filled.length ? html`<p class="small warn" style="margin:6px 0 0">${filled.map((d) => `${d}일째`).join(', ')}에 이미 일정이 있어요. “새로 바꾸기”면 그날 일정은 지워지고 위 내용으로 바뀌어요.</p>` : ''}
            </fieldset>
            <button type="button" class="btn btn-primary btn-small" id="imp-save" ${rows.some((r) => r.searching) ? 'disabled' : ''}>${icon('check', 18, 2)}이대로 넣기</button>
          </section>`);

        res.querySelectorAll('.imp-row').forEach((li) => {
          const r = rows[Number(li.dataset.i)];
          li.querySelector('.js-on').addEventListener('change', (e) => { r.on = e.target.checked; });
          li.querySelector('.js-time').addEventListener('change', (e) => { r.time = e.target.value || null; });
          li.querySelector('.js-cat').addEventListener('change', (e) => { r.cat = e.target.value; });
          li.querySelector('.js-pick')?.addEventListener('change', (e) => { r.pick = Number(e.target.value); render(); });
        });
        res.querySelector('#imp-save')?.addEventListener('click', save);
      };

      async function save() {
        const mode = res.querySelector('input[name=mode]:checked')?.value || 'replace';
        const chosen = rows.filter((r) => r.on && r.day <= dayCount);
        if (!chosen.length) return toast('넣을 장소를 하나 이상 골라 주세요');
        const btn = res.querySelector('#imp-save');
        btn.disabled = true;
        btn.textContent = '넣는 중…';
        try {
          const user = await store.auth.getUser();
          const now = await store.getItinerary(trip.id);
          const days = [...new Set(chosen.map((r) => r.day))];
          const keep = now.filter((i) => !days.includes(i.day));
          const out = [...keep];
          for (const d of days) {
            const oldDay = now.filter((i) => i.day === d);
            const fresh = chosen.filter((r) => r.day === d).map((r) => {
              const p = r.pick >= 0 ? r.cands[r.pick] : null;
              return {
                kind: 'stop', start_time: r.time || null, category: r.cat, title: p && !/[가-힣]/.test(r.name) ? p.name : r.name,
                note: r.note || null, rain_alt: null, url: p?.url || null, lat: p?.lat ?? null, lng: p?.lng ?? null,
              };
            });
            const base = mode === 'add' ? oldDay.filter((i) => i.kind === 'stop') : [];
            buildDay([...base, ...fresh], oldDay).forEach((x, j) => out.push(stamp({ ...x, id: undefined, trip_id: trip.id, day: d, sort: j }, user?.id)));
          }
          await store.replaceItinerary(trip.id, out);
          toast(`${chosen.length}곳을 ${days.length}일에 나눠 넣었어요`);
          go(`/trip/${trip.id}/edit?day=${Math.min(...days)}`);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = '이대로 넣기';
          toast(`넣지 못했어요: ${err.message}`, 4000);
        }
      }

      root.querySelector('#imp-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = new FormData(e.target).get('t');
        const { stops, skipped } = parseItinerary(text, { startDate: trip.start_date });
        if (!stops.length) {
          res.innerHTML = String(html`<p class="card small warn">일정을 읽지 못했어요. 날짜 줄(예: “1일째”) 다음에 “12:00 장소 이름” 모양으로 적거나, 표를 그대로 붙여 넣어 보세요.</p>`);
          return;
        }
        rows = stops.map((s) => ({ ...s, cands: [], pick: -1, on: true, searching: keyOk }));
        render();
        if (skipped.length) toast(`읽지 못한 줄 ${skipped.length}개는 빼고 보여 줘요`, 3000);
        if (!keyOk) return;
        // 장소 찾기: 3개씩 나눠서 (같은 검색은 기기에 저장돼 다시 요금이 들지 않는다)
        const queue = rows.map((r, i) => i);
        const worker = async () => {
          while (queue.length) {
            const r = rows[queue.shift()];
            try {
              const found = await findPlaces(r.name, dest);
              r.cands = found.slice(0, 4);
              r.pick = r.cands.length ? 0 : -1;
            } catch { r.cands = []; r.pick = -1; }
            r.searching = false;
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        render();
      });
    },
  };
}
