// 6 여행 중: 경비 기록 — 현지 돈으로 적으면 원화로 바꿔 예산과 비교
import { tripNav } from '../ui/trip-nav.js';
import { html, fmtMD, toast, localToday } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store, tripDest, catalog } from '../data/store.js';
import { BUDGET_CATS } from './plan.js';
import { getRates, toKrw, currencyCode } from '../data/fx.js';
import { countryInfo } from '../data/country-info.js';
import { go } from '../router.js';

const won = (n) => (n == null ? '—' : Number(n).toLocaleString('ko-KR'));
const today = () => localToday();

export default async function money({ params, query }) {
  const trip = await store.getTrip(params.id);
  if (!trip) throw new Error('여행을 찾을 수 없어요.');
  const dest = await tripDest(trip);
  const country = await catalog.getCountry(dest.country);
  const info = country ? await countryInfo(country).catch(() => ({})) : {};
  const local = currencyCode(info.currencies?.[0]) || trip.currency || null;
  // 예약 금액을 예산에 먼저 맞춰 두고 (직접 고친 항목은 그대로)
  await import('../data/budget-auto.js').then((m) => m.syncAutoBudget(trip.id)).catch(() => {});
  const [expenses, budgets, fx, bookings] = await Promise.all([
    store.list('expenses', trip.id),
    store.list('budgets', trip.id),
    getRates().catch(() => null),
    store.list('bookings', trip.id).catch(() => []),
  ]);
  const liveB = bookings.filter((b) => b.status !== '취소' && b.price_krw > 0);
  const paidB = liveB.filter((b) => b.status === '결제 완료');
  const unpaidB = liveB.filter((b) => b.status !== '결제 완료');
  const sumOf = (l) => l.reduce((s2, b) => s2 + b.price_krw, 0);
  const rates = fx?.rates;
  const curs = [...new Set([local, 'KRW', 'USD'].filter(Boolean))];
  const spent = (cat) => expenses.filter((e) => !cat || e.category === cat).reduce((s, e) => s + (e.amount_krw || 0), 0);
  const budget = (cat) => budgets.filter((b) => !cat || b.category === cat).reduce((s, b) => s + (b.amount_krw || 0), 0);
  const total = spent(), totalBudget = budget();
  const byDate = [...new Set(expenses.map((e) => e.spent_on))].sort().reverse();
  const people = trip.travelers || 1;

  const body = html`
    <div class="page page-narrow">
      ${tripNav(trip, 'money')}
      <div class="row-between" style="align-items:center">
        <h1 class="display-sm" style="margin:0">예산·경비</h1>
        <a class="btn btn-small" href="#/trip/${trip.id}/plan?tab=budget">${icon('edit', 16)}${totalBudget ? '예산 고치기' : '예산 정하기'}</a>
      </div>
      <p class="hint">${totalBudget ? '여행 중에 쓴 돈을 적으면 예산과 비교해 남은 돈을 알려 줘요.' : '예약한 항공·숙소 금액이 예산에 자동으로 들어가요. [예산 정하기]에서 식비·교통비도 넣어 보세요.'}</p>

      <section class="card">
        <div class="budget-total">
          <div><span class="muted small">쓴 돈</span><b class="num">${won(total)}<small>원</small></b></div>
          <div><span class="muted small">예산 남음</span><b class="num ${totalBudget && total > totalBudget ? 'over' : ''}">${totalBudget ? won(totalBudget - total) : '—'}<small>${totalBudget ? '원' : ''}</small></b></div>
          <div><span class="muted small">1인당</span><b class="num">${won(Math.round(total / people))}<small>원</small></b></div>
        </div>
        ${liveB.length ? html`
          <p class="small book-money">
            예약 ${liveB.length}건 ${won(sumOf(liveB))}원은 예산에 자동으로 들어가 있어요.${paidB.length ? html` 그중 결제 완료 <b>${won(sumOf(paidB))}원</b>은 쓴 돈에도 들어가요.` : ''}
            ${unpaidB.length ? html`<br>아직 안 낸 예약 ${unpaidB.length}건 <b>${won(sumOf(unpaidB))}원</b> (${unpaidB.map((b) => b.title).slice(0, 3).join(', ')}${unpaidB.length > 3 ? ' 등' : ''}). 결제했으면 <a href="#/trip/${trip.id}/plan?tab=book">예약 모음</a>에서 '결제 완료'로 바꾸세요.` : ''}
          </p>` : ''}
        ${totalBudget ? html`
          <ul class="spend-list">
            ${BUDGET_CATS.filter((c) => budget(c) || spent(c)).map((c) => {
              const b = budget(c), s = spent(c);
              const pct = b ? Math.min(100, Math.round((s / b) * 100)) : 100;
              return html`<li><span>${c}</span><span class="meter" role="img" aria-label="${c} 예산 ${won(b)}원 중 ${won(s)}원"><i class="${b && s > b ? 'over' : ''}" style="width:${pct}%"></i></span><span class="num small">${won(s)} / ${b ? won(b) : '예산 없음'}</span></li>`;
            })}
          </ul>` : html`<p class="hint">예산을 넣으면 항목별로 얼마나 썼는지 비교해요. <a href="#/trip/${trip.id}/plan?tab=budget">예산 넣기</a></p>`}
      </section>

      <form id="exp-form" class="card grid-form">
        <h2 class="h3 span-all" style="margin:0">쓴 돈 적기</h2>
        <label class="field"><span class="field-label">금액</span><input class="input input-sm" name="amount" inputmode="decimal" required placeholder="0" autocomplete="off"></label>
        <label class="field"><span class="field-label">통화</span><select class="input input-sm" name="cur">${curs.map((c) => html`<option>${c}</option>`)}</select></label>
        <label class="field"><span class="field-label">항목</span><select class="input input-sm" name="cat">${BUDGET_CATS.filter((c) => c !== '항공' && c !== '숙소').concat(['항공', '숙소']).map((c) => html`<option>${c}</option>`)}</select></label>
        <label class="field"><span class="field-label">날짜</span><input class="input input-sm" type="date" name="date" value="${today()}"></label>
        <label class="field span-all"><span class="field-label">메모</span><input class="input input-sm" name="memo" placeholder="예: 야시장 해산물"></label>
        <div class="span-all row-between" style="align-items:center">
          <span class="small muted" id="conv">${rates && local && local !== 'KRW' ? `1,000원 = ${won(Math.round((rates[local] || 0) * 1000))} ${local}` : ''}${fx?.stale ? ' (인터넷 없음 · 마지막 환율)' : ''}</span>
          <button class="btn btn-primary btn-small" type="submit">${icon('plus', 18, 2)}적기</button>
        </div>
      </form>

      ${byDate.map((d) => html`
        <section class="card">
          <div class="row-between"><h2 class="h3" style="margin:0">${fmtMD(d)}</h2><span class="num small">${won(expenses.filter((e) => e.spent_on === d).reduce((s, e) => s + (e.amount_krw || 0), 0))}원</span></div>
          <ul class="exp-list">
            ${expenses.filter((e) => e.spent_on === d).map((e) => html`
              <li data-id="${e.id}">
                <span class="exp-cat">${e.category}</span>
                <span class="exp-main">${e.memo || ''}<span class="muted small">${e.currency !== 'KRW' ? `${won(e.amount)} ${e.currency}` : ''}</span></span>
                <b class="num">${won(e.amount_krw)}원</b>
                <button type="button" class="icon-btn icon-btn-sm js-del" aria-label="지우기">${icon('close', 16)}</button>
              </li>`)}
          </ul>
        </section>`)}
      <p class="hint">환율: open.er-api.com (하루 한 번 갱신)${fx?.date ? ` · ${new Date(fx.date).toLocaleDateString('ko-KR')} 기준` : ''}. 적을 때의 환율로 원화 금액이 고정돼요.</p>
    </div>`;

  return {
    title: '경비',
    active: 'trips',
    keepScroll: query.has('k'),
    body,
    mount(root) {
      const reload = () => go(`/trip/${trip.id}/money?k=${Date.now()}`, { replace: true });
      const form = root.querySelector('#exp-form');
      const conv = root.querySelector('#conv');
      const showConv = () => {
        const a = Number(String(form.amount.value).replace(/[^\d.]/g, ''));
        const k = a ? toKrw(a, form.cur.value, rates) : null;
        if (a && form.cur.value !== 'KRW') conv.textContent = k != null ? `≈ ${won(k)}원` : '환율을 불러오지 못했어요';
      };
      form.amount.addEventListener('input', showConv);
      form.cur.addEventListener('change', showConv);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const amount = Number(String(form.amount.value).replace(/[^\d.]/g, ''));
        if (!amount) return toast('금액을 넣어 주세요');
        const cur = form.cur.value;
        const krw = toKrw(amount, cur, rates);
        if (krw == null) return toast('환율이 없어요. 원화(KRW)로 적어 주세요.');
        await store.insert('expenses', { trip_id: trip.id, spent_on: form.date.value || today(), category: form.cat.value, amount, currency: cur, amount_krw: krw, memo: form.memo.value.trim() || null });
        toast(`${won(krw)}원 적었어요`);
        reload();
      });
      root.querySelectorAll('.exp-list .js-del').forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('이 기록을 지울까요?')) return;
        await store.remove('expenses', b.closest('li').dataset.id);
        reload();
      }));
    },
  };
}
