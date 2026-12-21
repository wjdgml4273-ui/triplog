import './styles.css';
import { APP_NAME } from './config.js';
import { initStore, store } from './data/store.js';
import { route, match, currentPath, go } from './router.js';
import { renderShell } from './ui/shell.js';
import { html, toast } from './ui/util.js';
import { initPwa, promptInstall } from './pwa.js';

// 화면 목록. 단계별로 M1~M5에서 채워 나간다.
route('/login', () => import('./pages/login.js'));
route('/explore', () => import('./pages/explore.js'));
route('/explore/:code', () => import('./pages/explore.js'));
route('/city/:id', () => import('./pages/city.js'));
route('/trips', () => import('./pages/trips.js'));
route('/new', () => import('./pages/new.js'));
route('/join/:fid', () => import('./pages/join.js'));
route('/trip/:id', () => import('./pages/trip.js'));
route('/trip/:id/timing', () => import('./pages/timing.js'));
route('/trip/:id/plan', () => import('./pages/plan.js'));
route('/trip/:id/edit', () => import('./pages/edit.js'));
route('/trip/:id/auto', () => import('./pages/auto.js'));
route('/trip/:id/import', () => import('./pages/import.js'));
route('/trip/:id/prep', () => import('./pages/prep.js'));
route('/trip/:id/now', () => import('./pages/now.js'));
route('/trip/:id/money', () => import('./pages/money.js'));
route('/trip/:id/phrases', () => import('./pages/phrases.js'));
route('/trip/:id/after', () => import('./pages/after.js'));
route('/trip/:id/print', () => import('./pages/print.js'));
route('/trip/:id/:stage', () => import('./pages/stage.js'));
route('/archive', () => import('./pages/archive.js'));
route('/journal', () => import('./pages/journal.js'));
route('/settings', () => import('./pages/settings.js'));

const app = document.getElementById('app');
// 외국어 장소 이름·설명 자동 번역 ([data-tr] 표시가 붙은 글)
import('./data/translate.js').then((m) => m.watchTranslate(app)).catch(() => {});
let renderSeq = 0;

// silent: 뒤에서 데이터가 바뀌어 같은 화면을 다시 그릴 때 (스크롤 유지, 로딩 표시 없음)
async function render(opts = {}) {
  const silent = opts === true || opts?.silent === true;
  const seq = ++renderSeq;
  const path = currentPath();
  const y = window.scrollY;
  if (!silent) document.documentElement.classList.add('is-loading');
  const user = await store.auth.getUser();
  globalThis.__uid = user?.id || null; // 공유받은 여행 구분용

  // 보기 전용 링크: 그 여행 화면들만
  if (globalThis.__shareTrip) {
    document.documentElement.classList.add('share-mode');
    if (!path.startsWith(`/trip/${globalThis.__shareTrip}`)) return go(`/trip/${globalThis.__shareTrip}`, { replace: true });
  }
  if (!user && path.startsWith('/join/')) sessionStorage.setItem('triplog:next', path); // 초대 링크: 로그인 뒤 다시 여기로
  if (!user && !path.startsWith('/login')) return go('/login', { replace: true });
  // 로그인 전에 가려던 곳(예: 가족 초대 링크)이 있으면 그리로
  if (user && sessionStorage.getItem('triplog:next') && (path === '/' || path.startsWith('/login') || path === '/trips')) {
    const next = sessionStorage.getItem('triplog:next');
    sessionStorage.removeItem('triplog:next');
    return go(next, { replace: true });
  }
  if (user && (path === '/' || path.startsWith('/login'))) return go('/trips', { replace: true });
  // 앱을 처음 열 때 여행 중이면 바로 '오늘' 화면으로 (한 번만)
  if (user && path === '/trips' && !sessionStorage.getItem('triplog:opened')) {
    sessionStorage.setItem('triplog:opened', '1');
    const { ongoingTrip } = await import('./ui/shell.js');
    const now = ongoingTrip(await store.listTrips().catch(() => []));
    if (now) return go(`/trip/${now.id}/now`, { replace: true });
  }

  const m = match(path);
  if (!m) return go('/trips', { replace: true });

  try {
    const mod = await m.load();
    const ctx = { params: m.params, query: m.query, path, user, rerender: render };
    const view = await mod.default(ctx);
    if (seq !== renderSeq) return; // 그 사이 다른 화면으로 이동함

    document.title = view.title ? `${view.title} · ${APP_NAME}` : APP_NAME;
    const out = view.bare ? view.body : await renderShell(view);
    if (seq !== renderSeq) return;
    // 조용히 다시 그릴 때는 사용자가 펼치거나 접어 둔 카드를 그대로 둔다
    const folds = silent ? new Map([...app.querySelectorAll('details.fold')].map((d) => [d.querySelector('summary')?.textContent.trim(), d.open])) : null;
    app.innerHTML = String(out);
    if (folds) app.querySelectorAll('details.fold').forEach((d) => { const k = d.querySelector('summary')?.textContent.trim(); if (folds.has(k)) d.open = folds.get(k); });
    if (silent) window.scrollTo(0, y);
    else if (!view.keepScroll) window.scrollTo(0, 0);
    view.mount?.(app, ctx);
  } catch (err) {
    console.error(err);
    app.innerHTML = String(await renderShell({
      active: '',
      body: html`<div class="page"><h1 class="h1">문제가 생겼어요</h1><p class="lead">${err.message}</p><p><a href="#/trips">내 여행으로</a></p></div>`,
    }));
  } finally {
    if (seq === renderSeq) document.documentElement.classList.remove('is-loading');
  }
}

// 사본으로 먼저 그린 화면을, 서버 값이 다르면 조용히 다시 그린다 (입력 중이면 건드리지 않음)
window.addEventListener('triplog:data-changed', () => {
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  if (document.querySelector('details.menu[open], .meal-pick, #near-panel .near-card, #book-card, #keep-panel')) return;
  render({ silent: true });
});

// 공통 클릭 처리: data-action 버튼
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action="install"]');
  if (btn) {
    const ok = await promptInstall();
    if (ok) toast('설치했어요. 홈 화면에서 열 수 있어요.');
    render();
  }
});

async function start() {
  try {
    await initStore();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="page"><h1 class="h1">연결에 실패했어요</h1><p class="lead">${String(err.message)}</p></div>`;
    return;
  }
  initPwa(() => render());
  store.auth.onChange(() => render());
  window.addEventListener('hashchange', () => render());
  render();
}

start();
