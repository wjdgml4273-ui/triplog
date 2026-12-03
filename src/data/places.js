// 구글 장소 (Places API New): 여행지의 볼거리·식당·실내 장소 후보, 장소 사진.
// 결과는 30일간 이 기기에 저장해 같은 검색을 반복하지 않는다 (무료 사용량 절약).
import { loadGoogleMaps, hasMapsKey } from '../ui/gmap.js';
import { countUse } from './usage.js';

const TTL = 30 * 86400000;
const KEY = (k) => `ourtrip:places:v2:${k}`;
const getCache = (k) => { try { const c = JSON.parse(localStorage.getItem(KEY(k))); return c && Date.now() - c.at < TTL ? c.v : null; } catch { return null; } };
const setCache = (k, v) => { try { localStorage.setItem(KEY(k), JSON.stringify({ at: Date.now(), v })); } catch { /* 저장 공간 부족 등 */ } };

const FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'rating', 'userRatingCount', 'primaryType', 'primaryTypeDisplayName', 'types', 'photos', 'googleMapsURI', 'regularOpeningHours'];
// rating·리뷰수·영업시간은 같은 Enterprise 요금 단계라 함께 받아도 요금이 늘지 않는다

function toPlace(p) {
  let photo = null;
  try { photo = p.photos?.[0]?.getURI({ maxWidth: 640 }) || null; } catch { /* 사진 없음 */ }
  let photos = [];
  try { photos = (p.photos || []).slice(1, 4).map((x) => x.getURI({ maxWidth: 400 })).filter(Boolean); } catch { /* 없음 */ }
  return {
    gid: p.id,
    name: p.displayName,
    lat: p.location?.lat(),
    lng: p.location?.lng(),
    address: p.formattedAddress || '',
    rating: p.rating ?? null,
    reviews: p.userRatingCount ?? 0,
    type: p.primaryType || '',
    typeLabel: p.primaryTypeDisplayName || '',
    types: p.types || [],
    photo,
    photos, // 대표 사진 말고 몇 장 더 (인쇄용 상세 일정)
    url: p.googleMapsURI || null,
    hours: hoursOf(p.regularOpeningHours),
  };
}

// 영업시간: [{d:요일(0=일), o:'HHMM', c:'HHMM'}] / null(정보 없음) / 'always'(24시간)
function hoursOf(h) {
  if (!h?.periods?.length) return null;
  if (h.periods.length === 1 && !h.periods[0].close) return 'always';
  const hm = (x) => `${String(x.hour ?? 0).padStart(2, '0')}${String(x.minute ?? 0).padStart(2, '0')}`;
  return h.periods.filter((x) => x.open).map((x) => ({ d: x.open.day, o: hm(x.open), c: x.close ? hm(x.close) : '2400', cd: x.close?.day ?? x.open.day }));
}

// 그 날짜·시각에 열려 있나: true / false / null(모름)
export function openAt(p, dateIso, time) {
  if (!p?.hours) return null;
  if (p.hours === 'always') return true;
  if (!dateIso || !time) return null;
  const [y, m, d] = dateIso.split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  const t = time.replace(':', '').padStart(4, '0');
  return p.hours.some((h) => (h.d === day && t >= h.o && (h.cd !== h.d || t < h.c)) || (h.cd === day && h.cd !== h.d && t < h.c));
}
export function hoursText(p, dateIso) {
  if (!p?.hours || p.hours === 'always' || !dateIso) return p?.hours === 'always' ? '24시간' : '';
  const [y, m, d] = dateIso.split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  const today = p.hours.filter((h) => h.d === day);
  if (!today.length) return '쉬는 날';
  return today.map((h) => `${h.o.slice(0, 2)}:${h.o.slice(2)}–${h.c.slice(0, 2)}:${h.c.slice(2)}`).join(', ');
}

// 위치 범위: 원(Circle) 객체로 주고, 그래도 거부되면 사각형 범위 → 중심점 → 범위 없이 순서로 다시 시도
export async function searchWithBias(maps, Place, req, near, radius = 30000) {
  if (near?.lat == null) return Place.searchByText(req);
  const r = Math.min(radius, 50000);
  const dLat = r / 111320, dLng = r / (111320 * Math.cos((near.lat * Math.PI) / 180));
  const tries = [
    () => new maps.Circle({ center: { lat: near.lat, lng: near.lng }, radius: r }),
    () => ({ north: near.lat + dLat, south: near.lat - dLat, east: near.lng + dLng, west: near.lng - dLng }),
    () => ({ lat: near.lat, lng: near.lng }),
    () => null,
  ];
  let lastErr;
  for (const make of tries) {
    const bias = make();
    try {
      return await Place.searchByText(bias ? { ...req, locationBias: bias } : req);
    } catch (err) {
      lastErr = err;
      if (!/locationBias|LocationBias/i.test(String(err?.message || err))) throw err;
    }
  }
  throw lastErr;
}

export async function textSearch(query, { near, radius = 30000, max = 20 } = {}) {
  const ck = `q:${query}:${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : ''}:${max}`;
  const hit = getCache(ck);
  if (hit) return hit;
  const maps = await loadGoogleMaps();
  const { Place } = await maps.importLibrary('places');
  const req = { textQuery: query, fields: FIELDS, maxResultCount: max, language: 'ko' };
  countUse('place');
  const { places } = await searchWithBias(maps, Place, req, near, radius);
  const out = (places || []).map(toPlace).filter((p) => p.lat != null);
  setCache(ck, out);
  return out;
}

// 인기 점수: 평점 × 리뷰 수(로그)
export const score = (p) => (p.rating || 3.5) * Math.log10(10 + (p.reviews || 0));

const INDOOR = /museum|shopping_mall|aquarium|art_gallery|spa|movie_theater|bowling|department_store|casino|market|church|temple|cafe/;
const OUTDOOR = /beach|park|natural_feature|hiking|amusement_park|zoo|tourist_attraction|marina|garden|viewpoint|island/;
export const isIndoor = (p) => INDOOR.test([p.type, ...(p.types || [])].join(' '));
export const isOutdoor = (p) => OUTDOOR.test([p.type, ...(p.types || [])].join(' ')) && !isIndoor(p);

// 볼거리에 머무는 시간(분) 어림
export function stayMinutes(p) {
  const t = [p.type, ...(p.types || [])].join(' ');
  if (/amusement_park|water_park|theme_park|zoo/.test(t)) return 240;
  if (/beach|island/.test(t)) return 150;
  if (/museum|aquarium|shopping_mall|market/.test(t)) return 120;
  if (/spa/.test(t)) return 120;
  if (/cafe|bakery|coffee/.test(t)) return 60;
  return 90;
}

// 갈 곳 고르기 화면의 분류. q가 없는 '숨은 명소'는 다른 분류 결과에서 골라낸다.
export const CATEGORIES = [
  { key: 'see', label: '명소', q: (n) => [`top tourist attractions in ${n}`, `${n} beaches parks and viewpoints`] },
  { key: 'eat', label: '맛집', q: (n) => [`best local restaurants in ${n}`] },
  { key: 'cafe', label: '카페', q: (n) => [`best cafes and dessert in ${n}`] },
  { key: 'night', label: '야경', q: (n) => [`night market night view rooftop bar in ${n}`] },
  { key: 'kids', label: '아이와 함께', q: (n) => [`family friendly attractions for kids in ${n}`] },
  { key: 'shop', label: '쇼핑', q: (n) => [`shopping mall and local market in ${n}`] },
  { key: 'gem', label: '숨은 명소', q: (n) => [`hidden gem local favorite spots in ${n}`] },
];

// 숨은 명소: 평점은 높은데(4.5 이상) 리뷰는 적은(30~1,500) 곳. 리뷰 수가 적을수록 위로.
export const isGem = (p) => p.rating >= 4.5 && p.reviews >= 30 && p.reviews <= 1500 && !/lodging|hotel/.test(p.type);
const gemScore = (p) => p.rating * 2 - Math.log10(p.reviews);

// 한 분류의 후보 (분류마다 구글 검색 1~2번, 30일 저장)
export async function categoryCandidates(dest, cat, all = {}) {
  const near = dest.lat != null ? { lat: dest.lat, lng: dest.lng } : null;
  const name = dest.name_en || dest.name;
  const c = CATEGORIES.find((x) => x.key === cat);
  const lists = await Promise.all(c.q(name).map((q) => textSearch(q, { near, radius: 40000 })));
  const seen = new Set();
  let out = lists.flat().filter((p) => !seen.has(p.gid) && seen.add(p.gid));
  if (cat === 'see') out = out.filter((p) => !/restaurant|lodging|hotel|resort_hotel/.test(p.type));
  if (cat === 'gem') {
    const pool = [...out, ...Object.values(all).flat()];
    const s2 = new Set();
    out = pool.filter((p) => isGem(p) && !s2.has(p.gid) && s2.add(p.gid)).sort((a, b) => gemScore(b) - gemScore(a));
    return out;
  }
  return out.sort((a, b) => score(b) - score(a));
}

// 어느 장소 근처의 식당·카페 (반경 1.5km)
export async function nearbyFood(p, kind = 'eat') {
  const q = kind === 'cafe' ? 'cafe' : 'restaurant';
  const list = await textSearch(`${q} near ${p.name}`, { near: { lat: p.lat, lng: p.lng }, radius: 1500, max: 10 });
  const { haversineKm } = await import('./routes.js');
  return list.filter((x) => x.gid !== p.gid && haversineKm(p, x) <= 2.5)
    .map((x) => ({ ...x, km: Math.round(haversineKm(p, x) * 10) / 10 }))
    .sort((a, b) => score(b) - score(a));
}

// 숙소 후보: 기준점 근처 호텔·리조트
export async function nearbyStays(center, name, radius = 6000) {
  const list = await textSearch(`hotels and resorts in ${name}`, { near: center, radius, max: 20 });
  return list.filter((p) => /lodging|hotel|resort|hostel|guest_house|bed_and_breakfast/.test([p.type, ...(p.types || [])].join(' ')));
}

// 여행지 한 곳의 후보 묶음: 볼거리 / 식당 / 실내(비 오는 날 대안)
export async function cityCandidates(dest) {
  if (!hasMapsKey()) throw new Error('구글 지도 키가 필요해요');
  const near = dest.lat != null ? { lat: dest.lat, lng: dest.lng } : null;
  const name = dest.name_en || dest.name;
  const [see1, see2, eat, indoor] = await Promise.all([
    textSearch(`top tourist attractions in ${name}`, { near, radius: 40000 }),
    textSearch(`${name} beaches parks and viewpoints`, { near, radius: 40000 }),
    textSearch(`best local restaurants in ${name}`, { near, radius: 40000 }),
    textSearch(`${name} museum aquarium shopping mall spa`, { near, radius: 40000 }),
  ]);
  const seen = new Set();
  const uniq = (arr) => arr.filter((p) => !seen.has(p.gid) && seen.add(p.gid));
  const see = uniq([...see1, ...see2]).filter((p) => !/restaurant|lodging|hotel|resort_hotel/.test(p.type)).sort((a, b) => score(b) - score(a));
  return {
    see,
    eat: uniq(eat).sort((a, b) => score(b) - score(a)),
    indoor: uniq(indoor).sort((a, b) => score(b) - score(a)),
  };
}

// 이름으로 사진 한 장 (도시 화면의 "이 일정에 들어간 곳"용)
export async function photoFor(name, near) {
  const ck = `photo:${name}:${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : ''}`;
  const hit = getCache(ck);
  if (hit !== null && hit !== undefined) return hit || null;
  try {
    const [p] = await textSearch(name, { near, radius: 30000, max: 1 });
    setCache(ck, p?.photo || '');
    return p?.photo || null;
  } catch {
    return null;
  }
}

/* ---------- 장소 찾기 (목록에 없는 곳 직접 넣기) ---------- */
// 1) 이름 그대로, 여행지 근처에서  2) '이름 + 도시'  3) '이름 + 나라', 범위 없이
// 결과는 여행지에서 가까운 순. 첫 번째만 쓰지 않고 후보를 보여 줘서 고르게 한다.
export async function findPlaces(q, dest, countryName = '') {
  const near = dest?.lat != null ? { lat: dest.lat, lng: dest.lng } : null;
  const city = dest?.name_en || dest?.name || '';
  const tries = [
    () => textSearch(q, { near, radius: 50000, max: 8 }),
    () => textSearch(`${q} ${city}`.trim(), { near, radius: 50000, max: 8 }),
    () => textSearch(`${q} ${countryName}`.trim(), { max: 8 }),
  ];
  const { haversineKm } = await import('./routes.js');
  const kmOf = (p) => (near ? Math.round(haversineKm(near, p)) : null);
  const seen = new Set();
  let out = [];
  for (const run of tries) {
    const list = await run().catch(() => []);
    for (const p of list) if (!seen.has(p.gid)) { seen.add(p.gid); out.push({ ...p, km: kmOf(p) }); }
    // 여행지 근처(300km 안) 결과가 3개 모일 때까지 더 찾는다 (노보텔 → 서울 노보텔만 나오는 일 막기)
    if (out.filter((p) => p.km == null || p.km <= 300).length >= 3) break;
  }
  // 근처 결과가 하나라도 있으면 먼 곳은 아예 뺀다. 하나도 없으면(다른 나라 숙소 등) 그대로 보여 준다
  const nearOnes = out.filter((p) => p.km == null || p.km <= 300);
  return nearOnes.length ? nearOnes : out;
}

// 구글 지도 공유 링크 → 장소. 긴 링크는 바로 읽고, 짧은 링크(maps.app.goo.gl)는 서버에서 펼친다.
export const isMapsLink = (s) => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)/i.test(String(s).trim());

function parseLong(url) {
  const u = decodeURIComponent(url);
  const name = (u.match(/\/place\/([^/@?]+)/) || [])[1]?.replace(/\+/g, ' ') || null;
  const pin = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);       // 장소 핀 좌표 (가장 정확)
  const at = u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);            // 화면 중심
  const q = u.match(/[?&](?:q|query|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  const qName = !name ? (u.match(/[?&](?:q|query)=([^&]+)/) || [])[1]?.replace(/\+/g, ' ') : null;
  const c = pin || q || at;
  return { name: name || (qName && !/^-?\d/.test(qName) ? qName : null), lat: c ? Number(c[1]) : null, lng: c ? Number(c[2]) : null };
}

export async function placeFromMapsLink(link) {
  let url = String(link).trim();
  if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(url)) {
    const r = await fetch(`/api/resolve?u=${encodeURIComponent(url)}`);
    if (!r.ok) throw new Error('링크를 열지 못했어요. 구글 지도에서 다시 공유해 보세요.');
    url = (await r.json()).url;
  }
  const g = parseLong(url);
  if (!g.name && g.lat == null) throw new Error('이 링크에서 장소를 찾지 못했어요.');
  // 구글 장소 정보(사진·평점·영업시간)를 붙인다: 좌표 바로 근처에서 이름으로 검색
  if (g.name) {
    const near = g.lat != null ? { lat: g.lat, lng: g.lng } : null;
    const [p] = await textSearch(g.name, { near, radius: 300, max: 1 }).catch(() => []);
    if (p) return p;
  }
  if (g.lat == null) throw new Error('이 링크에는 위치가 없어요. 구글 지도에서 장소를 연 뒤 공유해 주세요.');
  return { gid: `pin:${g.lat.toFixed(5)},${g.lng.toFixed(5)}`, name: g.name || '지도에서 고른 곳', lat: g.lat, lng: g.lng, type: 'point_of_interest', types: [], typeLabel: '직접 넣은 곳', rating: null, reviews: 0, photo: null, url, hours: null };
}

// 이동 어림: 1.2km까지 도보(분당 80m), 그 이상 차(시내 평균 시속 25km + 5분)
export function travelHint(km) {
  if (km == null) return '';
  if (km <= 1.2) return `도보 ${Math.max(1, Math.round((km * 1000) / 80))}분`;
  return `차 ${Math.round((km / 25) * 60 + 5)}분`;
}
