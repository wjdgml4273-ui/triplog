// 전 세계 도시·섬 검색 — 위키데이터 (무료·키 없음). 한글로 쳐도 찾는다 ("다낭", "교토", "발리").
// 고른 도시는 id "wd-Q1234"로 여행지가 되고, 정보는 30일간 이 기기에 저장.
const KEY = (id) => `ourtrip:city:v1:${id}`;
const TTL = 30 * 86400000;

async function getJson(url, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

// 사람이 사는 곳(도시·마을) 또는 섬·관광지인 것만, 나라 코드·좌표가 있는 것
async function details(ids) {
  if (!ids.length) return [];
  const q = `SELECT ?item ?ko ?en ?coord ?iso ?countryKo ?pop WHERE {
    VALUES ?item { ${ids.map((i) => `wd:${i}`).join(' ')} }
    ?item wdt:P625 ?coord; wdt:P17 ?country.
    ?country wdt:P297 ?iso.
    { ?item wdt:P31/wdt:P279* wd:Q486972 } UNION { ?item wdt:P31/wdt:P279* wd:Q23442 } UNION { ?item wdt:P31/wdt:P279* wd:Q1200957 }
    OPTIONAL { ?item rdfs:label ?ko FILTER(lang(?ko) = "ko") }
    OPTIONAL { ?item rdfs:label ?en FILTER(lang(?en) = "en") }
    OPTIONAL { ?country rdfs:label ?countryKo FILTER(lang(?countryKo) = "ko") }
    OPTIONAL { ?item wdt:P1082 ?pop }
  }`;
  const data = await getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, 12000);
  const seen = new Map();
  for (const r of data.results.bindings) {
    const id = r.item.value.split('/').pop();
    if (seen.has(id)) continue;
    const m = r.coord.value.match(/Point\(([-\d.]+) ([-\d.]+)\)/);
    seen.set(id, {
      id: `wd-${id}`,
      qid: id,
      country: r.iso.value,
      name: r.ko?.value || r.en?.value || id,
      name_en: r.en?.value || r.ko?.value || id,
      region: r.countryKo?.value || r.iso.value,
      lat: m ? Number(m[2]) : null,
      lng: m ? Number(m[1]) : null,
      pop: r.pop ? Number(r.pop.value) : 0,
    });
  }
  return ids.map((i) => seen.get(i)).filter(Boolean);
}

export async function searchCities(q) {
  const text = String(q || '').trim();
  if (text.length < 2) return [];
  const s = await getJson('https://www.wikidata.org/w/api.php?' + new URLSearchParams({
    action: 'wbsearchentities', search: text, language: 'ko', uselang: 'ko', type: 'item', limit: '12', format: 'json', origin: '*',
  }));
  const ids = (s.search || []).map((x) => x.id);
  const found = await details(ids);
  found.forEach((c) => { try { localStorage.setItem(KEY(c.id), JSON.stringify({ at: Date.now(), v: c })); } catch { /* 공간 부족 */ } });
  return found.slice(0, 6);
}

export async function getCity(id) {
  try {
    const c = JSON.parse(localStorage.getItem(KEY(id)));
    if (c && Date.now() - c.at < TTL) return c.v;
  } catch { /* 새로 */ }
  const [c] = await details([id.replace(/^wd-/, '')]);
  if (c) localStorage.setItem(KEY(id), JSON.stringify({ at: Date.now(), v: c }));
  return c || null;
}

// 한국어 위키백과 첫 두 문장 (도시 소개)
export async function cityIntro(name) {
  try {
    const d = await getJson('https://ko.wikipedia.org/w/api.php?' + new URLSearchParams({
      action: 'query', prop: 'extracts', exintro: '1', explaintext: '1', exsentences: '2', redirects: '1', titles: name, format: 'json', origin: '*', formatversion: '2',
    }));
    return (d?.query?.pages?.[0]?.extract || '').replace(/\s*\([^)]*\)/g, '').trim();
  } catch { return ''; }
}
