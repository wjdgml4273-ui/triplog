// 나라별 추천 여행지 — 위키보이지(Wikivoyage, 무료·키 없음)의 "Cities", "Other destinations" 목록.
// 한글 이름·대표 사진·좌표는 위키백과, 한 줄 소개는 한국어 위키백과 첫 문장(없으면 위키보이지 영문 설명).
// 나라별로 30일간 이 기기에 저장한다 (캐시 원칙).
const KEY = (code) => `ourtrip:wv:v2:${code}`; // v2: 도시 국가(싱가포르 등)는 나라 전체를 한 여행지로
const TTL = 30 * 86400000;
const failed = new Set();

const api = async (host, params) => {
  const url = `https://${host}/w/api.php?` + new URLSearchParams({ format: 'json', origin: '*', ...params });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`${host} ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
};

// 위키 문법 걷어내기
const clean = (s) => String(s || '')
  .replace(/\{\{[^{}]*\}\}/g, '')
  .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
  .replace(/\[https?:[^\s\]]+\s?([^\]]*)\]/g, '$1')
  .replace(/'''?/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function section(wikitext, title) {
  const re = new RegExp(`^==\\s*${title}\\s*==\\s*$`, 'mi');
  const m = wikitext.match(re);
  if (!m) return '';
  const rest = wikitext.slice(m.index + m[0].length);
  const next = rest.search(/^==[^=]/m);
  return next >= 0 ? rest.slice(0, next) : rest;
}

function parseList(text, kind) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!/^\*[^*]/.test(line)) continue;
    let title = null, label = null, lat = null, lng = null, desc = '';
    const marker = line.match(/\{\{\s*marker([^}]*)\}\}/i);
    if (marker) {
      const nm = marker[1].match(/name\s*=\s*\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/);
      if (nm) { title = nm[1].trim(); label = (nm[2] || nm[1]).trim(); }
      lat = Number((marker[1].match(/\blat\s*=\s*(-?[\d.]+)/) || [])[1]) || null;
      lng = Number((marker[1].match(/\blong\s*=\s*(-?[\d.]+)/) || [])[1]) || null;
      desc = line.slice(line.indexOf(marker[0]) + marker[0].length);
    } else {
      const link = line.match(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/);
      if (!link) continue;
      title = link[1].trim(); label = (link[2] || link[1]).trim();
      desc = line.slice(line.indexOf(link[0]) + link[0].length);
    }
    if (!title || /^(file|image|category):/i.test(title)) continue;
    desc = clean(desc.replace(/^\s*[—–-]+\s*/, '').replace(/^\s*[,:]\s*/, ''));
    out.push({ title, label, lat, lng, desc, kind });
  }
  return out;
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function wikivoyageDestinations(country) {
  const code = country.code;
  try {
    const c = JSON.parse(localStorage.getItem(KEY(code)));
    if (c && Date.now() - c.at < TTL) return c.list;
  } catch { /* 새로 받는다 */ }
  if (failed.has(code)) return [];

  try {
    const page = String(country.name_en || '').replace(/\s*\(.*\)\s*/, '').trim();
    const parsed = await api('en.wikivoyage.org', { action: 'parse', page, prop: 'wikitext', redirects: '1', formatversion: '2' });
    const wt = parsed?.parse?.wikitext || '';
    let items = [...parseList(section(wt, 'Cities'), 'city'), ...parseList(section(wt, 'Other destinations'), 'other')].slice(0, 20);
    // 싱가포르·홍콩·마카오처럼 나라가 곧 도시인 곳은 도시 목록이 없다 → 나라 전체를 여행지 하나로
    const cityState = !items.length || ['SG', 'HK', 'MO', 'MC', 'VA', 'SM', 'BH', 'MT'].includes(code);
    if (cityState) items = [{ title: page, label: page, lat: null, lng: null, desc: '', kind: 'whole' }, ...items.filter((i) => i.title !== page)].slice(0, 20);

    // 한글 이름·사진·좌표 (영문 위키백과 한 번에)
    const wp = await api('en.wikipedia.org', {
      action: 'query', titles: items.map((i) => i.title).join('|'), prop: 'pageimages|langlinks|coordinates',
      piprop: 'thumbnail', pithumbsize: '640', lllang: 'ko', lllimit: '50', redirects: '1', formatversion: '2',
    });
    const norm = Object.fromEntries((wp?.query?.normalized || []).map((n) => [n.from, n.to]));
    const redir = Object.fromEntries((wp?.query?.redirects || []).map((n) => [n.from, n.to]));
    const pages = Object.fromEntries((wp?.query?.pages || []).map((p) => [p.title, p]));
    const look = (t) => pages[redir[norm[t] || t] || norm[t] || t] || {};

    // 한국어 첫 문장
    const koTitles = items.map((i) => look(i.title).langlinks?.[0]?.title).filter(Boolean);
    let koExtract = {};
    if (koTitles.length) {
      try {
        const ko = await api('ko.wikipedia.org', { action: 'query', titles: koTitles.slice(0, 20).join('|'), prop: 'extracts', exintro: '1', explaintext: '1', exsentences: '1', redirects: '1', formatversion: '2' });
        koExtract = Object.fromEntries((ko?.query?.pages || []).map((p) => [p.title, (p.extract || '').trim()]));
      } catch { /* 영문 설명으로 */ }
    }

    const list = items.map((i, n) => {
      const p = look(i.title);
      const koTitle = p.langlinks?.[0]?.title || null;
      const name = (koTitle || i.label).replace(/\s*\(.*\)$/, '');
      const ex = koTitle && koExtract[koTitle] ? koExtract[koTitle].replace(/\s*\([^)]*\)/g, '').slice(0, 90) : '';
      return {
        id: `wv-${code.toLowerCase()}-${slug(i.title)}`,
        country: code,
        name,
        name_en: i.label,
        region: i.kind === 'city' ? '도시' : i.kind === 'whole' ? '도시 전체' : '여행지',
        airport: null,
        line: ex || i.desc || '',
        good: null,
        peak: [],
        lat: i.lat ?? p.coordinates?.[0]?.lat ?? null,
        lng: i.lng ?? p.coordinates?.[0]?.lon ?? null,
        image: /Flag_of|Coat_of_arms|Emblem_of/i.test(p.thumbnail?.source || '') ? null : p.thumbnail?.source || null,
        popularity: 100 + n,
        intro: ex || i.desc || '',
        source: 'wikivoyage',
        source_url: `https://en.wikivoyage.org/wiki/${encodeURIComponent(i.title.replace(/ /g, '_'))}`,
      };
    });
    localStorage.setItem(KEY(code), JSON.stringify({ at: Date.now(), list }));
    return list;
  } catch (err) {
    failed.add(code);
    console.warn('위키보이지 여행지를 못 받았어요', err);
    return [];
  }
}

// 대표 사진 (나라·샘플 여행지용): 영문 위키백과 문서 이름으로 찾는다
const IMG_KEY = 'ourtrip:img:v1';
export async function wikiImages(titles) {
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(IMG_KEY)) || {}; } catch { /* 없음 */ }
  const need = titles.filter((t) => t && !(t in cache));
  if (need.length) {
    try {
      const wp = await api('en.wikipedia.org', { action: 'query', titles: need.join('|'), prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '1000', redirects: '1', formatversion: '2' });
      const norm = Object.fromEntries((wp?.query?.normalized || []).map((n) => [n.from, n.to]));
      const redir = Object.fromEntries((wp?.query?.redirects || []).map((n) => [n.from, n.to]));
      const pages = Object.fromEntries((wp?.query?.pages || []).map((p) => [p.title, p]));
      for (const t of need) {
        const p = pages[redir[norm[t] || t] || norm[t] || t];
        cache[t] = p?.thumbnail?.source || null;
      }
      localStorage.setItem(IMG_KEY, JSON.stringify(cache));
    } catch { /* 사진 없이 */ }
  }
  return Object.fromEntries(titles.map((t) => [t, cache[t] || null]));
}

// 도시 문서의 볼거리·할거리 목록 ({{see|…}}, {{do|…}}) — 여행자가 직접 적은 추천이라 '숨은 명소' 후보로 쓴다.
// 좌표가 있는 것만. 30일 저장.
export async function wikivoyageListings(dest) {
  const page = String(dest.name_en || '').trim();
  if (!page) return [];
  const k = `ourtrip:wvl:v1:${page}`;
  try { const c = JSON.parse(localStorage.getItem(k)); if (c && Date.now() - c.at < TTL) return c.list; } catch { /* 새로 */ }
  try {
    const parsed = await api('en.wikivoyage.org', { action: 'parse', page, prop: 'wikitext', redirects: '1', formatversion: '2' });
    const wt = parsed?.parse?.wikitext || '';
    const list = [];
    for (const m of wt.matchAll(/\{\{\s*(see|do)\s*\|([\s\S]*?)\}\}/gi)) {
      const f = {};
      for (const part of m[2].split(/\|(?![^[]*\]\])/)) {
        const i = part.indexOf('=');
        if (i > 0) f[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
      }
      const lat = Number(f.lat), lng = Number(f.long);
      if (!f.name || !lat || !lng) continue;
      list.push({
        gid: `wv:${slug(f.name)}`, name: clean(f.name), lat, lng, source: 'wikivoyage',
        typeLabel: m[1].toLowerCase() === 'see' ? '볼거리 (위키보이지)' : '할거리 (위키보이지)',
        desc: clean(f.content || '').slice(0, 120), rating: null, reviews: 0, type: m[1].toLowerCase() === 'see' ? 'tourist_attraction' : 'point_of_interest',
        types: [], photo: null, url: f.url || `https://en.wikivoyage.org/wiki/${encodeURIComponent(page.replace(/ /g, '_'))}`, hours: null,
      });
    }
    localStorage.setItem(k, JSON.stringify({ at: Date.now(), list: list.slice(0, 40) }));
    return list.slice(0, 40);
  } catch { return []; }
}
