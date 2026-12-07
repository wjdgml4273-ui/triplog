// 기록 탭: 여행별 사진·일기 모아 보기
import { html, tripRange, tripRangeShort, dday } from '../ui/util.js';
import { store } from '../data/store.js';
import { listPhotos, photoUrl } from '../data/files.js';
import { TRIP_STATUS } from '../config.js';

export default async function journal() {
  const trips = await store.listTrips();
  const stats = await Promise.all(trips.map(async (t) => {
    const [entries, photos] = await Promise.all([store.list('journal_entries', t.id), listPhotos(t.id)]);
    return { entries: entries.filter((e) => e.body).length, photos, cover: photos.find((p) => p.best) || photos[0] };
  }));
  const body = html`
    <div class="page page-narrow">
      <h1 class="h1">여행 기록</h1>
      <p class="lead">다녀온 여행의 사진과 일기, 요약을 모아 봐요. 나중에 가족 앱으로 넓히면 함께 쓰는 일기가 여기에 생겨요.</p>
      ${trips.length ? html`<ul class="journal-list">
        ${trips.map((t, i) => html`
          <li><a class="journal-card" href="#/trip/${t.id}/after?tab=${stats[i].photos.length || stats[i].entries ? 'summary' : 'diary'}">
            <span class="jc-img" ${stats[i].cover ? html`data-photo="${stats[i].cover.id}"` : ''}><img alt=""></span>
            <span class="jc-body">
              <b>${t.title}</b>
              <span class="muted small">${tripRangeShort(t)}</span>
              <span class="small">${stats[i].photos.length ? `사진 ${stats[i].photos.length}장` : '사진 없음'} · ${stats[i].entries ? `일기 ${stats[i].entries}일` : '일기 없음'}</span>
            </span>
            <span class="status">${dday(t.start_date) || TRIP_STATUS[t.status] || ''}</span>
          </a></li>`)}
      </ul>` : html`<div class="card empty-card"><b>여행이 없어요</b><a class="btn btn-primary btn-small" href="#/explore">여행 만들기</a></div>`}
    </div>`;
  return {
    title: '여행 기록',
    active: 'journal',
    body,
    mount(root) {
      root.querySelectorAll('[data-photo]').forEach(async (el) => {
        const url = await photoUrl(el.dataset.photo);
        if (url) el.querySelector('img').src = url;
      });
    },
  };
}
