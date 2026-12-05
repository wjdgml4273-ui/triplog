// 설정: 계정, 데이터 모드, 앱 설치
import { trProblem, trRetry } from '../data/translate.js';
import { html, toast } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { MODE, env } from '../config.js';
import { store } from '../data/store.js';
import { canInstall, isStandalone, isIos } from '../pwa.js';
import { go } from '../router.js';
import { HOME_AIRPORTS, getHomeAirport, setHomeAirport, detectHomeAirport, airportInfo } from '../data/home-airport.js';
import { usageThisMonth, FREE_CAPS } from '../data/usage.js';

export const inviteUrl = (fid) => `${location.origin}/#/join/${fid}`;

export default async function settings({ user }) {
  const fam = await store.family().catch(() => null);
  const home = getHomeAirport();
  const usage = usageThisMonth();
  const installed = isStandalone();
  const installBlock = installed
    ? html`<p class="ok">${icon('check', 18, 2)}홈 화면 앱으로 실행 중이에요.</p>`
    : canInstall()
      ? html`<button class="btn btn-primary" type="button" data-action="install">${icon('download')}이 기기에 앱 설치</button>`
      : isIos()
        ? html`<p class="muted">사파리 아래쪽 공유 버튼 → <b>홈 화면에 추가</b>를 누르면 앱처럼 설치돼요.</p>`
        : html`<p class="muted">크롬·엣지 주소창 오른쪽의 설치 아이콘이나 메뉴의 <b>앱 설치</b>를 누르면 설치돼요. (https 주소에서만 보여요)</p>`;

  const body = html`
    <div class="page page-narrow">
      <h1 class="h1">설정</h1>
      <div class="link-row" style="margin-bottom:14px">
        <a class="btn btn-small" href="#/archive">${icon('archive', 18)}서류 보관함</a>
        <a class="btn btn-small" href="#/journal">${icon('journal', 18)}여행 기록</a>
      </div>
      <section class="card" id="family">
        <h2 class="h3">가족과 같이 쓰기</h2>
        ${!fam ? html`<p class="small muted">가족 공유는 이메일 계정으로 로그인했을 때 쓸 수 있어요.</p>`
          : !fam.me?.family_id ? html`
            <p class="small muted" style="margin-top:0">초대 링크를 보내면 가족이 같은 앱에서 공유한 여행의 일정·숙소·예약·예산을 볼 수 있어요. 기록(일기·사진)은 각자 따로예요.</p>
            <button type="button" class="btn btn-primary btn-small" id="fam-make">${icon('plus', 18, 2)}가족 초대 링크 만들기</button>`
          : html`
            <ul class="fam-list">${fam.members.map((m) => html`<li>${icon('user', 18)}<b>${m.display_name || '이름 없음'}</b>${m.id === fam.me.id ? html`<span class="muted small">나</span>` : ''}</li>`)}</ul>
            <div class="row-gap" style="margin-top:8px">
              <button type="button" class="btn btn-primary btn-small" id="fam-share">${icon('send', 18)}초대 링크 보내기</button>
              <button type="button" class="btn btn-small" id="fam-copy">링크 복사</button>
            </div>
            <label class="field" style="margin-top:12px;max-width:320px"><span class="field-label">가족에게 보이는 내 이름</span><input class="input input-sm" id="fam-name" value="${fam.me.display_name || ''}"></label>
            <p class="hint">여행마다 여행 화면 위의 <b>[가족과 공유]</b>를 켜야 그 여행이 보여요. <button type="button" class="link-btn small" id="fam-leave">가족에서 나가기</button></p>`}
      </section>

      <section class="card">
        <h2 class="h3">계정</h2>
        <dl class="kv">
          <div><dt>이름</dt><dd>${user.name}</dd></div>
          ${user.email ? html`<div><dt>이메일</dt><dd>${user.email}</dd></div>` : ''}
          <div><dt>로그인 방식</dt><dd>${user.provider === 'local' ? '계정 없이 (이 기기만)' : '이메일'}</dd></div>
        </dl>
        <button class="btn" type="button" id="logout">${icon('logout')}로그아웃</button>
      </section>

      <section class="card" id="home-airport">
        <h2 class="h3">내 출발 공항</h2>
        <p class="muted small" style="margin-top:0">항공권 검색 링크의 출발지예요. 항공권을 예약해 편 정보를 넣으면 그 여행은 예약한 공항으로 바뀌어요.</p>
        <p>지금: <b>${home ? airportInfo(home.code)?.name : '정하지 않음 (인천으로 검색)'}</b>${home ? html` <span class="muted small">· ${home.source === 'gps' ? '내 위치로 추정' : '직접 고름'}</span>` : ''}</p>
        <div class="home-ap">
          <button class="btn btn-small btn-primary" type="button" id="ap-gps">${icon('map', 18)}내 위치로 찾기</button>
          ${HOME_AIRPORTS.map((a) => html`<button class="btn btn-small js-ap" type="button" data-code="${a.code}" aria-pressed="${home?.code === a.code}">${a.name}</button>`)}
        </div>
      </section>

      <details class="card fold" ${trProblem() ? 'open' : ''}>
        <summary><span class="h3">무료 사용량 (이번 달, 이 기기)</span><span class="muted small">지도·검색·번역</span></summary>
        <dl class="kv">
          ${[['place', '장소 검색'], ['map', '지도 띄우기'], ['route', '동선 계산'], ['tr', '번역 (글자 수)']].map(([k, label]) => html`<div><dt>${label}</dt><dd><b class="num">${(usage[k] || 0).toLocaleString('ko-KR')}</b> / 무료 ${FREE_CAPS[k].toLocaleString('ko-KR')}회</dd></div>`)}
        </dl>
        ${trProblem() ? html`<p class="small warn">번역이 안 되고 있어요: ${/API_KEY_SERVICE_BLOCKED|blocked/i.test(trProblem()) ? '지도 키에 Cloud Translation API 허용이 안 돼 있어요 (사용자 인증 정보 → 지도 키 → API 제한사항에 추가)' : /SERVICE_DISABLED|has not been used|disabled/i.test(trProblem()) ? 'Cloud Translation API가 아직 꺼져 있어요 (켠 직후면 몇 분 뒤 다시)' : /referer|referrer/i.test(trProblem()) ? '지도 키의 웹사이트 제한에 이 주소가 없어요' : trProblem()} <button type="button" class="link-btn small" id="tr-retry">다시 시도</button></p>` : ''}
        <p class="hint">한도는 기능마다 매달 새로 채워져요. 장소 검색 결과는 30일, 사진은 계속 이 기기에 저장해 같은 걸 다시 부르지 않아요.</p>
      </details>

      <section class="card">
        <h2 class="h3">데이터</h2>
        <dl class="kv">
          <div><dt>저장 위치</dt><dd>${MODE === 'local' ? '이 브라우저만' : '계정 (폰·PC 같이 봄)'}</dd></div>
          <div><dt>구글 지도 키</dt><dd>${env.googleMapsKey ? '설정됨' : '없음'}</dd></div>
        </dl>
        ${MODE === 'local' ? html`<button class="btn" type="button" id="reset">이 기기 데이터 모두 지우기</button>` : ''}
      </section>

      <section class="card">
        <h2 class="h3">앱 설치</h2>
        ${installBlock}
      </section>
    </div>`;

  return {
    title: '설정',
    active: 'settings',
    body,
    mount(root) {
      // 가족
      const famShare = async (fid) => {
        const url = inviteUrl(fid);
        const text = `여행 앱 Trip Log에서 우리 여행 일정을 같이 봐요. 링크를 열고 이메일로 가입·로그인하면 돼요.\n${url}`;
        if (navigator.share) await navigator.share({ title: 'Trip Log 가족 초대', text }).catch(() => {});
        else { await navigator.clipboard?.writeText(url); toast('초대 링크를 복사했어요'); }
      };
      root.querySelector('#fam-make')?.addEventListener('click', async () => {
        const fid = crypto.randomUUID();
        try { await store.setFamily(fid); toast('가족을 만들었어요. 초대 링크를 보내세요.'); await famShare(fid); go('/settings', { replace: true }); } catch (e) { toast(e.message); }
      });
      root.querySelector('#fam-share')?.addEventListener('click', () => famShare(fam.me.family_id));
      root.querySelector('#fam-copy')?.addEventListener('click', async () => { await navigator.clipboard?.writeText(inviteUrl(fam.me.family_id)); toast('초대 링크를 복사했어요'); });
      root.querySelector('#fam-name')?.addEventListener('change', async (e) => { await store.setDisplayName(e.target.value.trim()).catch((err) => toast(err.message)); toast('이름을 바꿨어요'); });
      root.querySelector('#fam-leave')?.addEventListener('click', async () => {
        if (!confirm('가족에서 나갈까요? 공유받은 여행이 더 이상 안 보이고, 내가 공유한 여행도 가족에게 안 보여요.')) return;
        await store.setFamily(null).catch((e) => toast(e.message));
        go('/settings', { replace: true });
      });
      root.querySelector('#tr-retry')?.addEventListener('click', () => { trRetry(); location.reload(); });
      root.querySelector('#logout').addEventListener('click', async () => {
        await store.auth.signOut();
        go('/login', { replace: true });
      });
      const gpsBtn = root.querySelector('#ap-gps');
      gpsBtn.addEventListener('click', async () => {
        gpsBtn.disabled = true;
        try {
          const v = await detectHomeAirport();
          toast(`출발 공항을 ${airportInfo(v.code).name}(으)로 정했어요`);
          go('/settings', { replace: true });
        } catch (err) { toast(err.message); gpsBtn.disabled = false; }
      });
      root.querySelectorAll('.js-ap').forEach((b) => b.addEventListener('click', () => {
        setHomeAirport(b.dataset.code, 'manual');
        toast(`출발 공항을 ${airportInfo(b.dataset.code).name}(으)로 정했어요`);
        go('/settings', { replace: true });
      }));
      root.querySelector('#reset')?.addEventListener('click', async () => {
        if (!confirm('이 기기에 저장한 여행이 모두 지워져요. 계속할까요?')) return;
        await store.resetLocal();
        toast('지웠어요.');
        go('/trips');
      });
    },
  };
}
