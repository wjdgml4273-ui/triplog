import { html, toast } from '../ui/util.js';
import { APP_NAME, MODE } from '../config.js';
import { store } from '../data/store.js';
import { go } from '../router.js';

// 로그인·가입 오류를 한국어로
function authMessage(err) {
  const m = String(err?.message || '');
  if (/[가-힣]/.test(m)) return m; // 앱이 직접 만든 한국어 안내는 그대로
  if (/Invalid login/i.test(m)) return '이메일이나 비밀번호가 맞지 않아요';
  if (/already registered|already been registered|exists/i.test(m)) return '이미 가입한 이메일이에요. 로그인해 주세요.';
  if (/not confirmed/i.test(m)) return '메일함에서 가입 확인 메일의 링크를 먼저 눌러 주세요.';
  if (/at least|weak|short/i.test(m)) return '비밀번호는 6자 이상으로 해 주세요.';
  if (/invalid.*email|email.*invalid/i.test(m)) return '이메일 주소를 다시 확인해 주세요.';
  if (/rate limit|too many|security purposes/i.test(m)) return '시도가 너무 많아요. 잠시 뒤 다시 해 주세요.';
  if (/fetch|network/i.test(m)) return '인터넷 연결을 확인하고 다시 해 주세요.';
  console.warn('[Trip Log] 로그인', m);
  return '로그인하지 못했어요. 잠시 뒤 다시 해 주세요.';
}

export default async function login() {
  const local = MODE === 'local';
  const body = html`
    <div class="login">
      <div class="login-card">
        <img src="/icons/icon.svg" alt="" width="56" height="56">
        <h1 class="login-title">${APP_NAME}</h1>
        <p class="lead">어디로 갈지부터 다녀온 뒤 기록까지, 한곳에서 챙겨요.</p>
        ${globalThis.__shareError ? html`<p class="invite-note">🔗 ${globalThis.__shareError}</p>` : ''}
        ${String(sessionStorage.getItem('triplog:next') || '').startsWith('/join/') ? html`<p class="invite-note">👨‍👩‍👧 가족 초대를 받았어요. 처음이면 아래 <b>처음이에요 (계정 만들기)</b>를 누르고, 이미 계정이 있으면 로그인하세요.</p>` : ''}

        ${local ? html`
          <form id="local-form" class="stack">
            <label class="field-label" for="nm">이름</label>
            <input id="nm" class="input" name="name" value="대장" autocomplete="name" required>
            <button class="btn btn-primary" type="submit">이 기기에서 시작</button>
          </form>
          <p class="hint">계정(Supabase)이 연결되지 않아 이 기기에만 저장돼요.</p>
        ` : html`
          <form id="pw-form" class="stack">
            <label class="field-label" for="em">이메일</label>
            <input id="em" class="input" type="email" name="email" autocomplete="username" required placeholder="name@example.com">
            <label class="field-label" for="pw">비밀번호</label>
            <input id="pw" class="input" type="password" name="password" autocomplete="current-password" required minlength="6" placeholder="6자 이상">
            <button class="btn btn-primary" type="submit" id="pw-submit">로그인</button>
            <button class="link-btn" type="button" id="mode">처음이에요 (계정 만들기)</button>
          </form>
          <p class="hint">이 기기에서 한 번 로그인하면 계속 로그인된 상태로 있어요.</p>
        `}
      </div>
    </div>`;

  return {
    title: '로그인',
    bare: true,
    body,
    mount(root) {
      root.querySelector('#local-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await store.auth.signInLocal(new FormData(e.target).get('name'));
        go('/trips', { replace: true });
      });
      const form = root.querySelector('#pw-form');
      if (form) {
        let signup = false;
        const btn = root.querySelector('#pw-submit');
        const mode = root.querySelector('#mode');
        mode.addEventListener('click', () => {
          signup = !signup;
          btn.textContent = signup ? '계정 만들기' : '로그인';
          mode.textContent = signup ? '이미 계정이 있어요 (로그인)' : '처음이에요 (계정 만들기)';
          form.password.autocomplete = signup ? 'new-password' : 'current-password';
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const { email, password } = Object.fromEntries(new FormData(form));
          btn.disabled = true;
          try {
            if (signup) await store.auth.signUpWithPassword(email.trim(), password);
            else await store.auth.signInWithPassword(email.trim(), password);
            go('/trips', { replace: true });
          } catch (err) {
            toast(authMessage(err));
          } finally { btn.disabled = false; }
        });
      }
    },
  };
}
