// 내 여행 목록
import { isGuestTrip } from '../data/store.js';
import { html, dday, tripRange, tripRangeShort } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { TRIP_STATUS } from '../config.js';
import { store, catalog, tripDest } from '../data/store.js';

export default async function trips({ user }) {
  const list = await store.listTrips();
  const dests = await Promise.all(list.map((t) => tripDest(t)));

  const body = html`
    <div class="page page-narrow">
      <div class="page-head">
        <div>
          <div class="muted">${user.name}님의</div>
          <h1 class="h1">내 여행</h1>
        </div>
        <a class="btn btn-small btn-primary" href="#/new">${icon('plus', 18, 2)}새 여행</a>
      </div>
      ${list.length ? html`
        <ul class="trip-list">
          ${list.map((t, i) => {
            const d = dday(t.start_date);
            return html`
              <li><a class="trip-card" href="#/trip/${t.id}">
                <span class="trip-code">${t.airport || dests[i]?.airport || '✈'}</span>
                <span class="trip-body">
                  <b>${t.title}${isGuestTrip(t) ? html`<span class="shared-tag">공유받음</span>` : t.visibility === 'family' ? html`<span class="shared-tag">가족 공유</span>` : ''}</b>
                  <span class="muted small">${tripRangeShort(t)}</span>
                </span>
                <span class="trip-meta">
                  ${d ? html`<span class="badge-amber">${d}</span>` : ''}
                  <span class="status">${TRIP_STATUS[t.status] || t.status}</span>
                </span>
              </a></li>`;
          })}
        </ul>` : html`
        <div class="card empty-card">
          <b>아직 여행이 없어요</b>
          <p class="muted">어디로·언제·몇 명만 정하면 바로 시작해요.</p>
          <ol class="how-steps">
            <li><b>여행 만들기</b> 어디로·언제·몇 명</li>
            <li><b>가고 싶은 곳 찜</b> ♥만 누르면 동선대로 일정을 짜 줘요</li>
            <li><b>항공·숙소</b> 예약 확인 메일을 붙여 넣으면 자동으로 채워져요</li>
            <li><b>여행 중</b> 앱을 열면 오늘 갈 곳·길찾기가 바로</li>
          </ol>
          <a class="btn btn-primary" href="#/new">새 여행 만들기</a>
        </div>`}
      ${/iP(hone|ad|od)/.test(navigator.userAgent) && !navigator.standalone && !localStorage.getItem('triplog:ios-tip') ? html`
        <div class="card ios-tip" id="ios-tip">
          <span>📲 사파리 아래 <b>공유 버튼 → 홈 화면에 추가</b>를 누르면 앱처럼 써요.</span>
          <button type="button" class="icon-btn icon-btn-sm" id="ios-tip-x" aria-label="닫기">${icon('close', 16)}</button>
        </div>` : ''}
      <div class="link-row trips-more">
        <a class="btn btn-small" href="#/archive">${icon('archive', 18)}서류 보관함</a>
        <a class="btn btn-small" href="#/journal">${icon('journal', 18)}여행 기록</a>
      </div>
    </div>`;

  return {
    title: '내 여행', active: 'trips', body,
    mount(root) {
      root.querySelector('#ios-tip-x')?.addEventListener('click', () => { localStorage.setItem('triplog:ios-tip', '1'); root.querySelector('#ios-tip')?.remove(); });
    },
  };
}
