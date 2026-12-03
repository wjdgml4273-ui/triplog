// 새 여행: 어디로 · 언제 · 몇 명, 세 가지만 묻고 바로 여행을 만든다
import { html, toast, addDays } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { catalog, store, createTripFromPlan } from '../data/store.js';
import { go } from '../router.js';

const QUICK = ['오사카', '다낭', '도쿄', '후쿠오카', '나트랑', '방콕', '푸꾸옥', '세부', '발리', '괌'];

export default async function newTrip({ query }) {
  const pre = query.get('dest') ? await catalog.getDestination(query.get('dest')).catch(() => null) : null;

  const body = html`
    <div class="page page-narrow new-trip">
      <a class="crumb" href="#/trips">${icon('back', 16, 2)}내 여행</a>
      <h1 class="display-sm" style="margin-top:0">새 여행</h1>
      <form id="nt-form">
        <section class="card nt-step">
          <h2 class="h3"><span class="nt-n">1</span>어디로 가요?</h2>
          <div id="nt-picked" ${pre ? '' : 'hidden'}>
            <div class="nt-chosen"><b id="nt-name">${pre?.name || ''}</b><span class="muted small" id="nt-sub">${pre?.region || ''}</span><button type="button" class="link-btn" id="nt-change">바꾸기</button></div>
          </div>
          <div id="nt-find" ${pre ? 'hidden' : ''}>
            <div class="search">${icon('search', 20)}<input id="nt-q" placeholder="도시 이름 (예: 다낭, 오사카, 파리)" autocomplete="off" enterkeyhint="search"></div>
            <ul class="result-list" id="nt-res"></ul>
            <div class="chip-list nt-quick">${QUICK.map((q) => html`<button type="button" class="chip js-q">${q}</button>`)}</div>
          </div>
        </section>
        <section class="card nt-step">
          <h2 class="h3"><span class="nt-n">2</span>언제 가요?</h2>
          <div class="grid-form">
            <label class="field"><span class="field-label">가는 날</span><input class="input input-sm" type="date" name="start"></label>
            <label class="field"><span class="field-label">오는 날</span><input class="input input-sm" type="date" name="end"></label>
          </div>
          <p class="hint" id="nt-nights">아직 모르면 비워 두세요. 나중에 날씨·연휴·항공권 가격을 비교해서 정할 수 있어요.</p>
        </section>
        <section class="card nt-step">
          <h2 class="h3"><span class="nt-n">3</span>몇 명이 가요?</h2>
          <div class="stepper"><button type="button" class="icon-btn" id="nt-minus" aria-label="한 명 빼기">−</button><b id="nt-people">2</b><span>명</span><button type="button" class="icon-btn" id="nt-plus" aria-label="한 명 더하기">+</button></div>
        </section>
        <button class="btn btn-primary btn-block" type="submit" id="nt-go">여행 만들기</button>
      </form>
    </div>`;

  return {
    title: '새 여행',
    active: 'trips',
    body,
    mount(root) {
      let dest = pre;
      let people = 2;
      const $ = (s) => root.querySelector(s);
      const pick = (d) => {
        dest = d;
        $('#nt-name').textContent = d.name;
        $('#nt-sub').textContent = [d.region, d.name_en !== d.name ? d.name_en : ''].filter(Boolean).join(' · ');
        $('#nt-picked').hidden = false;
        $('#nt-find').hidden = true;
      };
      $('#nt-change').addEventListener('click', () => { $('#nt-picked').hidden = true; $('#nt-find').hidden = false; $('#nt-q').focus(); });

      let seq = 0, timer = null;
      const search = async (v) => {
        const my = ++seq;
        const res = $('#nt-res');
        if (!v) { res.innerHTML = ''; return; }
        res.innerHTML = '<li class="empty">찾는 중…</li>';
        const ds = await catalog.searchDestinations(v).catch(() => []);
        const cs = await catalog.searchCities(v).catch(() => []);
        if (my !== seq) return;
        const list = [...ds, ...cs.filter((c) => !ds.some((d) => d.name === c.name))].slice(0, 8);
        res.innerHTML = String(list.length ? html`${list.map((d, i) => html`<li><button type="button" data-i="${i}"><b>${d.name}</b><span class="muted small">${d.region || ''}${d.name_en && d.name_en !== d.name ? ` · ${d.name_en}` : ''}</span></button></li>`)}`
          : html`<li class="empty">“${v}”을(를) 찾지 못했어요. 다른 이름으로 찾아보세요.</li>`);
        res.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', () => pick(list[Number(b.dataset.i)])));
        if (list.length === 1) pick(list[0]);
      };
      $('#nt-q').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => search(e.target.value.trim()), 300); });
      root.querySelectorAll('.js-q').forEach((b) => b.addEventListener('click', () => { $('#nt-q').value = b.textContent; search(b.textContent); }));

      const form = $('#nt-form');
      const nightsOf = () => {
        const s = form.start.value, e = form.end.value;
        return s && e && e > s ? Math.round((new Date(e) - new Date(s)) / 864e5) : null;
      };
      const showNights = () => {
        const n = nightsOf();
        if (form.start.value && !form.end.value) form.end.min = form.start.value;
        $('#nt-nights').textContent = n ? `${n}박 ${n + 1}일` : form.start.value && form.end.value ? '오는 날이 가는 날보다 뒤여야 해요.' : '아직 모르면 비워 두세요. 나중에 날씨·연휴·항공권 가격을 비교해서 정할 수 있어요.';
      };
      form.start.addEventListener('change', () => { if (form.start.value && !form.end.value) form.end.value = addDays(form.start.value, 3); showNights(); });
      form.end.addEventListener('change', showNights);
      const setP = (n) => { people = Math.min(20, Math.max(1, n)); $('#nt-people').textContent = people; };
      $('#nt-minus').addEventListener('click', () => setP(people - 1));
      $('#nt-plus').addEventListener('click', () => setP(people + 1));

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!dest) { toast('어디로 갈지 먼저 골라 주세요'); $('#nt-q').focus(); return; }
        const n = nightsOf();
        if (form.start.value && form.end.value && !n) return toast('오는 날이 가는 날보다 뒤여야 해요');
        const btn = $('#nt-go');
        btn.disabled = true; btn.textContent = '만드는 중…';
        try {
          const trip = await createTripFromPlan(dest.id, { nights: n || 3, startDate: n ? form.start.value : null, good: dest.good });
          await store.updateTrip(trip.id, { travelers: people, ...(n ? { status: 'plan' } : {}) });
          toast(n ? '여행을 만들었어요. 이제 항공권을 찾아봐요.' : '여행을 만들었어요. 먼저 언제 갈지 정해요.');
          go(`/trip/${trip.id}`);
        } catch (err) {
          toast(err.message);
          btn.disabled = false; btn.textContent = '여행 만들기';
        }
      });
    },
  };
}
