// Trip Log 배포: 빌드 → Cloudflare 로그인 확인 → 프로젝트 만들기(처음 한 번) → 공휴일 키 등록 → 올리기
// 실행: 배포.bat 더블클릭 (또는 node scripts/deploy.mjs)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PROJECT = 'triplog';
const W = 'npx --yes wrangler@4';
const sh = (cmd, opts = {}) => spawnSync(cmd, { shell: true, encoding: 'utf8', ...opts });
const step = (t) => console.log(`\n▶ ${t}`);
const fail = (t) => { console.error(`\n✖ ${t}`); process.exit(1); };

step('1/6 앱 만들기 (npm run build)');
if (sh('npm run build', { stdio: 'inherit' }).status !== 0) fail('빌드에 실패했어요. 위 오류를 Claude에게 보여 주세요.');

step('2/6 Cloudflare 로그인 확인');
let who = sh(`${W} whoami`);
if (/not authenticated|You are not logged in/i.test(who.stdout + who.stderr)) {
  console.log('  브라우저가 열리면 Cloudflare에 로그인하고 [Allow]를 누르세요.');
  if (sh(`${W} login`, { stdio: 'inherit' }).status !== 0) fail('로그인에 실패했어요.');
  who = sh(`${W} whoami`);
}
console.log('  로그인됨');

step(`3/6 프로젝트 확인 (${PROJECT})`);
// Cloudflare 서버가 잠깐 불안정할 때(503 등)를 위해 몇 번 다시 시도한다
const busy = (r) => /503|502|504|no healthy upstream|malformed response|ETIMEDOUT|ECONNRESET|fetch failed/i.test(`${r.stdout}${r.stderr}`);
const retry = (cmd, opts, n = 4) => {
  let r;
  for (let i = 0; i < n; i++) {
    r = sh(cmd, opts);
    if (r.status === 0 || !busy(r)) return r;
    console.log(`  Cloudflare 서버가 잠깐 응답하지 않아요. ${10 * (i + 1)}초 뒤 다시 시도… (${i + 1}/${n - 1})`);
    spawnSync(process.platform === 'win32' ? 'timeout' : 'sleep', process.platform === 'win32' ? ['/t', String(10 * (i + 1)), '/nobreak'] : [String(10 * (i + 1))], { stdio: 'ignore', shell: true });
  }
  return r;
};
const list = retry(`${W} pages project list`);
if (list.status !== 0) {
  // 목록을 못 받았을 때는 '없다'고 단정하지 않는다 (이미 있는 프로젝트를 또 만들려다 실패하지 않게)
  fail('Cloudflare 서버가 지금 응답하지 않아요 (Cloudflare 쪽 일시 장애). 몇 분 뒤 배포.bat을 다시 실행해 주세요.');
}
if (!new RegExp(`\\b${PROJECT}\\b`).test(list.stdout)) {
  const r = retry(`${W} pages project create ${PROJECT} --production-branch main`, { stdio: 'inherit' });
  if (r.status !== 0) fail('프로젝트를 만들지 못했어요.');
} else console.log('  이미 있음');

step('4/6 공휴일·외교부 API 키 등록 (회사 ERP 설정에서 읽음, 화면에 표시 안 함)');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const erp = readJson(path.resolve('..', '..', '(주)한진종합건설 통합관리시스템', 'config.json')) || {};
const local = readJson('keys.local.json') || {};
const key = process.env.PUBLIC_DATA_API_KEY || local.publicDataApiKey || erp.public_data_api_key || erp.holiday_api_key;
if (key) {
  const r = sh(`${W} pages secret put PUBLIC_DATA_API_KEY --project-name ${PROJECT}`, { input: key });
  console.log(r.status === 0 ? '  등록됨' : `  등록 실패 (공휴일은 예비값으로 동작): ${(r.stderr || '').split('\n')[0]}`);
} else console.log('  키를 못 찾아 건너뜀 (공휴일은 예비값으로 동작)');

step('5/6 올리기');
const dep = retry(`${W} pages deploy dist --project-name ${PROJECT} --branch main --commit-dirty=true`, { stdio: ['inherit', 'pipe', 'inherit'] });
process.stdout.write(dep.stdout || '');
if (dep.status !== 0) fail('올리기에 실패했어요. 위 오류를 Claude에게 보여 주세요.');
// 실제 앱 주소: 프로젝트 목록의 도메인 (이름이 겹치면 triplog-xxxx.pages.dev 처럼 뒤에 글자가 붙는다)
const listAfter = sh(`${W} pages project list`).stdout || '';
const domain = (listAfter.split('\n').find((l) => new RegExp(`\\b${PROJECT}\\b`).test(l)) || '').match(/[a-z0-9-]+\.pages\.dev/);
const deployUrl = (dep.stdout.match(/https:\/\/[^\s]+\.pages\.dev/g) || []).pop();
const appUrl = domain ? `https://${domain[0]}` : deployUrl ? deployUrl.replace(/\/\/[^.]+\./, '//') : null;
step('6/6 Supabase 잠들지 않게 하기 (매일 한 번 깨우는 작은 Worker)');
if (local.supabaseUrl && local.supabaseAnonKey) {
  // 공개 키(anon)라 설정값으로 넣어도 된다. 비밀 키는 쓰지 않는다.
  const r = sh(`${W} deploy --config workers/keepalive/wrangler.toml --var SUPABASE_URL:${local.supabaseUrl} --var SUPABASE_ANON_KEY:${local.supabaseAnonKey}`);
  if (r.status === 0) console.log('  켜짐 (매일 새벽 3시)');
  else {
    // 실패 이유를 그대로 보여 준다 (화면을 찍어 Claude에게 보여 주면 됨). 앱 배포와는 상관없음.
    const lines = `${r.stdout || ''}\n${r.stderr || ''}`.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() && !/^[\s─━-]+$/.test(l));
    console.log('  건너뜀 (앱은 정상 배포됨). 이유:');
    lines.slice(-12).forEach((l) => console.log(`    ${l.slice(0, 160)}`));
  }
} else console.log('  Supabase 설정이 없어 건너뜀');

console.log(`\n✔ 배포 완료!`);
console.log(`  앱 주소: ${appUrl || '(Cloudflare 대시보드 > Workers & Pages > ' + PROJECT + ' 에서 확인)'}`);
console.log('  처음 배포라면 1~2분 뒤에 열려요. 구글 지도 키 제한에 이 주소를 추가해야 지도가 나와요.');
