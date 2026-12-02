// 작은 선 그래프 (한 개 계열). 실제 픽셀 크기에 맞춰 그리고, 크기가 바뀌면 다시 그린다.
// 마우스·손가락을 올리면 가장 가까운 점의 값을 보여준다.
const SEA = '#17607C', GRID = '#DAE2E7', INK2 = '#4A5B6E';

export function mountLineChart(box, points, { format = (v) => v, label = (p) => p.x } = {}) {
  if (!box || points.length < 2) return;
  const svgNS = 'http://www.w3.org/2000/svg';
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  box.appendChild(tip);

  const draw = () => {
    box.querySelector('svg')?.remove();
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const pad = { l: 8, r: 8, t: 22, b: 26 };
    const ys = points.map((p) => p.y);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    if (lo === hi) { lo *= 0.9; hi *= 1.1; }
    const span = hi - lo;
    lo -= span * 0.15; hi += span * 0.1;
    const X = (i) => pad.l + (i / (points.length - 1)) * (w - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b);

    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.setAttribute('aria-hidden', 'true');
    let inner = '';
    for (let g = 0; g < 3; g++) {
      const y = pad.t + (g / 2) * (h - pad.t - pad.b);
      inner += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" stroke="${GRID}" stroke-width="1"/>`;
    }
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ');
    inner += `<path d="${d}" fill="none" stroke="${SEA}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const minI = ys.indexOf(Math.min(...ys));
    points.forEach((p, i) => {
      inner += `<circle cx="${X(i)}" cy="${Y(p.y)}" r="${i === minI ? 5 : 4}" fill="${SEA}" stroke="#fff" stroke-width="2"/>`;
    });
    // 최저가 숫자는 카드 머리에 이미 있어서 그래프 안에는 쓰지 않는다 (선과 겹침)
    // x축: 처음과 끝 날짜
    inner += `<text x="${X(0)}" y="${h - 6}" font-size="11" fill="${INK2}">${label(points[0])}</text>`;
    inner += `<text x="${X(points.length - 1)}" y="${h - 6}" text-anchor="end" font-size="11" fill="${INK2}">${label(points.at(-1))}</text>`;
    inner += `<line class="chart-cross" x1="0" x2="0" y1="${pad.t}" y2="${h - pad.b}" stroke="${INK2}" stroke-width="1" stroke-dasharray="3 3" visibility="hidden"/>`;
    svg.innerHTML = inner;
    box.prepend(svg);

    const cross = svg.querySelector('.chart-cross');
    const show = (clientX) => {
      const r = box.getBoundingClientRect();
      const x = clientX - r.left;
      let best = 0;
      points.forEach((_, i) => { if (Math.abs(X(i) - x) < Math.abs(X(best) - x)) best = i; });
      cross.setAttribute('x1', X(best)); cross.setAttribute('x2', X(best)); cross.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.innerHTML = '';
      const b = document.createElement('b'); b.textContent = format(points[best].y);
      const s = document.createElement('span'); s.textContent = `${label(points[best])}${points[best].note ? ' · ' + points[best].note : ''}`;
      tip.append(b, s);
      const tx = Math.min(Math.max(X(best) - tip.offsetWidth / 2, 0), w - tip.offsetWidth);
      tip.style.left = `${tx}px`;
      tip.style.top = `${Math.max(Y(points[best].y) - tip.offsetHeight - 14, 0)}px`;
    };
    const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
    box.onpointermove = (e) => show(e.clientX);
    box.onpointerdown = (e) => show(e.clientX);
    box.onpointerleave = hide;
  };
  draw();
  new ResizeObserver(draw).observe(box);
}
