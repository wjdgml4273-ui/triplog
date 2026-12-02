// 주소(#/...)에 따라 화면을 고르는 간단한 라우터.
// 해시 주소를 쓰면 Cloudflare Pages에 별도 설정 없이 새로고침·홈 화면 실행이 모두 동작한다.

const routes = [];

export function route(pattern, load) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ re, keys, load });
}

export function currentPath() {
  return location.hash.replace(/^#/, '') || '/';
}

export function go(path, { replace = false } = {}) {
  const h = '#' + path;
  if (replace) history.replaceState(null, '', h);
  else location.hash = h;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function match(path) {
  const [p, qs] = path.split('?');
  for (const r of routes) {
    const m = p.match(r.re);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { load: r.load, params, query: new URLSearchParams(qs || '') };
    }
  }
  return null;
}
