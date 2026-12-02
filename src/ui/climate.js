// 월별 기후 차트: 막대 = 월 강수량(한 축), 아래 줄 = 낮 최고기온(숫자).
// 두 값을 한 차트에 두 축으로 겹치지 않고, 기온은 표처럼 숫자로 둔다.
import { html } from './util.js';

export function climateChart(cl, good = [], { highlight = [] } = {}) {
  if (!cl) return '';
  const max = Math.max(...cl.rain, 1);
  const top = niceMax(max);
  const src = cl.source === 'open-meteo' ? `Open-Meteo 관측 ${cl.years} 평균` : '대략값 (관측 데이터를 불러오지 못했어요)';
  return html`
    <figure class="clim">
      <figcaption class="clim-head">
        <span class="h3" style="margin:0">월별 날씨</span>
        <span class="legend small muted">
          <span><i class="sw on"></i>여행하기 좋은 달</span>
          <span><i class="sw"></i>그 외</span>
        </span>
      </figcaption>
      <div class="clim-plot" aria-hidden="true">
        <span class="clim-axis small muted">${top}mm</span>
        <div class="clim-grid"><span></span><span></span></div>
        ${cl.rain.map((r, i) => html`
          <div class="clim-col ${highlight.includes(i + 1) ? 'hl' : ''}" tabindex="0">
            <span class="clim-bar ${good.includes(i + 1) ? 'on' : ''}" style="height:${Math.max(2, (r / top) * 100).toFixed(1)}%"></span>
            <span class="clim-tip" role="tooltip"><b>${i + 1}월</b><br>비 ${r}mm${cl.wetDays ? ` · ${cl.wetDays[i]}일` : ''}<br>낮 ${cl.hi[i]}° / 밤 ${cl.lo[i]}°</span>
          </div>`)}
      </div>
      <div class="clim-row" aria-hidden="true">${cl.rain.map((_, i) => html`<span class="${highlight.includes(i + 1) ? 'hl' : ''}">${i + 1}</span>`)}</div>
      <div class="clim-row clim-temp" aria-hidden="true">${cl.hi.map((t) => html`<span>${t}°</span>`)}</div>
      <div class="clim-foot small muted"><span>막대: 월 강수량 · 숫자: 낮 최고기온</span><span>${src}</span></div>
      <details class="clim-table">
        <summary class="small">표로 보기</summary>
        <table>
          <thead><tr><th scope="col">월</th><th scope="col">낮 최고</th><th scope="col">밤 최저</th><th scope="col">강수량</th></tr></thead>
          <tbody>${cl.rain.map((r, i) => html`<tr><th scope="row">${i + 1}월</th><td>${cl.hi[i]}°</td><td>${cl.lo[i]}°</td><td>${r}mm</td></tr>`)}</tbody>
        </table>
      </details>
    </figure>`;
}

function niceMax(v) {
  const steps = [50, 100, 150, 200, 300, 400, 500, 600, 800, 1000];
  return steps.find((s) => s >= v) || Math.ceil(v / 500) * 500;
}

// 여행 기간이 걸친 달의 날씨 요약 문장
export function periodWeather(cl, good, months) {
  const dry = months.every((m) => good.includes(m));
  const label = dry ? '건기' : months.some((m) => good.includes(m)) ? '건기 끝·우기 시작 무렵' : '우기·더위';
  if (!cl) return { dry, text: label };
  const avg = (arr) => Math.round(months.reduce((s, m) => s + arr[m - 1], 0) / months.length);
  return { dry, text: `${label} · 낮 ${avg(cl.hi)}° · 월 강수 ${avg(cl.rain)}mm` };
}
