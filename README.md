# Trip Log (개인 여행 앱 · 나중에 가족 앱으로 확장)

여행지 탐색부터 다녀온 뒤 기록까지 한 앱에서. PC와 폰 모두 쓰는 반응형 PWA.

- 화면: HTML/JS (Vite, 프레임워크 없음) + PWA
- 호스팅: Cloudflare Pages · 예약 작업: Cloudflare Workers
- DB·로그인·파일: Supabase
- 지도: 구글 지도 (Maps JavaScript API + Routes API) — M3에서 연결

> Supabase 주소·키를 넣기 전까지는 **샘플 모드**로 돌아갑니다. 데이터는 그 브라우저에만 저장되고, 로그인은 이름만 넣으면 됩니다.

---

## 지금 상태: M5까지 기능 완성 (배포 전)

M5에서 추가된 것 (`#/trip/:id/after`, 아래 탭 "기록")
- **기록**: 날짜별 사진(기기에 줄여서 저장)과 일기, 그날 다닌 곳 표시, 대표 사진(★)
- **요약**: 대표 사진, 여행 일수·다녀온 곳·이동 거리·쓴 돈·사진·일기 수, 전체 동선 지도, 좋았던 곳
- **장소 평점**: 별점·“또 갈래”·한 줄 메모
- **다음 여행에**: 준비물·할 일을 다른 여행에 복사, 여행 완료 표시


M4에서 추가된 것
- **준비** (`#/trip/:id/prep`): 출발일 기준 D-day 할 일(기본 12개), 준비물 체크리스트(분류별 28개), 예약 서류, 입국 요건(외교부)·비상 정보 카드(영사콜센터·현지 긴급번호·숙소 주소·보험 번호)
- **보관함** (`#/archive`): e티켓·바우처·보험·여권 사본(PDF·사진)을 여행별로 이 기기(IndexedDB)에 저장 — 인터넷 없이 열림
- **지금 뭐 하지?** (`#/trip/:id/now`): 여행 기간엔 오늘·지금 시간 기준 다음 장소, 길찾기·그랩 열기, 오늘 예보, 바로가기
- **경비** (`#/trip/:id/money`): 현지 돈·원화·달러로 적으면 환율(open.er-api.com)로 원화 환산, 항목별 예산 대비
- **현지어 카드** (`#/trip/:id/phrases`): 베트남어·일본어·태국어·중국어·영어 기본 문장 + 내 문장, 누르면 화면 가득
- **도시 검색**: 위키데이터로 전 세계 도시·섬을 한글로 검색 ("다낭", "교토", "발리")


M3에서 추가된 것
- **추천 여행지 전 세계로**: 위키보이지(Wikivoyage) "Cities·Other destinations" 목록 + 위키백과 한글 이름·사진·좌표, 나라별 30일 캐시. 샘플(베트남·일본·태국)은 "추천 일정" 표시로 유지
- **대표 사진**: 나라·여행지 사진을 위키미디어 공용에서
- **좋은 달 추정**: 정보가 없는 여행지는 월별 날씨(비 120mm 이하, 낮 15~33°)로 추정
- **갈 곳 고르고 자동으로 짜기** (`#/trip/:id/auto`): 구글 인기 장소(사진·평점) 중 고르면 가까운 곳끼리 날짜를 나누고 순서·점심·저녁(근처 평점 높은 식당)·이동·비 오는 날 대안(근처 실내)까지 계산으로 짬 (AI 비용 없음)
- **일정 편집** (`#/trip/:id/edit`): 구글 지도 장소 검색으로 추가, 고치기·지우기, 시간 순 자동 정렬, 이동 구간 자동 생성(어림값은 "약"), 비 오는 날 대안·링크, [구글로 이동 시간 계산](Routes API)
- **구글 지도**: 키가 있으면 여행 홈·일정 편집에 실제 지도, 핀, 동선이 그려지는 애니메이션 (없으면 미리보기 그림)
- **날씨**: 그날이 16일 안이면 예보(Open-Meteo), 아니면 그 달 평년값. 비 확률 60% 이상이면 "비 오면" 대안 강조


M2에서 추가된 것 (`#/trip/:id/plan`)
- **항공권**: 날짜·인원이 채워진 네이버항공권·스카이스캐너·구글 항공권 링크, 확인한 가격 기록, 가격 추이 그래프(최저가 표시), 예약한 항공권 표시
- **숙소**: 후보 카드(1박 가격·박수 합계·지역·장단점·예약 링크·사진·구글 지도), 가장 싼 곳 표시, "이걸로 정하기", 수정·삭제
- **예산**: 항목별 금액, 총액·1인당, 예약한 항공권·정한 숙소에서 금액 가져오기
- 여행 홈 요약 카드에 항공권 최저가/예약가, 정한 숙소가 보임

외부 API (회사 ERP와 같은 것 재사용)
| 쓰는 곳 | API | 키 |
|---|---|---|
| 한국 공휴일 (연차 계산) | 공공데이터포털 특일정보 (ERP `services/holiday_api.py`와 동일) | `PUBLIC_DATA_API_KEY` (서버 전용) |
| 나라 이름·검색 | 브라우저 내장(Intl) + 국기 flagcdn.com | 없음 |
| 나라 소개 | 한국어 위키백과 | 없음 |
| 수도·통화·언어 | 위키데이터 | 없음 |
| 시차 / 비행시간 | 수도 좌표의 시간대(Open-Meteo) / 인천~수도 거리 어림 | 없음 |
| 입국요건·여행경보 | 외교부 공공데이터 (공공데이터포털에서 두 API 활용신청 필요) | `PUBLIC_DATA_API_KEY` |
| 추천 여행지 | 위키보이지 + 위키백과(한글 이름·사진) | 없음 |
| 갈 곳 후보·사진·식당 | 구글 Places API (New) | 구글 지도 키 |
| 월별 날씨 | Open-Meteo | 없음 |

공공데이터포털 키는 브라우저에 실리지 않게 서버 쪽에서만 씁니다.
- 개발: `npm run dev`가 `.env`의 `PUBLIC_DATA_API_KEY`로 `/api/holidays`를 대신 처리 (`vite.config.js`)
- 배포: Cloudflare Pages Functions `functions/api/holidays.js` — Pages 설정 > 환경 변수에 `PUBLIC_DATA_API_KEY`를 **비밀값(암호화)** 으로 추가
- 같은 키로 나중에 외교부 여행경보·입국허가요건(M4)도 쓸 예정 — 공공데이터포털에서 해당 API '활용신청'만 하면 됨


M1에서 추가된 것
- **전 세계 나라 검색**: REST Countries에서 나라 목록·국기·수도·통화·언어를 받아 30일간 기기에 저장
- **월별 날씨**: Open-Meteo 최근 10년 관측으로 월 강수량·최고/최저기온 계산, 1년간 기기에 저장 (못 받으면 대략값)
- **며칠 갈지**: 도시 화면에서 3·4·5·6박을 고르면 추천 일정이 그 길이로 바뀜
- **시기 비교** (`#/trip/:id/timing`): 후보 기간별 날짜 칸(주말·공휴일·연차), 연차 일수, 날씨, 한국 연휴·현지 성수기, 항공권 검색 링크(네이버·스카이스캐너)와 확인한 가격 기록, 메모
- **기간 추천**: 연차 최소 / 한국 연휴 피함 / 연휴·성수기 모두 피함 세 가지
- **확정**: 고른 기간이 여행 날짜·박수가 되고, 박수가 바뀌면 일정 일차를 다시 맞춤
- 한국 공휴일은 공공데이터포털 API에서 받아 30일간 저장 (API 연결 전엔 `src/data/holidays.js`의 예비값)

> 이미 M0 스키마를 Supabase에 넣었다면 `supabase/schema.sql`을 다시 한 번 실행하세요. 새 칸(박수, 항공권 가격)이 추가됩니다.

### M0 기반 공사

| 항목 | 상태 |
|---|---|
| 프로젝트 뼈대 (Vite, 해시 주소 라우터) | 완료 |
| 반응형 메뉴: 폰 아래 탭 4개 / PC(900px 이상) 왼쪽 메뉴 | 완료 |
| PWA: 홈 화면 설치, 앱 아이콘, 오프라인에서 화면 열기 | 완료 (https 주소에서 동작) |
| 데이터 계층: 샘플 ↔ Supabase 자동 전환 | 완료 |
| 공통 칸 4개(id, owner_id, visibility, created_at) + 행 단위 보안 | `supabase/schema.sql` |
| 로그인: 샘플 / 구글 / 메일 링크 | 샘플 완료, 구글·메일은 Supabase 연결 후 |
| Supabase 일시정지 방지 Worker | `workers/keepalive` |

샘플 데이터로 동작하는 화면
- **탐색**: 나라·도시 검색 → 나라 개요 → 가볼 만한 곳(월별 좋은 시기 막대)
- **도시**: 소개, 좋은 달, 4박 5일 추천 일정(식사·이동 포함), 저장, “이 일정으로 계획 시작” → 새 여행 생성
- **여행 홈**: 항공 요약 카드(D-day), 일차 탭, 동선 미리보기(선이 그려지는 애니메이션), 일정 목록, 구간별 구글 지도 길안내 링크, 하루 동선 전체를 구글 지도에서 열기
- **내 여행 / 설정**: 목록, 이름 바꾸기·삭제, 로그아웃, 샘플 초기화, 앱 설치
- 시기·계획·준비·여행 중·다녀온 후·보관함·기록: 어느 마일스톤에 무엇이 들어오는지 보여주는 자리

**M0 완료 기준**: 폰 홈 화면에 설치되고 로그인된다 → Cloudflare Pages 배포(https) + Supabase 연결 후 확인.

---

## 1. 내 PC에서 실행

Node.js 20 이상이 필요합니다. (https://nodejs.org 에서 LTS 설치)

```bash
cd D:\개인\family-app
npm install
npm run dev
```

- PC 브라우저: http://localhost:5173
- 같은 와이파이의 폰: 실행 창에 나오는 `Network: http://192.168.x.x:5173` 주소
  (폰 확인은 되지만 **홈 화면 설치는 https 주소에서만** 됩니다 → 2번 배포 후)

## 2. Cloudflare Pages 배포 (무료)

둘 중 편한 방법:

**A. GitHub 연결 (추천 · 올리면 자동 배포)**
1. 이 폴더를 GitHub 저장소로 올림 (`.env`는 올라가지 않게 `.gitignore`에 들어 있음)
2. Cloudflare 대시보드 → Workers & Pages → 만들기 → Pages → Git 연결
3. 빌드 설정: 프레임워크 `없음`, 빌드 명령 `npm run build`, 출력 폴더 `dist`
4. 환경 변수에 `.env.example`의 세 값 입력 (Supabase 연결 후)

**B. 직접 올리기**
```bash
npm run build
npx wrangler pages deploy dist --project-name ourtrip
```

배포되면 `https://ourtrip.pages.dev` 같은 주소가 생깁니다. 폰에서 열고
- 아이폰: 사파리 공유 버튼 → 홈 화면에 추가
- 안드로이드: 크롬 메뉴 → 앱 설치

## 3. Supabase 연결 (무료)

1. https://supabase.com 에서 새 프로젝트 (지역: Northeast Asia (Seoul))
2. SQL Editor → `supabase/schema.sql` 붙여 넣고 Run → 이어서 `supabase/seed.sql` Run
3. Project Settings → API 에서 `Project URL`, `anon public` 키 복사
4. `.env.example`을 `.env`로 복사해서 두 값 입력 (배포본은 Cloudflare Pages 환경 변수에 입력 후 재배포)
5. 로그인 설정
   - Authentication → URL Configuration: Site URL에 배포 주소, Redirect URLs에 `http://localhost:5173` 추가
   - 구글 로그인: Authentication → Providers → Google 켜기. Google Cloud 콘솔에서 OAuth 클라이언트(웹)를 만들고, 승인된 리디렉션 URI에 Supabase가 보여주는 콜백 주소를 넣은 뒤 Client ID·Secret 입력
   - 메일 링크 로그인은 기본으로 켜져 있음
6. 일시정지 방지 Worker
   ```bash
   cd workers/keepalive
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_ANON_KEY
   npx wrangler deploy
   ```

`.env`에 값이 들어가면 앱이 자동으로 Supabase 모드로 바뀌고, 로그인 화면이 구글/메일 로그인으로 바뀝니다.

## 4. 구글 지도 키

Google Cloud 콘솔 → API 및 서비스 → `Maps JavaScript API`, `Routes API`, `Places API (New)` 세 개 사용 설정 → 사용자 인증 정보 → API 키
- 키 제한: 애플리케이션 제한 `HTTP 리퍼러` (배포 주소, `localhost:5173`), API 제한은 위 세 개만
- 결제 계정 등록이 필요하지만 개인 사용량은 월 무료 사용량 안에 들어갑니다. **할당량(쿼터)에 일일 상한을 걸어 두면** 실수로 요금이 나가는 걸 막을 수 있습니다.
- 키는 `.env`의 `VITE_GOOGLE_MAPS_KEY`에

키가 없으면 지도는 좌표로 그린 미리보기로 나오고, 길안내·“구글 지도에서 열기”는 키 없이 되는 구글 지도 링크입니다. 이동 시간 계산은 [구글로 이동 시간 계산] 버튼을 누를 때만 호출해 무료 사용량을 아낍니다.

---

## 폴더 구조

```
index.html               앱 시작 페이지
public/
  manifest.webmanifest   홈 화면 설치 정보 (이름·아이콘·색)
  sw.js                  서비스 워커 (오프라인에서 화면 열기)
  _headers               Cloudflare Pages 캐시 설정
  icons/                 앱 아이콘
src/
  main.js                화면 목록(라우트)과 시작 처리
  config.js              앱 이름, 환경 변수, 모드
  router.js              #/주소 → 화면
  pwa.js                 서비스 워커 등록, 설치 버튼
  styles.css             시안 A 디자인 (색·글꼴·반응형)
  data/
    store.js             저장소 (샘플 ↔ Supabase), 공통 칸 처리
    supabase.js          Supabase 모드
    catalog.js           나라·여행지·추천 일정 조회 (M1에서 DB 캐시로)
    sample.js            샘플 데이터
  holidays.js          한국 공휴일 (API + 예비값), 연차 계산
  climate.js           월별 기후 (Open-Meteo)
  countries-api.js     전 세계 나라 목록
  wikivoyage.js        나라별 추천 여행지·사진 (위키보이지·위키백과)
  routes.js            이동 시간 (구글 Routes API / 어림값)
  forecast.js          날씨 예보 (Open-Meteo)
  ui/                    공통 화면 조각 (틀, 아이콘, 일정 목록, 도구)
  pages/                 화면별 파일 (탐색, 도시, 내 여행, 여행 홈, 설정, 로그인, 단계 자리)
server/holidays.js       공휴일 API 호출 (개발 서버·배포 함수 공용)
functions/api/           Cloudflare Pages Functions (배포 시 /api/*)
supabase/
  schema.sql             테이블 15개 + 행 단위 보안
  seed.sql               샘플 나라·여행지
workers/keepalive/       Supabase 일시정지 방지 (매일 새벽 3시)
```

## 앱 이름 바꾸기

`src/config.js`의 `APP_NAME`, `index.html`의 `<title>`과 `apple-mobile-web-app-title`, `public/manifest.webmanifest`의 `name`·`short_name` 네 곳.

## 다음

- 배포: Cloudflare Pages + Supabase 연결 (폰 설치, 여러 기기 같은 데이터)

## 배포

`main`에 올리면 GitHub Actions가 Cloudflare Pages(triplog)에 자동 배포합니다. 배포.bat은 GitHub 없이 PC에서 직접 올릴 때만 씁니다.
