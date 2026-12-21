// 구글 지도 (Maps JavaScript API). 키가 있을 때만 쓰고, 없으면 화면은 미리보기 그림을 쓴다.
import { env } from '../config.js';
import { countUse } from '../data/usage.js';

let loading = null;
export const hasMapsKey = () => !!env.googleMapsKey;

export function loadGoogleMaps() {
  if (!env.googleMapsKey) return Promise.reject(new Error('지금은 지도를 불러올 수 없어요'));
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    window.__tripLogMapsReady = () => resolve(window.google.maps);
    const s = document.createElement('script');
    s.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({
      key: env.googleMapsKey, v: 'weekly', language: 'ko', region: 'KR',
      libraries: 'marker,places', loading: 'async', callback: '__tripLogMapsReady',
    });
    s.async = true;
    s.onerror = () => { loading = null; reject(new Error('구글 지도를 불러오지 못했어요')); };
    document.head.appendChild(s);
    setTimeout(() => reject(new Error('구글 지도 응답이 없어요')), 15000);
  });
  return loading;
}

// 인코딩된 경로(Routes API polyline) 풀기
export function decodePolyline(str) {
  const out = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b, shift = 0, result = 0;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (k === 0) lat += d; else lng += d;
    }
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}

const PIN_COLORS = { 관광: '#17607C', 식사: '#E08A12', 숙소: '#13233A', 이동: '#6B4FA3' };
// 구간마다 다른 색 (순서대로). 서로 잘 구분되는 진한 색들
export const LEG_COLORS = ['#1565C0', '#E65100', '#2E7D32', '#8E24AA', '#C62828', '#00838F', '#AD1457', '#5D4037'];
export const legColor = (i) => LEG_COLORS[i % LEG_COLORS.length];

// stops: [{lat,lng,name,tag,label}], legs: [{from,to,polyline}] → 지도 + 동선
//   - 구간마다 다른 색 + 진행 방향 화살표
//   - 처음 열 때 1구간씩 차례로 그려진다 (구간당 약 1초)
//   - focusLeg(i): 그 구간만 진하게, 나머지는 흐리게 + 그 구간을 다시 그리며 점이 따라 움직인다
//   - focusStop(i): 그 지점으로 이동 + 표시
export async function mountTripMap(el, stops, legs, { animate = true, legMs = 1000 } = {}) {
  const maps = await loadGoogleMaps();
  const pts = stops.filter((s) => s.lat != null);
  countUse('map');
  const map = new maps.Map(el, {
    mapId: 'DEMO_MAP_ID',
    center: pts[0] ? { lat: pts[0].lat, lng: pts[0].lng } : { lat: 37.56, lng: 126.97 },
    zoom: 12,
    disableDefaultUI: true,
    zoomControl: true,
    gestureHandling: 'cooperative',
    clickableIcons: false,
  });

  // 지점 핀: 큰 번호 동그라미 + 흰 바탕 이름표 (지도 위에서도 잘 읽히게)
  const { AdvancedMarkerElement } = await maps.importLibrary('marker');
  const seen = new Map();
  const pinNodes = [];
  for (const s of pts) {
    const k = `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`;
    if (seen.has(k)) {
      const node = seen.get(k);
      if (s.label && !node.dataset.l.split('·').includes(s.label)) { node.dataset.l += `·${s.label}`; node.querySelector('i').textContent = node.dataset.l; }
      pinNodes.push(node);
      continue;
    }
    const node = document.createElement('div');
    node.className = `gpin gpin-${s.tag === '식사' ? 'meal' : s.tag === '관광' ? 'see' : s.tag === '이동' ? 'air' : 'base'}`;
    node.dataset.l = s.label || '';
    node.innerHTML = '<i></i><b></b>';
    node.querySelector('i').textContent = s.label || '';
    node.querySelector('i').style.background = PIN_COLORS[s.tag] || '#13233A';
    node.querySelector('b').textContent = s.name;
    node.querySelector('b').setAttribute('data-tr', ''); // 지도 위 이름도 한국어로 (원래 이름은 말풍선)
    seen.set(k, node);
    pinNodes.push(node);
    new AdvancedMarkerElement({ map, position: { lat: s.lat, lng: s.lng }, content: node, title: s.name, zIndex: s.tag === '관광' ? 3 : 2 });
  }

  // 구간별 경로: 구글 경로가 있으면 그 모양, 없으면 직선을 촘촘히
  const paths = legs.map((l) => {
    if (l.polyline) return decodePolyline(l.polyline);
    const p = [];
    if (l.from && l.to) for (let t = 0; t <= 1.0001; t += 1 / 40) p.push({ lat: l.from.lat + (l.to.lat - l.from.lat) * t, lng: l.from.lng + (l.to.lng - l.from.lng) * t });
    return p;
  });
  const arrow = (color) => ({ icon: { path: maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 3, fillColor: '#fff', fillOpacity: 1, strokeColor: color, strokeWeight: 1.5 }, offset: '50%', repeat: '110px' });
  const lines = paths.map((_, i) => ({
    casing: new maps.Polyline({ map, path: [], strokeColor: '#FFFFFF', strokeWeight: 10, strokeOpacity: 0.95, zIndex: 10 + i * 2 }),
    line: new maps.Polyline({ map, path: [], strokeColor: legColor(i), strokeWeight: 5, strokeOpacity: 1, zIndex: 11 + i * 2, icons: [arrow(legColor(i))] }),
  }));
  // 움직이는 점 (강조한 구간을 따라 이동)
  const runner = new maps.Polyline({ map, path: [], strokeOpacity: 0, zIndex: 99, icons: [{ icon: { path: maps.SymbolPath.CIRCLE, scale: 7, fillColor: '#fff', fillOpacity: 1, strokeColor: '#13233A', strokeWeight: 3 }, offset: '0%' }] });

  const setLeg = (i, p) => { lines[i].casing.setPath(p); lines[i].line.setPath(p); };
  const style = (i, mode) => {
    const on = mode !== 'dim';
    lines[i].line.setOptions({ strokeOpacity: on ? 1 : 0.18, strokeWeight: mode === 'focus' ? 7 : 5, zIndex: mode === 'focus' ? 60 : 11 + i * 2, icons: on ? [arrow(legColor(i))] : [] });
    lines[i].casing.setOptions({ strokeOpacity: on ? 0.95 : 0.3, strokeWeight: mode === 'focus' ? 13 : 10, zIndex: mode === 'focus' ? 59 : 10 + i * 2 });
  };

  const fitTo = (list, pad = 56) => {
    const b = new maps.LatLngBounds();
    list.forEach((p) => b.extend(p));
    if (!b.isEmpty()) map.fitBounds(b, pad);
  };
  fitTo([...pts, ...paths.flat()]);
  if (pts.length === 1) map.setZoom(14);

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0;
  const stop = () => cancelAnimationFrame(raf);
  // 한 구간을 dur ms 동안 그리고, 점이 따라간다
  const drawLeg = (i, dur, done) => {
    const p = paths[i];
    if (!p.length || reduce) { setLeg(i, p); done?.(); return; }
    const t0 = performance.now();
    runner.setPath(p);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      setLeg(i, p.slice(0, Math.max(2, Math.round(p.length * e))));
      const ic = runner.get('icons'); ic[0].offset = `${(e * 100).toFixed(1)}%`; runner.set('icons', ic);
      if (k < 1) raf = requestAnimationFrame(step);
      else { runner.setPath([]); done?.(); }
    };
    raf = requestAnimationFrame(step);
  };

  // 전체를 1구간씩 차례로 (구간당 약 1초)
  const play = () => {
    stop();
    lines.forEach((_, i) => { style(i, 'normal'); setLeg(i, []); });
    pinNodes.forEach((n) => n.classList.remove('is-dim', 'is-focus'));
    fitTo([...pts, ...paths.flat()]);
    let i = 0;
    const next = () => { if (i < paths.length) drawLeg(i++, legMs, next); };
    next();
  };

  // 일정의 이동 구간을 누르면: 그 구간만 강조 + 다시 그리기
  const focusLeg = (i) => {
    if (!paths[i]) return;
    stop();
    lines.forEach((_, j) => { setLeg(j, paths[j]); style(j, j === i ? 'focus' : 'dim'); });
    const ends = [legs[i].from, legs[i].to].filter(Boolean);
    pinNodes.forEach((n, j) => {
      const s = pts[j];
      const hit = ends.some((e) => Math.abs(e.lat - s.lat) < 1e-5 && Math.abs(e.lng - s.lng) < 1e-5);
      n.classList.toggle('is-dim', !hit);
      n.classList.toggle('is-focus', hit);
    });
    fitTo(paths[i].length ? paths[i] : ends, 70);
    drawLeg(i, 1600);
  };
  const focusStop = (i) => {
    const s = pts[i];
    if (!s) return;
    stop();
    lines.forEach((_, j) => { setLeg(j, paths[j]); style(j, 'normal'); });
    pinNodes.forEach((n, j) => { n.classList.toggle('is-dim', false); n.classList.toggle('is-focus', j === i); });
    map.panTo({ lat: s.lat, lng: s.lng });
    if (map.getZoom() < 14) map.setZoom(14);
  };
  const reset = () => {
    stop();
    lines.forEach((_, j) => { setLeg(j, paths[j]); style(j, 'normal'); });
    pinNodes.forEach((n) => n.classList.remove('is-dim', 'is-focus'));
    fitTo([...pts, ...paths.flat()]);
  };

  if (animate) maps.event.addListenerOnce(map, 'idle', play);
  else lines.forEach((_, i) => setLeg(i, paths[i]));
  return { map, replay: play, focusLeg, focusStop, reset };
}

// 장소 검색 (Places API (New) 텍스트 검색)
export async function searchPlaces(text, near) {
  const maps = await loadGoogleMaps();
  const { Place } = await maps.importLibrary('places');
  const req = {
    textQuery: text,
    fields: ['displayName', 'location', 'formattedAddress', 'googleMapsURI', 'primaryTypeDisplayName'],
    maxResultCount: 6,
    language: 'ko',
  };
  const { searchWithBias } = await import('../data/places.js');
  countUse('place');
  const { places } = await searchWithBias(maps, Place, req, near, 50000);
  return (places || []).map((p) => ({
    name: p.displayName,
    address: p.formattedAddress,
    lat: p.location?.lat(),
    lng: p.location?.lng(),
    url: p.googleMapsURI || null,
    type: p.primaryTypeDisplayName || '',
  }));
}

// 후보 장소 지도: 고른 곳은 주황 핀. 핀을 누르면 onClick(장소)
export async function mountPlacesMap(el, places, { isOn = () => false, onClick, base } = {}) {
  const maps = await loadGoogleMaps();
  countUse('map');
  const pts = places.filter((p) => p.lat != null);
  const map = new maps.Map(el, {
    mapId: 'DEMO_MAP_ID', center: pts[0] || base || { lat: 37.56, lng: 126.97 }, zoom: 12,
    disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy', clickableIcons: false,
  });
  const { AdvancedMarkerElement } = await maps.importLibrary('marker');
  const nodes = new Map();
  const bounds = new maps.LatLngBounds();
  const draw = (p, node) => {
    node.className = `gpin ${isOn(p) ? 'gpin-on' : 'gpin-cand'}`;
    node.querySelector('i').style.background = isOn(p) ? '#F0A030' : '#5B7A8C';
  };
  for (const p of pts) {
    const node = document.createElement('div');
    node.innerHTML = '<i></i><b></b>';
    node.querySelector('b').textContent = p.name;
    node.querySelector('b').setAttribute('data-tr', '');
    draw(p, node);
    nodes.set(p.gid, [p, node]);
    const m = new AdvancedMarkerElement({ map, position: { lat: p.lat, lng: p.lng }, content: node, title: p.name, gmpClickable: true });
    m.addListener('click', () => onClick?.(p));
    bounds.extend({ lat: p.lat, lng: p.lng });
  }
  if (base?.lat != null) {
    const node = document.createElement('div');
    node.className = 'gpin gpin-base';
    node.innerHTML = '<i style="background:#13233A">숙</i><b></b>';
    node.querySelector('b').textContent = base.name || '숙소';
    new AdvancedMarkerElement({ map, position: { lat: base.lat, lng: base.lng }, content: node, title: base.name || '숙소' });
    bounds.extend(base);
  }
  if (!bounds.isEmpty()) map.fitBounds(bounds, 40);
  return { map, refresh: () => nodes.forEach(([p, node]) => draw(p, node)) };
}
