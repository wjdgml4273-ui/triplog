// 보관함: 여행별 예약 서류 (e티켓·바우처·보험·여권 사본). 이 기기에 저장되어 오프라인에서도 열림.
import { html, toast, tripRange, tripRangeShort } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store } from '../data/store.js';
import { DOC_KINDS, listDocs, addDoc, getDocBlob, removeDoc } from '../data/files.js';

const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);

export function docsSection(trip) {
  return html`
    <section class="card docs" data-trip="${trip.id}">
      <div class="row-between"><h2 class="h3" style="margin:0">${trip.title}</h2><span class="small muted">${tripRangeShort(trip)}</span></div>
      <ul class="doc-list"><li class="muted small">불러오는 중…</li></ul>
      <form class="inline-form doc-form">
        <label class="field" style="width:130px"><span class="field-label">종류</span><select class="input input-sm" name="kind">${DOC_KINDS.map((k) => html`<option>${k}</option>`)}</select></label>
        <div class="field" style="flex:1;min-width:200px"><span class="field-label">파일 (PDF·사진, 여러 개 가능)</span>
          <span class="file-pick"><label class="btn btn-small">파일 고르기<input type="file" name="files" accept="application/pdf,image/*" multiple hidden></label><span class="muted small js-fnames">고른 파일 없음</span></span></div>
        <button class="btn btn-primary btn-small" type="submit">${icon('plus', 18, 2)}올리기</button>
      </form>
    </section>`;
}

export async function mountDocs(container, trip) {
  const sec = container.querySelector(`.docs[data-trip="${trip.id}"]`);
  if (!sec) return;
  const ul = sec.querySelector('.doc-list');
  const draw = async () => {
    const docs = await listDocs(trip.id);
    ul.innerHTML = docs.length ? String(html`${DOC_KINDS.flatMap((k) => docs.filter((d) => d.kind === k)).map((d) => html`
      <li data-id="${d.id}">
        <span class="doc-kind">${d.kind}</span>
        <button type="button" class="doc-open">${d.type === 'application/pdf' ? 'PDF' : '사진'} · ${d.title}</button>
        <span class="muted small">${size(d.size)}${d.synced === false ? ' · 아직 계정에 안 올라감' : d.remote ? ' · 다른 기기에서 올림' : ''}</span>
        <button type="button" class="icon-btn icon-btn-sm doc-del" aria-label="${d.title} 지우기">${icon('close', 16)}</button>
      </li>`)}`) : '<li class="muted small">아직 올린 서류가 없어요.</li>';
    ul.querySelectorAll('li[data-id]').forEach((li) => {
      li.querySelector('.doc-open').addEventListener('click', async () => {
        const blob = await getDocBlob(li.dataset.id, docs.find((d) => d.id === li.dataset.id)).catch((err) => { toast(err.message); return null; });
        if (!blob) return toast('파일을 찾지 못했어요');
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      });
      li.querySelector('.doc-del').addEventListener('click', async () => {
        if (!confirm('이 서류를 지울까요?')) return;
        await removeDoc(li.dataset.id);
        draw();
      });
    });
  };
  const fin = sec.querySelector('input[type=file]');
  fin.addEventListener('change', () => {
    const n = fin.files.length;
    sec.querySelector('.js-fnames').textContent = n ? (n === 1 ? fin.files[0].name : `${n}개 골랐어요`) : '고른 파일 없음';
  });
  sec.querySelector('.doc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const files = f.getAll('files').filter((x) => x && x.size);
    if (!files.length) return toast('먼저 파일을 골라 주세요');
    for (const file of files) await addDoc(trip.id, f.get('kind'), file);
    e.target.reset();
    sec.querySelector('.js-fnames').textContent = '고른 파일 없음';
    toast(`${files.length}개를 보관했어요`);
    draw();
  });
  draw();
}

export default async function archive() {
  const trips = await store.listTrips();
  const body = html`
    <div class="page page-narrow">
      <h1 class="h1">서류 보관함</h1>
      <p class="lead">e티켓·숙소 바우처·보험 증서·여권 사본을 여행별로 모아 둬요. 계정에 올라가서 폰·PC 어디서나 보이고, 한 번 연 파일은 인터넷이 없어도 열려요.</p>
      ${trips.length ? trips.map((t) => docsSection(t)) : html`<div class="card empty-card"><b>여행이 없어요</b><a class="btn btn-primary btn-small" href="#/explore">여행 만들기</a></div>`}
    </div>`;
  return {
    title: '서류 보관함',
    active: 'archive',
    body,
    mount(root) { trips.forEach((t) => mountDocs(root, t)); },
  };
}
