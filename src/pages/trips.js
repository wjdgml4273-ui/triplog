// 내 여행 목록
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
        <a class="btn btn-small" href="#/explore">${icon('plus', 18, 2)}새 여행</a>
      </div>
      ${list.length ? html`
        <ul class="trip-list">
          ${list.map((t, i) => {
            const d = dday(t.start_date);
            return html`
              <li><a class="trip-card" href="#/trip/${t.id}">
                <span class="trip-code">${dests[i]?.airport || '—'}</span>
                <span class="trip-body">
                  <b>${t.title}</b>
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
          <p class="muted">나라를 검색하고 여행지를 골라 계획을 시작해 보세요.</p>
          <a class="btn btn-primary" href="#/explore">여행지 찾기</a>
        </div>`}
    </div>`;

  return { title: '내 여행', active: 'trips', body };
}
