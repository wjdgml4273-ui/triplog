// 인쇄용 상세 일정: 장소마다 대표 사진 + 작은 사진 + 개요(위키백과) + 평점·영업시간·주소
//   사진·평점: 구글 Places (이미 쓰는 검색 그대로, 결과는 캐시)
//   개요: 위키백과 요약 (무료) → 외국어면 앱 번역으로 한국어
import { textSearch } from './places.js';

const KEY = 'triplog:det:v2'; // v2: 개요(위키백과)는 빼고 사진·평점만
let mem = null;
const load = () => { if (!mem) { try { mem = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { mem = {}; } } return mem; };
const save = () => { try { const e = Object.entries(mem); localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(e.slice(-300)))); } catch { /* 가득 참 */ } };

const km = (a, b) => {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

// 위키백과: 이름으로 찾고, 좌표가 있으면 장소에서 5km 안일 때만 쓴다 (동명이인 막기)
async function wikiSummary(name, at) {
  for (const lang of ['ko', 'en']) {
    try {
      const s = await fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=1&format=json&origin=*`).then((r) => r.json());
      const title = s?.query?.search?.[0]?.title;
      if (!title) continue;
      const sum = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`).then((r) => r.json());
      if (!sum?.extract || sum.type === 'disambiguation') continue;
      if (at && sum.coordinates && km(at, { lat: sum.coordinates.lat, lng: sum.coordinates.lon }) > 5) continue;
      if (!sum.coordinates && lang === 'en') continue; // 좌표 없는 영문 문서는 엉뚱한 경우가 많다
      const text = sum.extract.split(/(?<=[.!?。])\s+/).slice(0, 3).join(' ');
      return { text: text.length > 320 ? `${text.slice(0, 317)}…` : text, lang, src: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}` };
    } catch { /* 다음 언어로 */ }
  }
  return null;
}

export async function stopDetails(stop, { wiki = false } = {}) {
  const at = stop.lat != null ? { lat: stop.lat, lng: stop.lng } : null;
  const k = `${stop.name}|${at ? `${at.lat.toFixed(3)},${at.lng.toFixed(3)}` : ''}`;
  const c = load();
  if (c[k]) return c[k];
  let p = null;
  try { p = (await textSearch(stop.name, { near: at, radius: 3000, max: 1 }))[0] || null; } catch { /* 지도 키 없음 등 */ }
  if (p && at && km(at, p) > 5) p = null;
  const w = wiki ? await wikiSummary(stop.name, at || (p ? { lat: p.lat, lng: p.lng } : null)) : null;
  const out = {
    photo: p?.photo || null,
    photos: p?.photos?.length ? p.photos : [],
    rating: p?.rating ?? null,
    reviews: p?.reviews ?? 0,
    type: p?.typeLabel || '',
    address: p?.address || '',
    hours: p?.hours || null, // 그날 영업시간은 화면에서 hoursText로
    url: p?.url || null,
    summary: w?.text || '',
    summaryLang: w?.lang || null,
    summarySrc: w?.src || null,
  };
  c[k] = out;
  save();
  return out;
}
