// 나라 개요 — 모든 나라를 같은 방식으로 (손으로 적은 값 없음)
//  소개: 한국어 위키백과 첫 문단 · 수도·통화·언어·수도 좌표: 위키데이터
//  시차: 수도 좌표의 시간대(Open-Meteo) · 비행시간: 인천~수도 거리로 어림
//  입국·여행경보: 외교부 공공데이터 (/api/country-safety, 서버에서 키 사용)
// 30일간 이 기기에 저장 (입국·경보는 7일)
import { haversineKm } from './routes.js';

const KEY = (c) => `ourtrip:cinfo:v1:${c}`;
const SKEY = (c) => `ourtrip:csafe:v1:${c}`;
const ICN = { lat: 37.46, lng: 126.44 };
const get = (k, ttl) => { try { const c = JSON.parse(localStorage.getItem(k)); return c && Date.now() - c.at < ttl ? c.v : null; } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify({ at: Date.now(), v })); } catch { /* 공간 부족 */ } };

async function getJson(url, ms = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

async function wikidata(code) {
  const q = `SELECT ?capLabel ?coord ?curLabel ?curCode ?langLabel WHERE {
    ?c wdt:P297 "${code}".
    OPTIONAL { ?c wdt:P36 ?cap. OPTIONAL { ?cap wdt:P625 ?coord. } }
    OPTIONAL { ?c wdt:P38 ?cur. OPTIONAL { ?cur wdt:P498 ?curCode. } }
    OPTIONAL { ?c wdt:P37 ?lang. }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "ko,en". }
  } LIMIT 60`;
  const data = await getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`);
  const rows = data.results.bindings;
  const uniq = (f) => [...new Set(rows.map(f).filter(Boolean))];
  const caps = uniq((r) => r.capLabel?.value);
  const coord = rows.map((r) => r.coord?.value).find(Boolean);
  const m = coord && coord.match(/Point\(([-\d.]+) ([-\d.]+)\)/);
  const cur = uniq((r) => (r.curLabel?.value ? `${r.curLabel.value}${r.curCode?.value ? ` (${r.curCode.value})` : ''}` : null));
  return {
    capital: caps[0] || null,
    capLat: m ? Number(m[2]) : null,
    capLng: m ? Number(m[1]) : null,
    currencies: cur.slice(0, 2),
    languages: uniq((r) => r.langLabel?.value).filter((l) => !/^Q\d+$/.test(l)).slice(0, 3),
  };
}

async function koIntro(name) {
  const data = await getJson('https://ko.wikipedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', prop: 'extracts', exintro: '1', explaintext: '1', exsentences: '3', redirects: '1', titles: name, format: 'json', origin: '*', formatversion: '2',
  }));
  const text = data?.query?.pages?.[0]?.extract || '';
  return text.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
}

async function utcOffsetHours(lat, lng) {
  const data = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&timezone=auto&forecast_days=1&daily=weather_code`);
  return data.utc_offset_seconds / 3600;
}

const diffText = (h) => {
  const d = Math.round((h - 9) * 10) / 10;
  if (d === 0) return '없음';
  const abs = Math.abs(d);
  const hh = Number.isInteger(abs) ? `${abs}시간` : `${Math.floor(abs)}시간 ${Math.round((abs % 1) * 60)}분`;
  return d < 0 ? `한국보다 ${hh} 늦음` : `한국보다 ${hh} 빠름`;
};
const flightText = (km) => {
  if (km < 300) return '가까움';
  const h = km / 800 + 0.6;
  return `직항 약 ${h < 10 ? Math.round(h * 2) / 2 : Math.round(h)}시간 (거리 어림)`;
};

export async function countryInfo(country) {
  const hit = get(KEY(country.code), 30 * 86400000);
  if (hit) return hit;
  const [wd, intro] = await Promise.allSettled([wikidata(country.code), koIntro(country.name)]);
  const w = wd.status === 'fulfilled' ? wd.value : {};
  const info = {
    intro: intro.status === 'fulfilled' ? intro.value : '',
    capital: w.capital || null,
    currencies: w.currencies || [],
    languages: w.languages || [],
    timeDiff: null,
    flight: null,
  };
  if (w.capLat != null) {
    info.flight = flightText(haversineKm(ICN, { lat: w.capLat, lng: w.capLng }));
    try { info.timeDiff = diffText(await utcOffsetHours(w.capLat, w.capLng)); } catch { /* 없음 */ }
  }
  if (wd.status === 'fulfilled' || info.intro) put(KEY(country.code), info);
  return info;
}

export async function countrySafety(code) {
  const hit = get(SKEY(code), 7 * 86400000);
  if (hit) return hit;
  const res = await fetch(`/api/country-safety?iso=${code}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.iso) throw new Error(body.error || `HTTP ${res.status}`);
  if (body.visa || body.alarm) put(SKEY(code), body);
  return body;
}

export const ALARM = {
  0: { label: '여행경보 없음', cls: 'al-0' },
  1: { label: '1단계 여행유의', cls: 'al-1' },
  2: { label: '2단계 여행자제', cls: 'al-2' },
  3: { label: '3단계 출국권고', cls: 'al-3' },
  4: { label: '4단계 여행금지', cls: 'al-4' },
};
