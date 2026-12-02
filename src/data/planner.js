// 자동 일정 짜기 (AI 없이 계산으로, 비용 0원)
//  1) 고른 볼거리를 가까운 것끼리 날짜 수만큼 묶는다 (k-평균 묶기)
//  2) 하루 안에서는 숙소에서 출발해 가까운 순서로 돈다
//  3) 머무는 시간·이동 시간을 더해 시간을 매기고, 11:30 이후 첫 틈에 점심, 18:30 무렵 저녁은 그때 위치에서 가까운 평점 높은 식당
//  4) 하루 시간을 넘는 곳은 다른 날로 옮기고, 그래도 안 되면 "못 넣은 곳"으로 알려 준다
//  5) 바깥 장소에는 가까운 실내 장소를 "비 오면" 대안으로
//  6) 야경 장소는 저녁 뒤에, 찜한 식당은 가까우면(5km) 먼저, 영업시간이 안 맞으면 표시
import { haversineKm, estimateLeg } from './routes.js';
import { stayMinutes, isOutdoor, openAt, hoursText } from './places.js';
import { addDays } from '../ui/util.js';

const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const toTime = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const round15 = (m) => Math.ceil(m / 15) * 15;
const DAY_END = toMin('19:00');      // 볼거리는 이때까지 (그 뒤는 저녁)

// 하루에 쓸 수 있는 관광 시간(분)
function dayBudget(i, days, arrive, depart) {
  if (days === 1) return Math.max(0, toMin(depart) - toMin(arrive) - 120);
  if (i === 0) return Math.max(0, DAY_END - toMin(arrive) - 60);
  if (i === days - 1) return Math.max(0, toMin(depart) - toMin('09:00') - 60);
  return DAY_END - toMin('09:00') - 60; // 점심 1시간 빼고
}
export function recommendedCount(days, arrive = '15:00', depart = '12:00') {
  let total = 0;
  for (let i = 0; i < days; i++) total += Math.floor(dayBudget(i, days, arrive, depart) / 130);
  return Math.max(1, total);
}

const key = (p) => p.gid || p.name;
const centroid = (arr) => ({ lat: arr.reduce((s, p) => s + p.lat, 0) / arr.length, lng: arr.reduce((s, p) => s + p.lng, 0) / arr.length });

function nearest(from, list, used) {
  let best = null, bd = Infinity;
  for (const p of list) {
    if (used?.has(key(p))) continue;
    const d = haversineKm(from, p);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

function orderNearest(start, spots) {
  const left = spots.slice();
  const out = [];
  let cur = start;
  while (left.length) {
    let bi = 0;
    left.forEach((p, i) => { if (haversineKm(cur, p) < haversineKm(cur, left[bi])) bi = i; });
    cur = left.splice(bi, 1)[0];
    out.push(cur);
  }
  return out;
}

// 가까운 것끼리 k개 묶음
function kmeans(points, k) {
  if (k <= 1 || points.length <= 1) return [points.slice()];
  k = Math.min(k, points.length);
  const centers = [points[0]];
  while (centers.length < k) {
    let far = null, fd = -1;
    for (const p of points) {
      const d = Math.min(...centers.map((c) => haversineKm(c, p)));
      if (d > fd) { fd = d; far = p; }
    }
    centers.push(far);
  }
  let groups = [];
  for (let it = 0; it < 15; it++) {
    groups = centers.map(() => []);
    for (const p of points) {
      let bi = 0;
      centers.forEach((c, i) => { if (haversineKm(c, p) < haversineKm(centers[bi], p)) bi = i; });
      groups[bi].push(p);
    }
    groups.forEach((g, i) => { if (g.length) centers[i] = centroid(g); });
  }
  return groups.filter((g) => g.length);
}

// start: 그날 아침 숙소(전날 밤 묵은 곳), end: 그날 밤 숙소. 숙소를 옮기는 날은 둘이 다르다.
function scheduleDay({ spots, i, days, start, end, eat, usedEat, indoor, arrive, depart, night = [], favEat = [], date = null, airport = null, landAt = null, flyAt = null }) {
  const isFirst = i === 0, isLast = i === days - 1;
  const stops = [];
  const leftover = [];
  let t = isFirst ? toMin(arrive) : toMin('08:00');
  const moving = !isFirst && !isLast && start && end && key(start) !== key(end);
  let cur = isFirst ? end : start;
  const limit = isLast ? toMin(depart) - 45 : DAY_END;
  const add = (time, p, category, note, rain) => stops.push({
    start_time: toTime(time), title: p.name, category, note: note || null, rain_alt: rain || null, url: p.url || null, lat: p.lat, lng: p.lng,
  });
  const travel = (to) => estimateLeg(cur, to).travel_minutes;
  const move = (to) => { t = round15(t + travel(to)); cur = to; };
  const hoursWarn = (p, at) => (openAt(p, date, toTime(at)) === false ? ` · ⚠ 이 시간엔 영업 안 해요 (그날 ${hoursText(p, date)})` : '');
  const meal = (label, mins) => {
    const fav = nearest(cur, favEat, usedEat);
    const r = fav && haversineKm(cur, fav) < 5 ? fav : nearest(cur, eat, usedEat);
    if (r && haversineKm(cur, r) < 15) {
      usedEat.add(key(r)); move(r);
      add(t, r, '식사', `${label}${r === fav ? ' · 찜한 곳' : ''}${r.rating ? ` · 구글 평점 ${r.rating}` : ''}${hoursWarn(r, t)}`);
    } else {
      add(t, { name: label, lat: cur.lat, lng: cur.lng }, '식사', '근처 식당에서');
    }
    t += mins;
  };

  if (isFirst) {
    // 공항 도착 → 숙소 (이동 구간은 일정 저장 때 자동으로 들어간다)
    if (airport) {
      const land = landAt ? toMin(landAt) : t - 120;
      stops.push({ start_time: toTime(Math.max(land, 0)), title: airport.name, category: '이동', note: `도착 · 입국 심사·짐 찾기 (약 1시간)`, rain_alt: null, url: airport.url || null, lat: airport.lat, lng: airport.lng });
    }
    add(t, end, '숙소', t < toMin('14:00') ? '짐 맡기기 (체크인은 보통 14~15시) · 가볍게 둘러보기' : '체크인 · 짐 풀기');
    t += 45;
  }
  else {
    add(t, start, '식사', moving ? '숙소 조식 · 체크아웃 (짐은 새 숙소로 보내거나 맡기기)' : '숙소 조식');
    t = toMin(moving ? '09:30' : '09:00');
  }

  let lunched = isFirst && toMin(arrive) >= toMin('13:00');
  // 아침 숙소에서 가까운 순서로 돌고, 숙소를 옮기는 날은 저녁에 새 숙소로 간다
  for (const p of orderNearest(cur, spots)) {
    // 11:30이 넘었거나, 다음 장소에 있다 보면 13:30을 넘기게 되면 점심 먼저
    const needLunch = !lunched && t < toMin('14:30') && (t >= toMin('11:30') || (t >= toMin('10:30') && t + travel(p) + stayMinutes(p) > toMin('13:30')));
    if (needLunch && (!isLast || t + 60 <= limit)) { meal('점심', 60); lunched = true; }
    const arriveAt = round15(t + travel(p));
    if (arriveAt + stayMinutes(p) * 0.6 > limit) { leftover.push(p); continue; }  // 머무는 시간의 60%도 안 되면 다른 날로
    move(p);
    const alt = isOutdoor(p) ? nearest(p, indoor.filter((x) => key(x) !== key(p))) : null;
    add(t, p, '관광', [p.typeLabel, p.rating ? `구글 평점 ${p.rating}` : ''].filter(Boolean).join(' · ') + hoursWarn(p, t), alt ? `${alt.name}(실내)` : null);
    t += stayMinutes(p);
  }
  if (isLast) {
    if (!lunched && t >= toMin('11:00') && t + 60 <= toMin(depart)) meal('점심', 60);
    move(start);
    t = Math.max(t, toMin(depart) - 15);
    add(t, start, '숙소', '체크아웃 · 공항으로');
    if (airport) {
      // 숙소 → 공항. 출국 수속 (국제선은 출발 2시간 전까지)
      move(airport);
      stops.push({ start_time: toTime(t), title: airport.name, category: '이동', note: flyAt ? `출국 수속 · ${flyAt} 출발` : '출국 수속 (국제선은 출발 2시간 전까지)', rain_alt: null, url: airport.url || null, lat: airport.lat, lng: airport.lng });
    } else {
      stops[stops.length - 1].note = '체크아웃 · 공항으로 (국제선은 2시간 전 도착)';
    }
  } else {
    if (!lunched && t < toMin('15:00')) { t = Math.max(t, toMin('12:00')); meal('점심', 60); }
    t = Math.max(t, toMin('18:30'));
    meal('저녁', 90);
    // 야경: 저녁 먹고 가까운 순서로
    for (const p of orderNearest(cur, night)) {
      move(p);
      add(t, p, '관광', ['야경', p.typeLabel, p.rating ? `구글 평점 ${p.rating}` : ''].filter(Boolean).join(' · ') + hoursWarn(p, t));
      t += 75;
    }
    move(end);
    add(t, end, '숙소', moving ? '새 숙소 체크인 · 쉬기' : '숙소로 돌아와 쉬기');
  }
  return { stops, leftover };
}

// stayByNight: 밤마다 묵는 숙소 [{name,lat,lng}] (길이 = 박수). 없으면 base 한 곳.
export function planTrip({ days, spots, eat = [], indoor = [], base, baseName = '숙소', arrive = '15:00', depart = '12:00', night = [], favEat = [], startDate = null, stayByNight = null, airport = null, landAt = null, flyAt = null }) {
  const hotel = { name: baseName, lat: base.lat, lng: base.lng };
  const nightsN = Math.max(days - 1, 0);
  const nights = Array.from({ length: Math.max(nightsN, 1) }, (_, k) => {
    const s = stayByNight?.[k];
    return s?.lat != null ? { name: s.name, lat: s.lat, lng: s.lng } : hotel;
  });
  // i일차: 아침 숙소 = 전날 밤(i-1번째 밤), 밤 숙소 = i번째 밤 (마지막 날은 공항으로)
  const startOf = (i) => (i === 0 ? null : nights[Math.min(i - 1, nights.length - 1)]);
  const endOf = (i) => (i >= days - 1 ? null : nights[Math.min(i, nights.length - 1)]);
  const baseOf = (i) => {
    const a = startOf(i), b = endOf(i);
    if (a && b) return { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
    return a || b || hotel;
  };
  const oneStay = new Set(nights.map(key)).size <= 1;
  const budgets = Array.from({ length: days }, (_, i) => dayBudget(i, days, arrive, depart));
  const full = budgets.map((b, i) => ({ b, i })).filter((x) => x.b >= 240).map((x) => x.i); // 하루 종일 쓸 수 있는 날
  const short = budgets.map((b, i) => ({ b, i })).filter((x) => x.b >= 90 && x.b < 240).map((x) => x.i);

  const assign = Array.from({ length: days }, () => []);
  if (oneStay) {
    // 1) 하루 종일 쓰는 날 수만큼 가까운 곳끼리 묶기
    const groups = kmeans(spots, Math.max(1, full.length || 1));
    // 2) 큰 묶음부터 하루 종일 쓰는 날에
    groups.sort((a, b) => b.length - a.length);
    const targets = full.length ? full : [Math.min(1, days - 1)];
    groups.forEach((g, gi) => assign[targets[gi % targets.length]].push(...g));
  } else {
    // 숙소가 여러 곳: 각 장소를 그날 숙소와 가장 가까운 날에 (하루에 넣을 수 있는 만큼)
    const room = budgets.map((b) => Math.max(0, Math.floor(b / 130)));
    for (const p of spots) {
      const order = assign.map((_, i) => ({ i, d: haversineKm(baseOf(i), p) })).sort((a, b) => a.d - b.d);
      const pick = order.find((o) => assign[o.i].length < room[o.i]) || order[0];
      assign[pick.i].push(p);
    }
  }
  // 3) 짧은 날(첫날·마지막 날)에는 숙소에서 가까운 곳을 옮겨 준다
  for (const si of oneStay ? short : []) {
    const room = Math.floor(budgets[si] / 130);
    for (let n = 0; n < room; n++) {
      let best = null, bd = Infinity, from = -1;
      assign.forEach((list, di) => {
        if (short.includes(di) || list.length <= 2) return;
        for (const p of list) { const d = haversineKm(hotel, p); if (d < bd) { bd = d; best = p; from = di; } }
      });
      if (!best || bd > 8) break;
      assign[from] = assign[from].filter((p) => p !== best);
      assign[si].push(best);
    }
  }

  // 야경: 마지막 날이 아닌 날 중, 그날 볼거리와 가장 가까운 날 (하루 2곳까지)
  const nightAssign = Array.from({ length: days }, () => []);
  const nightDays = days > 1 ? Array.from({ length: days - 1 }, (_, i) => i) : [0];
  for (const p of night) {
    const order = nightDays.map((di) => ({ di, d: assign[di].length ? haversineKm(centroid(assign[di]), p) : haversineKm(hotel, p) }))
      .sort((a, b) => a.d - b.d);
    const pick = order.find((o) => nightAssign[o.di].length < 2);
    if (pick) nightAssign[pick.di].push(p);
  }
  const extra = (i) => ({ night: nightAssign[i], favEat, date: startDate ? addDays(startDate, i) : null, start: startOf(i) || hotel, end: endOf(i) || hotel, airport, landAt, flyAt });

  // 4) 날짜별로 시간 매기기, 넘친 곳은 다른 날로 한 번 더 시도
  const usedEat = new Set();
  let result = assign.map((s, i) => scheduleDay({ spots: s, i, days, eat, usedEat, indoor, arrive, depart, ...extra(i) }));
  let left = result.flatMap((r) => r.leftover);
  if (left.length) {
    for (const p of left) {
      const order = assign.map((list, di) => ({ di, d: list.length ? Math.min(...list.map((q) => haversineKm(p, q))) : 99 })).sort((a, b) => a.d - b.d);
      for (const { di } of order) {
        if (assign[di].includes(p)) continue;
        const trial = [...assign[di], p];
        const r = scheduleDay({ spots: trial, i: di, days, eat, usedEat: new Set(), indoor, arrive, depart, ...extra(di) });
        if (!r.leftover.length) {
          assign.forEach((list, k) => { assign[k] = list.filter((q) => q !== p); });
          assign[di] = trial;
          break;
        }
      }
    }
    usedEat.clear();
    result = assign.map((s, i) => scheduleDay({ spots: s, i, days, eat, usedEat, indoor, arrive, depart, ...extra(i) }));
    left = result.flatMap((r) => r.leftover);
  }
  const nightLeft = night.filter((p) => !nightAssign.some((l) => l.includes(p)));
  return { days: result.map((r) => r.stops), leftover: [...left, ...nightLeft] };
}
