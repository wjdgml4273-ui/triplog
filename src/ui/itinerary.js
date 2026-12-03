// 하루 일정 목록 (장소 + 이동). 도시 추천 일정과 여행 홈이 같이 쓴다.
import { legColor } from './gmap.js';
import { html, gmapsDirUrl } from './util.js';
import { icon } from './icons.js';

// 추천 일정 항목과 DB 행을 같은 모양으로 맞춘다
export function normalize(it) {
  return {
    id: it.id ?? null,
    kind: it.kind,
    time: it.time ?? it.start_time,
    name: it.name ?? it.title,
    tag: it.tag ?? it.category,
    note: it.note,
    lat: it.lat, lng: it.lng,
    mode: it.mode ?? it.travel_mode ?? 'driving',
    minutes: it.minutes ?? it.travel_minutes,
    km: it.km ?? it.travel_km,
    rain: it.rain ?? it.rain_alt ?? null,
    url: it.url ?? null,
    estimated: it.travel_estimated ?? true,
  };
}

const MODE_LABEL = { driving: '차량', walking: '도보', transit: '대중교통', boat: '배', sea: '배·케이블카' };
const BADGE = { 식사: ['식', 'b-meal'], 숙소: ['숙', 'b-stay'], 이동: ['✈', 'b-move'] };

export function legText(l) {
  const parts = [MODE_LABEL[l.mode] || '이동'];
  // 어림값은 "약", 구글 경로로 계산한 값은 숫자만
  const approx = l.estimated === false && l.mode !== 'sea' ? '' : '약 '; // 바다 구간은 도로 경로가 없어 늘 어림값
  if (l.minutes) parts.push(`${approx}${l.minutes}분`);
  if (l.km) parts.push(`${Math.round(Number(l.km) * 10) / 10}km`);
  return parts.join(' · ');
}

export function dayStops(items) {
  return items.map(normalize).filter((x) => x.kind === 'stop');
}

export function dayTotals(items) {
  const legs = items.map(normalize).filter((x) => x.kind === 'leg');
  const min = legs.reduce((s, l) => s + (l.minutes || 0), 0);
  // 소수 더하기 오차(81.5999…) 없이 소수 첫째 자리까지
  const km = Math.round(legs.reduce((s, l) => s + (Number(l.km) || 0), 0) * 10) / 10;
  const h = Math.floor(min / 60);
  return { time: h ? `${h}시간${min % 60 ? ` ${min % 60}분` : ''}` : `${min}분`, km };
}

export function itineraryList(items, { links = false, rainy = false, mealSwap = false } = {}) {
  const list = items.map(normalize);
  let n = 0, legN = 0, stopN = 0;
  return html`
    <ol class="plan">
      ${list.map((it, i) => {
        if (it.kind === 'leg') {
          const prev = [...list.slice(0, i)].reverse().find((x) => x.kind === 'stop' && x.lat != null);
          const next = list.slice(i + 1).find((x) => x.kind === 'stop' && x.lat != null);
          const url = links && next ? gmapsDirUrl(prev, next, it.mode === 'walking' ? 'walking' : 'driving') : null;
          // 지도와 같은 번호·색 (지도 구간 = 앞뒤 지점이 모두 위치가 있는 이동)
          const li = prev && next ? legN++ : null;
          return html`
            <li class="leg" ${li != null ? html`data-leg="${li}"` : ''}>
              <span class="leg-line" aria-hidden="true" ${li != null ? html`style="border-color:${legColor(li)}"` : ''}></span>
              <span class="leg-box">
                <span class="leg-text">${li != null ? html`<span class="leg-dot" style="background:${legColor(li)}"></span>` : ''}${icon(it.mode === 'walking' ? 'walk' : 'car', 16, 2)}${legText(it)}</span>
                ${url ? html`<a href="${url}" target="_blank" rel="noopener">길안내</a>` : ''}
              </span>
            </li>`;
        }
        const [label, cls] = BADGE[it.tag] || [String(++n), 'b-see'];
        return html`
          <li class="stop" ${it.lat != null ? html`data-stop="${stopN++}"` : ''}>
            <span class="stop-time">${it.time || ''}</span>
            <div>
              <div class="stop-title">
                <span class="badge ${cls}" aria-label="${it.tag || ''}">${cls === 'b-move' ? icon('trips', 12, 2.2) : label}</span>
                <span class="stop-name" data-tr="name">${it.name}</span>
              </div>
              ${it.note ? html`<div class="stop-note">${it.note}</div>` : ''}
              ${it.rain ? html`<div class="stop-rain ${rainy ? 'is-on' : ''}">${icon('rain', 14, 2)}비 오면: ${it.rain}</div>` : ''}
              ${links && it.url ? html`<a class="stop-link small" href="${it.url}" target="_blank" rel="noopener">장소 정보 열기</a>` : ''}
              ${mealSwap && it.tag === '식사' && it.id && it.lat != null && !/조식/.test(it.note || '') ? html`<button type="button" class="link-btn small js-meal" data-id="${it.id}">다른 식당 고르기</button><div class="meal-slot"></div>` : ''}
            </div>
          </li>`;
      })}
    </ol>`;
}

export function dayTabs(days, selected, { hrefFor, dateFor }) {
  return html`
    <nav class="day-tabs" aria-label="일차 선택">
      ${days.map((d, i) => html`
        <a href="${hrefFor(i + 1)}" class="day-tab" ${i + 1 === selected ? html`aria-current="true"` : ''}>
          <span class="dt-top">${i + 1}일</span>
          <span class="dt-bottom">${dateFor ? dateFor(i) : d.title}</span>
        </a>`)}
    </nav>`;
}
