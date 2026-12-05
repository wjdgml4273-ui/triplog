// 가족 초대 링크(#/join/<가족 id>)로 들어왔을 때: 로그인 → "가족에 들어갈까요?" → 들어가면 공유한 여행이 보인다
import { html, toast } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { store } from '../data/store.js';
import { go } from '../router.js';

export default async function join({ params, user }) {
  const fid = params.fid;
  if (!user) {
    sessionStorage.setItem('triplog:next', `/join/${fid}`);
    go('/login', { replace: true });
    return { title: '가족 초대', body: '' };
  }
  const fam = await store.family().catch(() => null);
  const already = fam?.me?.family_id === fid;
  const body = html`
    <div class="page page-narrow">
      <section class="card" style="margin-top:24px;text-align:center">
        <div style="font-size:42px">👨‍👩‍👧</div>
        <h1 class="h2">${already ? '이미 같은 가족이에요' : '가족 초대를 받았어요'}</h1>
        <p class="muted">${already ? '공유받은 여행은 [내 여행]에서 볼 수 있어요.' : '들어가면 가족이 공유한 여행의 일정·숙소·예약·예산을 같이 볼 수 있어요. 일기·사진 같은 기록은 각자 따로예요.'}</p>
        ${!fam ? html`<p class="warn small">가족 공유는 이메일 계정으로 로그인해야 돼요.</p>`
          : already ? html`<a class="btn btn-primary" href="#/trips">내 여행 보기</a>`
          : html`
            <label class="field" style="max-width:280px;margin:12px auto;text-align:left"><span class="field-label">가족에게 보일 내 이름</span><input class="input input-sm" id="j-name" value="${fam.me?.display_name || ''}" placeholder="예: 지유 엄마"></label>
            <button type="button" class="btn btn-primary" id="j-ok">${icon('people', 18)}가족에 들어가기</button>
            ${fam.me?.family_id ? html`<p class="hint">지금 다른 가족에 들어가 있어요. 들어가면 그 가족에서는 나와요.</p>` : ''}`}
      </section>
    </div>`;
  return {
    title: '가족 초대',
    body,
    mount(root) {
      root.querySelector('#j-ok')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try {
          const name = root.querySelector('#j-name').value.trim();
          if (name) await store.setDisplayName(name);
          await store.setFamily(fid);
          // 사본에 남은 '내 여행 목록'을 지워서 공유받은 여행이 바로 보이게
          Object.keys(localStorage).filter((k) => k.startsWith('triplog:off:listTrips')).forEach((k) => localStorage.removeItem(k));
          toast('가족에 들어왔어요');
          go('/trips', { replace: true });
        } catch (err) { toast(err.message); e.currentTarget.disabled = false; }
      });
    },
  };
}
