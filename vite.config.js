import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fetchHolidays, parseYear } from './server/holidays.js';
import { fetchCountrySafety, parseIso } from './server/mofa.js';
import { icsResponseBody, ICS_HEADERS } from './server/ics.js';
import { resolveMapsLink } from './server/resolve.js';
import { lookupFlight } from './server/flight.js';

// 키를 따로 적어 두지 않아도 되게:
//   1) .env 에 있으면 그 값
//   2) 없으면 회사 ERP 설정 파일(같은 드라이브의 "(주)한진종합건설 통합관리시스템/config.json")에서 공공데이터포털 키
//   3) 구글 지도 키는 keys.local.json (이 폴더, 공유 금지 — .gitignore로 제외)
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); } catch { return null; }
}
function resolveKeys(env) {
  const erp = readJson(path.resolve(process.cwd(), '..', '..', '(주)한진종합건설 통합관리시스템', 'config.json')) || {};
  // keys.local.json(이 PC) → 없으면 keys.public.json(GitHub 자동 배포용, 공개용 키만)
  const local = readJson(path.resolve(process.cwd(), 'keys.local.json')) || readJson(path.resolve(process.cwd(), 'keys.public.json')) || {};
  return {
    publicData: env.PUBLIC_DATA_API_KEY || local.publicDataApiKey || erp.public_data_api_key || erp.holiday_api_key || '',
    googleMaps: env.VITE_GOOGLE_MAPS_KEY || local.googleMapsKey || '',
    // Supabase 주소·공개 키(anon)는 원래 브라우저에서 쓰는 값 — 데이터는 DB의 행 단위 보안(RLS)이 지킨다
    supabaseUrl: env.VITE_SUPABASE_URL || local.supabaseUrl || '',
    supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY || local.supabaseAnonKey || '',
    aerodatabox: env.AERODATABOX_KEY || local.aerodataboxKey || '',
  };
}

// 개발 서버(npm run dev)에서도 배포본과 같은 /api 주소가 동작하게 한다.
// 배포본에서는 functions/api/*.js (Cloudflare Pages Functions)가 같은 일을 한다.
function devApi(keys) {
  const memo = new Map();
  return {
    name: 'trip-log-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/country-safety', async (req, res) => {
        const send = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); };
        const iso = parseIso(req.originalUrl || req.url);
        if (!iso) return send(400, { error: 'iso 값이 필요해요' });
        try {
          if (!memo.has(`s:${iso}`)) memo.set(`s:${iso}`, await fetchCountrySafety(iso, keys.publicData));
          send(200, memo.get(`s:${iso}`));
        } catch (err) {
          send(502, { error: err.message });
        }
      });
      server.middlewares.use('/api/flight', async (req, res) => {
        const u = new URL(req.originalUrl || req.url, 'http://x');
        res.setHeader('content-type', 'application/json');
        const key = process.env.AERODATABOX_KEY || keys.aerodatabox;
        if (!key) { res.statusCode = 503; return res.end(JSON.stringify({ error: '편명 조회 키가 아직 없어요' })); }
        try { res.end(JSON.stringify(await lookupFlight(u.searchParams.get('no'), u.searchParams.get('date'), key))); }
        catch (err) { res.statusCode = 400; res.end(JSON.stringify({ error: err.message })); }
      });
      server.middlewares.use('/api/resolve', async (req, res) => {
        const u = new URL(req.originalUrl || req.url, 'http://x').searchParams.get('u');
        const url = await resolveMapsLink(u).catch(() => null);
        res.setHeader('content-type', 'application/json');
        res.statusCode = url ? 200 : 400;
        res.end(JSON.stringify(url ? { url } : { error: 'bad' }));
      });
      server.middlewares.use('/api/ics', (req, res) => {
        const body = icsResponseBody(req.originalUrl || req.url);
        if (!body) { res.statusCode = 400; return res.end('bad'); }
        Object.entries(ICS_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
        res.end(body);
      });
      server.middlewares.use('/api/holidays', async (req, res) => {
        const send = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); };
        const year = parseYear(req.originalUrl || req.url);
        if (!year) return send(400, { error: 'year 값이 필요해요' });
        try {
          if (!memo.has(year)) memo.set(year, await fetchHolidays(year, keys.publicData));
          send(200, { year, holidays: memo.get(year), source: 'data.go.kr' });
        } catch (err) {
          send(502, { error: err.message });
        }
      });
    },
  };
}

// 배포본 서비스 워커에 실제 파일 목록과 버전을 넣는다 (설치할 때 화면 파일을 모두 미리 받도록)
function swManifest() {
  return {
    name: 'trip-log-sw-manifest',
    apply: 'build',
    closeBundle() {
      const dist = path.resolve(process.cwd(), 'dist');
      const sw = path.join(dist, 'sw.js');
      if (!fs.existsSync(sw)) return;
      const files = fs.readdirSync(path.join(dist, 'assets')).map((f) => `/assets/${f}`);
      const version = Date.now().toString(36);
      const src = fs.readFileSync(sw, 'utf-8')
        .replace("const VERSION = 'dev';", `const VERSION = '${version}';`)
        .replace('const ASSETS = [];', `const ASSETS = ${JSON.stringify(files)};`);
      fs.writeFileSync(sw, src);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ''); // VITE_ 없는 서버 전용 값도 읽기 (브라우저로는 안 감)
  const keys = resolveKeys(env);
  console.log(`  [Trip Log] 공휴일 키: ${keys.publicData ? '있음' : '없음'} · 구글 지도 키: ${keys.googleMaps ? '있음' : '없음'} · Supabase: ${keys.supabaseUrl ? '연결' : '없음 (이 기기에만 저장)'}`);
  return {
    plugins: [devApi(keys), swManifest()],
    // 구글 지도 키는 원래 브라우저에서 쓰는 공개용 키(사이트 주소로 제한)라 화면 코드에 넣는다
    define: {
      'import.meta.env.VITE_GOOGLE_MAPS_KEY': JSON.stringify(keys.googleMaps),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(keys.supabaseUrl),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(keys.supabaseAnonKey),
    },
    server: {
      port: 5173,
      // 네트워크 드라이브(예: Z:로 연결한 회사 서버 폴더)에서는 파일 변경 알림이 안 와서
      // 주기적으로 확인하는 방식(polling)을 쓴다. 로컬 폴더에서도 문제없이 동작한다.
      watch: { usePolling: true, interval: 800 },
    },
    build: { outDir: 'dist', sourcemap: false },
  };
});
