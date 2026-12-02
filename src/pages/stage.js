// 아직 만들지 않은 단계 화면. 어느 마일스톤에서 무엇이 들어오는지 보여준다.
import { html } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store } from '../data/store.js';

const INFO = {
  timing: { title: '시기 비교', m: 'M1', active: 'trips', items: ['후보 기간을 여러 개 넣고 나란히 비교', '월평균 기온·강수량, 건기·우기', '항공권 가격, 연차 소진 계산, 성수기 여부', '고른 기간을 여행 날짜로 확정'] },
  plan: { title: '계획', m: 'M2', active: 'trips', items: ['날짜·인원으로 네이버항공권·스카이스캐너 검색 링크', '확인한 항공권 가격 기록과 추이 그래프', '리조트 후보를 가격·위치·장단점으로 비교', '항목별 예산'] },
  prep: { title: '준비', m: 'M4', active: 'trips', items: ['예약 보관함 (e티켓·바우처·보험)', 'D-day 할 일 알림', '준비물 체크리스트', '입국 요건, 비상 정보 카드'] },
  now: { title: '여행 중 · 지금 뭐 하지?', m: 'M4', active: 'trips', items: ['오늘 일정과 다음 장소', '길찾기·Grab 열기, 현재 날씨', '경비 기록과 환율 계산', '현지어 카드, 오프라인 열람'] },
  after: { title: '다녀온 후', m: 'M5', active: 'trips', items: ['날짜별 사진과 일기', '동선 지도·총 경비 자동 요약', '장소 평점과 재방문 메모', '다음 여행 템플릿'] },
  archive: { title: '보관함', m: 'M4', active: 'archive', items: ['여행별 e티켓, 바우처, 보험, 투어 확인서', 'PDF·캡처 업로드 (Supabase 파일 저장소)', '인터넷 없이도 열람'] },
  journal: { title: '기록', m: 'M5', active: 'journal', items: ['여행별 날짜 기록과 사진', '가족 앱으로 확장하면 함께 쓰는 일기'] },
};

export default async function stage({ params, path }) {
  const key = params.stage || path.replace(/^\//, '').split('/')[0];
  const info = INFO[key];
  if (!info) throw new Error('없는 화면이에요.');
  const trip = params.id ? await store.getTrip(params.id) : null;

  const body = html`
    <div class="page page-narrow">
      ${trip ? html`<a class="crumb" href="#/trip/${trip.id}">${icon('back', 16, 2)}${trip.title}</a>` : ''}
      <div class="page-head">
        <h1 class="h1">${info.title}</h1>
        <span class="m-tag m-tag-lg">${info.m}에서 열려요</span>
      </div>
      <div class="card">
        <p class="muted" style="margin-top:0">이 화면에 들어갈 기능</p>
        <ul class="todo-list">
          ${info.items.map((x) => html`<li>${icon('check', 18, 2)}${x}</li>`)}
        </ul>
      </div>
    </div>`;

  return { title: info.title, active: info.active, body };
}
