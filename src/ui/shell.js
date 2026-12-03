// 앱 틀: PC는 왼쪽 메뉴, 폰은 아래 탭. 화면 폭 900px을 기준으로 바뀐다.
import { html, dday } from './util.js';
import { icon } from './icons.js';
import { APP_NAME, MODE } from '../config.js';
import { store } from '../data/store.js';
import { canInstall } from '../pwa.js';

export const TABS = [
  { key: 'explore', label: '탐색', href: '#/explore', ico: 'explore' },
  { key: 'trips', label: '내 여행', href: '#/trips', ico: 'trips' },
];

// 지금 여행 중인 여행 (오늘이 가는 날~오는 날 사이)
export function ongoingTrip(trips) {
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  return trips.find((t) => t.start_date && t.start_date <= today && today <= (t.end_date || t.start_date)) || null;
}

export async function renderShell({ active, body, wide = false, hideTabBar = false }) {
  const trips = await store.listTrips().catch(() => []);
  const user = await store.auth.getUser();
  // 여행 중이면 '오늘' 탭이 생긴다 (아래 탭·왼쪽 메뉴)
  const now = ongoingTrip(trips);
  const tabs = [...TABS, ...(now ? [{ key: 'today', label: '오늘', href: `#/trip/${now.id}/now`, ico: 'sun' }] : [])];

  const side = html`
    <nav class="side" aria-label="메인 메뉴">
      <a class="side-brand" href="#/trips">${APP_NAME}</a>
      ${[...tabs, { key: 'archive', label: '서류 보관함', href: '#/archive', ico: 'archive' }, { key: 'journal', label: '여행 기록', href: '#/journal', ico: 'journal' }].map((t) => html`
        <a class="side-link" href="${t.href}" ${t.key === active ? html`aria-current="page"` : ''}>${icon(t.ico, 20, t.key === active ? 2 : 1.8)}${t.label}</a>`)}
      <div class="side-label">여행 목록</div>
      ${trips.map((t) => {
        const d = dday(t.start_date);
        return html`<a class="side-link side-trip" href="#/trip/${t.id}">${t.title}${d ? html`<span class="badge-amber">${d}</span>` : ''}</a>`;
      })}
      <a class="side-link side-new" href="#/new">${icon('plus', 18, 2)}새 여행 만들기</a>
      <div class="side-foot">
        ${canInstall() ? html`<button class="side-link" type="button" data-action="install">${icon('download')}앱 설치</button>` : ''}
        <a class="side-link" href="#/settings" ${active === 'settings' ? html`aria-current="page"` : ''}>${icon('settings')}${user?.name || '설정'}${MODE === 'local' ? html`<span class="chip-mode">이 기기만</span>` : ''}</a>
      </div>
    </nav>`;

  const tabbar = hideTabBar ? '' : html`
    <nav class="tabbar" aria-label="메인 메뉴">
      ${[...tabs, { key: 'settings', label: '설정', href: '#/settings', ico: 'settings' }].map((t) => html`
        <a href="${t.href}" ${t.key === active || (t.key === 'settings' && ['archive', 'journal'].includes(active)) ? html`aria-current="page"` : ''}>${icon(t.ico, 24, t.key === active ? 2 : 1.8)}<span>${t.label}</span></a>`)}
    </nav>`;

  return html`
    <div class="shell ${hideTabBar ? 'no-tabbar' : ''}">
      ${side}
      <main id="main" class="main ${wide ? 'main-wide' : ''}" tabindex="-1">${body}</main>
      ${tabbar}
    </div>`;
}
