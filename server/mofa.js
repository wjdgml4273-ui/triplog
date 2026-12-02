// 외교부 공공데이터 (공공데이터포털, 회사 ERP와 같은 키)
//  - 국가·지역별 입국허가요건 (EntranceVisaService2)
//  - 여행경보 (TravelAlarmService2)
// 공공데이터포털에서 두 API를 각각 '활용신청'해야 응답이 온다. 신청 전이면 오류를 돌려주고 화면은 외교부 사이트 링크로 대신한다.
const BASE = 'https://apis.data.go.kr/1262000';

async function call(path, iso, key) {
  const q = `serviceKey=${key}&returnType=JSON&numOfRows=10&pageNo=1&${encodeURIComponent('cond[country_iso_alp2::EQ]')}=${encodeURIComponent(iso)}`;
  const res = await fetch(`${BASE}/${path}?${q}`);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`외교부 API 응답 오류 (${res.status}) — 공공데이터포털에서 활용신청했는지 확인`); }
  const code = data?.header?.resultCode ?? data?.response?.header?.resultCode;
  if (code && code !== '00' && code !== '0') throw new Error(`외교부 API: ${data?.header?.resultMsg || data?.response?.header?.resultMsg || code}`);
  let items = data?.data ?? data?.response?.body?.items?.item ?? data?.body?.items?.item ?? [];
  if (!Array.isArray(items)) items = [items];
  return items;
}

const pick = (o, re) => Object.entries(o || {}).filter(([k, v]) => re.test(k) && v != null && String(v).trim()).map(([, v]) => String(v).trim());

export async function fetchCountrySafety(iso, key) {
  if (!key) throw new Error('공공데이터포털 키가 없어요');
  const [visa, alarm] = await Promise.allSettled([call('EntranceVisaService2/getEntranceVisaList2', iso, key), call('TravelAlarmService2/getTravelAlarmList2', iso, key)]);
  const out = { iso, visa: null, alarm: null, errors: [] };
  if (visa.status === 'fulfilled' && visa.value[0]) {
    const v = visa.value[0];
    // 일반여권 기준 무비자 여부와 기간
    const yn = v.gnrl_pspt_visa_yn ?? v.have_yn ?? null;
    const cn = v.gnrl_pspt_visa_cn ?? pick(v, /visa_cn|cn$/)[0] ?? '';
    out.visa = { visaFree: yn ? String(yn).toUpperCase() === 'Y' : null, text: cn, remark: v.remark || v.nvisa_entry_evdc_cn || '' };
  } else if (visa.status === 'rejected') out.errors.push(visa.reason.message);
  if (alarm.status === 'fulfilled' && alarm.value.length) {
    const levels = alarm.value.map((a) => Number(a.alarm_lvl ?? a.alarm_level ?? a.lvl)).filter((n) => n > 0);
    out.alarm = { level: levels.length ? Math.max(...levels) : 0, partial: levels.length > 0 && alarm.value.some((a) => /일부|region|area/i.test(JSON.stringify(a))), raw: alarm.value.slice(0, 3).map((a) => a.remark || a.region_ty || '').filter(Boolean) };
  } else if (alarm.status === 'fulfilled') out.alarm = { level: 0 };
  else out.errors.push(alarm.reason.message);
  return out;
}

export function parseIso(url) {
  const iso = new URL(url, 'http://x').searchParams.get('iso');
  return /^[A-Z]{2}$/.test(iso || '') ? iso : null;
}
