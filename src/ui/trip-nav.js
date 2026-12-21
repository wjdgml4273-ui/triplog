// 여행 안 어디서나 같은 메뉴: 일정 · 항공·숙소 · 예산·경비 · 준비 · (여행 중이면) 오늘 · 기록
// 어디에 뭐가 있는지 찾지 않아도 되게 — 모든 여행 화면 맨 위에 같은 줄
import { isGuestTrip } from '../data/store.js';
import { html, localToday, addDays } from './util.js';
import { icon } from './icons.js';

export function tripPhase(trip) {
  if (!trip.start_date) return 'before';
  const today = localToday();
  const end = trip.end_date || addDays(trip.start_date, trip.nights ?? 0);
  return today < trip.start_date ? 'before' : today <= end ? 'during' : 'after';
}

export function tripNav(trip, active) {
  const id = trip.id;
  const phase = tripPhase(trip);
  const items = [
    { key: 'home', label: '일정', href: `#/trip/${id}`, ico: 'map' },
    { key: 'book', label: '항공·숙소', href: `#/trip/${id}/plan?tab=flight`, ico: 'plane' },
    { key: 'money', label: '예산·경비', href: `#/trip/${id}/money`, ico: 'wallet' },
    { key: 'prep', label: '준비', href: `#/trip/${id}/prep`, ico: 'check' },
    ...(phase === 'during' ? [{ key: 'today', label: '오늘', href: `#/trip/${id}/now`, ico: 'sun' }] : []),
    { key: 'after', label: '기록', href: `#/trip/${id}/after`, ico: 'journal' },
  ].filter((x) => !globalThis.__shareTrip || ['home', 'book'].includes(x.key)); // 보기 전용 링크: 일정·항공·숙소만
  return html`
    <div class="trip-nav-wrap">
      <a class="crumb tn-crumb" ${globalThis.__shareTrip && active === 'home' ? 'hidden' : ''} href="${active === 'home' ? '#/trips' : `#/trip/${id}`}">${icon('back', 16, 2)}${active === 'home' ? '내 여행' : trip.title}</a>
      ${globalThis.__shareTrip ? html`<p class="guest-note">${icon('people', 16)} 공유 링크로 보는 중이에요 · <b>보기 전용</b></p>`
        : isGuestTrip(trip) ? html`<p class="guest-note">${icon('people', 16)} 가족이 공유한 여행이에요 · <b>보기 전용</b> (경비·기록은 내 것으로 적을 수 있어요)</p>` : ''}
      <nav class="trip-nav" aria-label="여행 메뉴">
        ${items.map((x) => html`<a href="${x.href}" ${x.key === active ? html`aria-current="page"` : ''}>${icon(x.ico, 18, x.key === active ? 2.2 : 1.8)}<span>${x.label}</span></a>`)}
      </nav>
    </div>`;
}
