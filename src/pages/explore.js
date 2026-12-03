// 1 탐색: 나라 검색 → 나라 개요 → 가볼 만한 곳
import { goodMonthsFromClimate } from '../data/catalog.js';
import { html, fmtMD } from '../ui/util.js';
import { icon } from '../ui/icons.js';
import { catalog, store } from '../data/store.js';
import { baseCountries } from '../data/countries-api.js';
import { countryInfo, countrySafety, ALARM } from '../data/country-info.js';

// 한국 여행객이 많이 가는 나라 (첫 화면 바로가기)
const POPULAR = ['JP', 'VN', 'TH', 'PH', 'TW', 'CN', 'HK', 'SG', 'MY', 'ID', 'GU', 'US', 'MN', 'LA', 'KH', 'AU', 'FR', 'IT', 'ES', 'GB', 'CH', 'TR', 'CZ', 'NZ'];
import { go } from '../router.js';
import { wikiImages } from '../data/wikivoyage.js';

// 한국 사람이 많이 가는 도시 (첫 화면 사진 카드) — 나라보다 도시로 떠올리니까
const POP_CITIES = [['오사카', 'Osaka'], ['다낭', 'Da Nang'], ['도쿄', 'Tokyo'], ['후쿠오카', 'Fukuoka'], ['나트랑', 'Nha Trang'], ['방콕', 'Bangkok'],
  ['푸꾸옥', 'Phu Quoc'], ['타이베이', 'Taipei'], ['세부', 'Cebu'], ['발리', 'Bali'], ['괌', 'Guam'], ['싱가포르', 'Singapore']];

export function monthStrip(good, { compact = false } = {}) {
  return html`
    <div class="months ${compact ? 'months-compact' : ''}" role="img" aria-label="여행하기 좋은 달: ${good.slice().sort((a, b) => a - b).join(', ')}월">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => html`
        <div class="m"><span class="bar ${good.includes(n) ? 'on' : ''}"></span><span class="n">${n}</span></div>`)}
    </div>`;
}

// 좋은 달 목록을 "11~4월"처럼 이어진 구간 글자로 (연말을 넘어가는 경우 포함)
export function seasonText(good) {
  const has = (m) => good.includes(((m - 1 + 12) % 12) + 1);
  const parts = [];
  for (let m = 1; m <= 12; m++) {
    if (!has(m) || has(m - 1)) continue;
    let e = m;
    while (has(e + 1) && parts.length < 12 && ((e % 12) + 1) !== m) e++;
    const end = ((e - 1) % 12) + 1;
    parts.push(end === m ? `${m}월` : `${m}~${end}월`);
  }
  return parts.join(', ') || (good.length === 12 ? '연중' : '');
}

export default async function explore({ params, query }) {
  const code = params.code;
  const country = code ? await catalog.getCountry(code) : null;
  const q = query.get('q') ?? (country ? country.name : '');

  const search = html`
    <form class="search" role="search" id="search-form">
      <label for="q" class="sr-only">나라나 도시 검색</label>
      ${icon('search', 20)}
      <input id="q" name="q" value="${q}" placeholder="나라나 도시 이름 (예: 다낭, 교토, 파리)" autocomplete="off" enterkeyhint="search">
      <button type="button" class="icon-btn" id="clear" aria-label="검색어 지우기" ${q ? '' : 'hidden'}>${icon('close', 18)}</button>
    </form>
    <div id="results"></div>`;

  let content;
  if (country) {
    content = html`
      <div class="country-head">
        <h1 class="display">${country.name}</h1>
        <span class="code-wrap">${country.flag ? html`<img class="flag" src="${country.flag}" alt="" width="36" height="24" onerror="this.remove()">` : ''}<span class="code">${country.code}</span></span>
      </div>
      <p class="lead" id="c-intro"><span class="muted">${country.name_en} · 소개를 불러오는 중…</span></p>
      <div class="hero hero-sm" id="country-hero" aria-hidden="true">${waves()}</div>
      <div id="c-alarm"></div>
      <dl class="facts" id="c-facts">
        ${['수도', '통화', '시차', '인천에서', '언어', '입국'].map((l) => html`<div><dt>${l}</dt><dd class="muted">…</dd></div>`)}
      </dl>
      <p class="hint" id="c-src"></p>
      <div class="section-head">
        <h2 class="h2">가볼 만한 곳</h2>
        ${country.updated_at ? html`<span class="muted small">${fmtMD(country.updated_at)} 갱신</span>` : ''}
      </div>
      <div id="dest-slot"><p class="muted">추천 여행지를 불러오는 중…</p></div>`;
  } else {
    const all = baseCountries();
    const byCode = new Map(all.map((c) => [c.code, c]));
    const popular = POPULAR.map((c) => byCode.get(c)).filter(Boolean);
    const saved = await store.listSavedPlaces();
    const savedDests = (await Promise.all(saved.map((s) => catalog.getDestination(s.destination_id).catch(() => null)))).filter(Boolean);
    content = html`
      <h1 class="h1" style="margin-top:28px">어디로 갈까요?</h1>
      <p class="lead">도시 이름을 검색하거나 아래에서 골라 보세요.</p>
      <h2 class="h2" style="margin-top:22px">많이 가는 도시</h2>
      <ul class="city-cards">
        ${POP_CITIES.map(([ko, en]) => html`<li><button type="button" class="city-card js-city" data-ko="${ko}" data-en="${en}"><span class="cc-img" data-img="${en}"></span><b>${ko}</b></button></li>`)}
      </ul>
      ${savedDests.length ? html`
        <h2 class="h2" style="margin-top:26px">저장한 곳</h2>
        <ul class="chip-list">${savedDests.map((d) => html`<li><a class="chip" href="#/city/${d.id}">${icon('bookmark', 16, 2)}${d.name}</a></li>`)}</ul>` : ''}
      <h2 class="h2" style="margin-top:26px">많이 가는 나라</h2>
      <ul class="chip-list">
        ${popular.map((c) => html`<li><a class="chip" href="#/explore/${c.code}"><img class="flag-sm" src="${c.flag}" alt="" width="22" height="15" onerror="this.remove()">${c.name}</a></li>`)}
      </ul>
      <details class="all-countries">
        <summary class="h2">전체 나라 (가나다순)</summary>
        <ul class="chip-list chip-list-sm">
          ${all.slice().sort((a, b) => a.name.localeCompare(b.name, 'ko')).map((c) => html`<li><a class="chip chip-sm" href="#/explore/${c.code}">${c.name}</a></li>`)}
        </ul>
      </details>`;
  }

  return {
    title: country ? country.name : '탐색',
    active: 'explore',
    body: html`<div class="page page-narrow">${search}<div id="explore-body">${content}</div></div>`,
    mount(root) {
      if (country) fillCountry(root, country);
      // 인기 도시: 사진 채우고, 누르면 그 도시 화면으로 바로
      const cardImgs = [...root.querySelectorAll('.cc-img[data-img]')];
      if (cardImgs.length) wikiImages(cardImgs.map((el) => el.dataset.img)).then((imgs) => cardImgs.forEach((el) => { const u = imgs[el.dataset.img]; if (u && !/Flag_of|Map_of|_location/i.test(u)) el.style.backgroundImage = `url("${u}")`; })).catch(() => {});
      root.querySelectorAll('.js-city').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        const { ko, en } = b.dataset;
        const [d] = await catalog.searchDestinations(ko).catch(() => []);
        const c = d ? null : (await catalog.searchCities(ko).catch(() => []))[0] || (await catalog.searchCities(en).catch(() => []))[0];
        b.disabled = false;
        if (d || c) go(`/city/${(d || c).id}`);
        else go(`/explore?q=${encodeURIComponent(ko)}`);
      }));
      const input = root.querySelector('#q');
      const results = root.querySelector('#results');
      const clear = root.querySelector('#clear');
      const body = root.querySelector('#explore-body');

      let seq = 0, timer = null;
      const draw = (v, cs, ds, cities, loading) => {
        const extra = cities || [];
        results.innerHTML = String(html`
          <ul class="result-list" aria-label="검색 결과">
            ${cs.map((c) => html`<li><a href="#/explore/${c.code}">${c.flag ? html`<img class="flag-sm" src="${c.flag}" alt="" width="24" height="16" onerror="this.remove()">` : ''}<b>${c.name}</b><span class="muted small">나라 · ${c.name_en}</span></a></li>`)}
            ${ds.map((d) => html`<li><a href="#/city/${d.id}"><b>${d.name}</b><span class="muted small">여행지 · ${d.region}</span></a></li>`)}
            ${extra.map((c) => html`<li><a href="#/city/${c.id}"><b>${c.name}</b><span class="muted small">도시 · ${c.region}${c.name_en !== c.name ? ` · ${c.name_en}` : ''}</span></a></li>`)}
            ${loading ? html`<li class="empty">도시 찾는 중…</li>` : ''}
            ${!loading && !cs.length && !ds.length && !extra.length ? html`<li class="empty">“${v}”에 맞는 나라·도시를 찾지 못했어요.</li>` : ''}
          </ul>`);
      };
      const showResults = async () => {
        const v = input.value.trim();
        clear.hidden = !v;
        const my = ++seq;
        clearTimeout(timer);
        if (!v || (country && v === country.name)) { results.innerHTML = ''; body.hidden = false; return; }
        const [cs, ds] = await Promise.all([catalog.searchCountries(v), catalog.searchDestinations(v)]);
        if (my !== seq) return;
        body.hidden = true;
        draw(v, cs, ds, [], v.length >= 2);
        if (v.length < 2) return;
        timer = setTimeout(async () => {
          const cities = await catalog.searchCities(v).catch(() => []);
          if (my === seq) draw(v, cs, ds, cities, false);
        }, 350);
      };
      input.addEventListener('input', showResults);
      clear.addEventListener('click', () => { input.value = ''; showResults(); input.focus(); });
      root.querySelector('#search-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = input.value.trim();
        const [c] = await catalog.searchCountries(v);
        if (c) return go(`/explore/${c.code}`);
        const [d] = await catalog.searchDestinations(v);
        if (d) return go(`/city/${d.id}`);
        const [city] = await catalog.searchCities(v).catch(() => []);
        if (city) go(`/city/${city.id}`);
      });
    },
  };
}

export function waves() {
  return html`<svg viewBox="0 0 358 196" preserveAspectRatio="none" aria-hidden="true"><path d="M0 150 C60 130 110 170 180 150 S300 120 358 140 L358 196 L0 196Z" fill="#BCD3DC"/><path d="M0 170 C70 155 120 185 190 168 S300 150 358 162" fill="none" stroke="#A3C2CE" stroke-width="1.5"/></svg>`;
}

async function fillInfo(root, country) {
  const set = (id, v) => { const el = root.querySelector(id); if (el) el.innerHTML = String(v); };
  const factOf = (label) => (country.facts || []).find((f) => f.label === label)?.value;
  const [info, safety] = await Promise.allSettled([countryInfo(country), countrySafety(country.code)]);
  const i = info.status === 'fulfilled' ? info.value : {};
  const sf = safety.status === 'fulfilled' ? safety.value : null;
  set('#c-intro', i.intro ? html`${i.intro}` : html`<span class="muted">${country.name_en}</span>`);
  let visa = null;
  if (sf?.visa) {
    const t = [sf.visa.visaFree === true ? '무비자' : sf.visa.visaFree === false ? '비자 필요' : '', /[0-9가-힣A-Za-z]/.test(sf.visa.text || '') ? sf.visa.text : ''].filter(Boolean).join(' ');
    visa = t || null;
  }
  const facts = [
    ['수도', i.capital],
    ['통화', i.currencies?.join(', ') || factOf('통화')],
    ['시차', i.timeDiff || factOf('시차')],
    ['인천에서', i.flight || factOf('인천에서')],
    ['언어', i.languages?.join(', ')],
    ['입국', visa || html`<a href="https://www.0404.go.kr/dev/country.mofa" target="_blank" rel="noopener">외교부에서 확인</a>`],
  ].filter(([, v]) => v);
  set('#c-facts', html`${facts.map(([l, v]) => html`<div><dt>${l}</dt><dd>${v}</dd></div>`)}`);
  if (sf?.alarm) {
    const a = ALARM[sf.alarm.level] || ALARM[0];
    set('#c-alarm', html`<div class="alarm ${a.cls}">${icon(sf.alarm.level >= 2 ? 'close' : 'check', 16, 2.4)}<b>${a.label}</b>${sf.alarm.level ? html`<span class="small">${sf.alarm.partial ? '일부 지역 · ' : ''}<a href="https://www.0404.go.kr/dev/country.mofa" target="_blank" rel="noopener">자세히</a></span>` : ''}</div>`);
  }
  const notes = ['소개: 위키백과', '수도·통화·언어: 위키데이터', '시차: 수도 시간대', '비행시간: 거리로 어림'];
  if (sf) notes.push('입국·여행경보: 외교부(공공데이터포털)');
  set('#c-src', html`${notes.join(' · ')}${safety.status === 'rejected' ? html`<br>입국·여행경보를 못 불러왔어요 (${safety.reason.message}). 공공데이터포털에서 “외교부_국가·지역별 입국허가요건”, “외교부_국가·지역별 여행경보”를 활용신청하면 자동으로 나와요.` : ''}`);
}

async function fillCountry(root, country) {
  fillInfo(root, country);
  catalog.countryImage(country).then((src) => {
    const hero = root.querySelector('#country-hero');
    if (src && hero) hero.innerHTML = String(html`<img src="${src}" alt="" class="hero-img"><span class="hero-cap">사진 · 위키미디어 공용</span>`);
  });
  const dests = await catalog.listDestinations(country.code);
  const slot = root.querySelector('#dest-slot');
  if (!slot) return;
  const anyGood = dests.some((d) => d.lat != null);
  const fromWv = dests.some((d) => d.source === 'wikivoyage');
  slot.innerHTML = String(html`
    ${anyGood ? html`<div class="legend small muted">
      <span><i class="sw on"></i>여행하기 좋은 달</span>
      <span><i class="sw"></i>우기·더위</span>
    </div>` : ''}
    ${dests.length ? '' : html`<div class="card empty-card"><b>추천 여행지를 불러오지 못했어요</b><p class="muted">인터넷 연결을 확인하고 다시 열어 보세요.</p></div>`}
    <ul class="dest-list">
      ${dests.map((d) => html`
        <li><a class="dest" href="#/city/${d.id}">
          ${d.image ? html`<img class="dest-ico dest-img" src="${d.image}" alt="" loading="lazy">` : html`<span class="dest-ico">${icon('wave', 28, 1.6)}</span>`}
          <span class="dest-body">
            <span class="dest-title"><b data-tr="name">${d.name}</b><span class="muted small">${d.region}</span></span>
            ${d.line ? html`<span class="dest-line" data-tr>${d.line}</span>` : ''}
            <span class="js-months" data-i="${dests.indexOf(d)}"></span>
          </span>
        </a></li>`)}
    </ul>
    ${fromWv ? html`<p class="hint">목록 출처: 위키보이지(Wikivoyage) · 사진: 위키미디어 공용 · 30일마다 새로 받아요. 좋은 달은 최근 10년 실제 날씨(Open-Meteo)로 계산해요 — 비가 적고 너무 덥거나 춥지 않은 달.</p>` : ''}`);

  // 여행지마다 같은 방법으로 좋은 달 계산 (한 번 받으면 1년 저장). 동시에 3곳씩.
  const queue = dests.map((d, i) => [d, i]).filter(([d]) => d.lat != null);
  const worker = async () => {
    while (queue.length) {
      const [d, i] = queue.shift();
      const cl = await catalog.getClimate(d).catch(() => null);
      const el = slot.querySelector(`.js-months[data-i="${i}"]`);
      if (el && cl) el.innerHTML = String(monthStrip(goodMonthsFromClimate(cl)));
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}
