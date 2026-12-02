// 참고 정보(나라·여행지·추천 일정) 조회.
// 나라 기본 정보는 REST Countries, 기후는 Open-Meteo에서 받아 기기에 저장한다.
// 여행지 목록은 위키보이지·위키데이터, 일정은 고른 장소로 자동 짜기(planner.js).
import { allCountries, baseCountries } from './countries-api.js';
import { getClimate } from './climate.js';
import { wikivoyageDestinations, wikiImages } from './wikivoyage.js';
import { searchCities, getCity, cityIntro } from './cities.js';

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

// 처음 화면에 보여 줄 나라 (한국인이 많이 가는 순서)와 검색용 다른 이름
export const POPULAR = ['JP', 'VN', 'TH', 'TW', 'PH', 'CN', 'SG', 'US'];
const ALIASES = { VN: ['월남'], TH: ['타이'], US: ['미국', '미합중국'], GB: ['영국'], TW: ['대만'], CN: ['중국'] };

function merge(api) {
  return {
      ...api,
      intro: null,
      facts: [
        api.capital && { label: '수도', value: api.capital },
        api.currencies?.length && { label: '통화', value: api.currencies.join(', ') },
        api.languages?.length && { label: '언어', value: api.languages.join(', ') },
      ].filter(Boolean),
      aliases: ALIASES[api.code] || [],
      updated_at: null,
    };
}

export const catalog = {
  getClimate,
  async searchCountries(q) {
    const k = norm(q);
    allCountries(); // 상세 정보는 뒤에서 받아 둔다 (검색은 기다리지 않음)
    const api = baseCountries();
    const list = api.map(merge);
    if (!k) return POPULAR.map((c) => list.find((x) => x.code === c)).filter(Boolean);
    return list
      .filter((c) => [c.name, c.name_en, c.code, ...(c.aliases || [])].some((v) => norm(v).includes(k)))
      .sort((a, b) => Number(norm(b.name).startsWith(k)) - Number(norm(a.name).startsWith(k)))
      .slice(0, 8);
  },
  // 도시 이름으로도 찾을 수 있게 (예: "푸꾸옥" → 베트남의 푸꾸옥)
  // 전 세계 도시·섬 (위키데이터)
  searchCities,
  async searchDestinations() { return []; },
  async getCountry(code) {
    const c = String(code).toUpperCase();
    const api = (await allCountries()).find((x) => x.code === c);
    return api ? merge(api) : null;
  },
  // 위키보이지 추천 목록 (전 세계 같은 방식)
  async listDestinations(code) {
    const country = await this.getCountry(String(code).toUpperCase());
    return country ? wikivoyageDestinations(country) : [];
  },
  async getDestination(id) {
    if (String(id).startsWith('wd-')) {
      const c = await getCity(id);
      if (!c) return null;
      const [imgs, intro] = await Promise.all([wikiImages([c.name_en]), cityIntro(c.name)]);
      return {
        ...c, airport: null, good: null, peak: [], line: intro, intro, image: imgs[c.name_en] || null, source: 'wikidata',
        source_url: `https://en.wikivoyage.org/wiki/${encodeURIComponent(c.name_en.replace(/ /g, '_'))}`,
      };
    }
    const m = String(id).match(/^wv-([a-z]{2})-/);
    if (!m) return null;
    const country = await this.getCountry(m[1]);
    return (await wikivoyageDestinations(country)).find((d) => d.id === id) || null;
  },
  async countryImage(country) {
    const t = String(country.name_en || '').replace(/\s*\(.*\)\s*/, '');
    const bad = (u) => !u || /Flag_of|Coat_of_arms|Emblem_of|Map_of|_location_|Orthographic/i.test(u);
    const first = (await wikiImages([t]))[t];
    if (!bad(first)) return first;
    // 국기·지도 그림이면 관광 문서 사진으로
    const alt = [`Tourism in ${t}`, `Geography of ${t}`];
    const imgs = await wikiImages(alt);
    return alt.map((x) => imgs[x]).find((u) => !bad(u)) || null;
  },
  // 미리 짜 둔 일정은 없다. 모든 여행지가 '갈 곳 고르기 → 자동 짜기'로 같은 길을 간다.
  async getPlan() { return null; },
};

// 월별 기후로 "여행하기 좋은 달" 추정 (위키보이지 여행지처럼 정보가 없을 때)
//   비가 적고(월 120mm 이하) 너무 덥거나 춥지 않은(낮 최고 15~33°) 달
export function goodMonthsFromClimate(cl) {
  if (!cl) return [];
  return cl.rain.map((r, i) => (r <= 120 && cl.hi[i] >= 15 && cl.hi[i] <= 33 ? i + 1 : null)).filter(Boolean);
}
