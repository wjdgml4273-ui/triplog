// 전 세계 나라 목록.
// 이름: 브라우저에 내장된 Intl.DisplayNames(한국어·영어) → 인터넷 없이도 항상 검색된다.
// 국기: flagcdn.com (무료 이미지 CDN)
// 수도·통화·언어: REST Countries에서 받을 수 있으면 덧붙인다 (실패해도 검색은 된다).
const ISO = (
  'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

const LANG_KO = {
  Vietnamese: '베트남어', Japanese: '일본어', Thai: '태국어', English: '영어', Chinese: '중국어', Korean: '한국어',
  French: '프랑스어', Spanish: '스페인어', German: '독일어', Italian: '이탈리아어', Malay: '말레이어',
  Indonesian: '인도네시아어', Filipino: '필리핀어', Khmer: '크메르어', Lao: '라오어', Portuguese: '포르투갈어',
};
const EXTRA_KEY = 'ourtrip:countries-extra:v1';
const TTL = 30 * 86400000;

let base = null;
export function baseCountries() {
  if (base) return base;
  const ko = new Intl.DisplayNames(['ko'], { type: 'region' });
  const en = new Intl.DisplayNames(['en'], { type: 'region' });
  base = ISO.map((code) => ({
    code,
    name: ko.of(code),
    name_en: en.of(code),
    flag: `https://flagcdn.com/${code.toLowerCase()}.svg`,
    flagAlt: '',
    capital: null, currencies: [], languages: [],
  })).filter((c) => c.name && c.name !== c.code);
  return base;
}

// REST Countries 정보(수도·통화·언어)를 덧붙인 목록. 못 받으면 이름·국기만.
let merged = null;
let extraTried = false;
export async function allCountries() {
  if (merged) return merged;
  const list = baseCountries();
  const extra = await loadExtra();
  merged = extra ? list.map((c) => ({ ...c, ...(extra[c.code] || {}) })) : list;
  return merged;
}

async function loadExtra() {
  try {
    const c = JSON.parse(localStorage.getItem(EXTRA_KEY));
    if (c && Date.now() - c.at < TTL) return c.map;
  } catch { /* 새로 받는다 */ }
  if (extraTried) return null;
  extraTried = true;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch('https://restcountries.com/v3.1/all?fields=cca2,capital,currencies,languages', { signal: ctrl.signal });
    if (!res.ok) throw new Error(`REST Countries ${res.status}`);
    const map = {};
    for (const r of await res.json()) {
      if (!r.cca2) continue;
      map[r.cca2] = {
        capital: r.capital?.[0] || null,
        currencies: Object.entries(r.currencies || {}).map(([k, v]) => `${v.name} (${k})`),
        languages: Object.values(r.languages || {}).map((l) => LANG_KO[l] || l),
      };
    }
    localStorage.setItem(EXTRA_KEY, JSON.stringify({ at: Date.now(), map }));
    return map;
  } catch (err) {
    console.warn('나라 상세 정보(REST Countries)를 못 받았어요. 이름·국기만 씁니다.', err);
    return null;
  } finally {
    clearTimeout(t);
  }
}
