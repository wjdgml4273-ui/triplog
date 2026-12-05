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
          <a class="btn btn-primary" href="#/new">새 여행 만들기</a>
        </div>`}
      <div class="link-row trips-more">
        <a class="btn btn-small" href="#/archive">${icon('archive', 18)}서류 보관함</a>
        <a class="btn btn-small" href="#/journal">${icon('journal', 18)}여행 기록</a>
      </div>
    </div>`;

  return { title: '내 여행', active: 'trips', body };
}
