// 인쇄 미리보기(.pr-doc)를 PC 인쇄와 같은 모양의 A4 PDF로 만든다.
// 휴대폰(아이폰 홈 화면 앱 포함)에서 인쇄 창 없이 파일로 저장·공유하려고.
// - 화면 밖에 A4 폭(794px = 210mm, 96dpi) 복사본을 두고 인쇄용 모양(.pdf-mode)을 입힌다 → mm·pt 단위가 종이와 같아짐
// - 머리글(여행 이름·TRIP LOG)과 꼬리글은 한 번 떠서 쪽마다 붙인다 (PC 인쇄의 반복 머리글과 같게)
// - 본문은 덩어리(표지·일차·장소 한 줄)별로 떠서 차례로 붙인다. 통째로 뜨면 아이폰 캔버스 크기 제한에 걸린다
const PAGE_W = 210, PAGE_H = 297;
const A4_PX = 794; // 210mm @96dpi
const MM = PAGE_W / A4_PX; // px → mm

export async function makePdf(docEl, { onProgress } = {}) {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);

  const wrap = document.createElement('div');
  // 화면 밖(왼쪽 먼 곳)에 두면 아이폰에서 휴대폰 화면 폭만큼만 그려져 오른쪽이 잘린다 → 화면 맨 위 뒤쪽(z-index -1)에 둔다
  wrap.style.cssText = `position:absolute;left:0;top:0;width:${A4_PX}px;z-index:-1;pointer-events:none;background:#fff;`;
  const clone = docEl.cloneNode(true);
  clone.classList.add('pdf-mode');
  wrap.appendChild(clone);
  document.body.appendChild(wrap);
  // 사진을 PDF에 넣을 수 있는 형태(데이터)로 바꿔 둔다. 구글 사진 주소는 다른 주소로 넘겨 주는 방식이라
  // 그대로는 그림 복사 허락(CORS)이 없어 빠진다 → 넘기기 전 진짜 주소를 받아 직접 불러온다
  const imgs = [...clone.querySelectorAll('img')].filter((im) => /^https?:/.test(im.getAttribute('src') || ''));
  let photoFail = 0;
  await Promise.all(imgs.map(async (im) => {
    const data = await toDataUrl(im.getAttribute('src'));
    if (data) { im.removeAttribute('srcset'); im.src = data; } else { photoFail++; im.remove(); }
  }));
  // 사진을 하나도 못 넣은 사진 칸은 빈칸으로 남지 않게 없앤다
  clone.querySelectorAll('.pr-photos').forEach((box) => { if (!box.querySelector('img')) box.remove(); });
  await Promise.all([...clone.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 5000); }))));

  const shot = async (el) => {
    const c = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false, imageTimeout: 8000,
      windowWidth: A4_PX, scrollX: -window.scrollX, scrollY: -window.scrollY });
    return c.width && c.height ? c : null;
  };
  const base = clone.getBoundingClientRect();
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - base.left) * MM, top: (r.top - base.top) * MM, w: r.width * MM, h: r.height * MM }; };

  try {
    const head = clone.querySelector('.pr-frame > thead td');
    const foot = clone.querySelector('.pr-frame > tfoot td');
    const headC = head ? await shot(head) : null;
    const footC = foot ? await shot(foot) : null;
    const headH = head ? box(head).h : 10;
    const footH = foot ? box(foot).h : 10;
    const TOP = headH, BOTTOM = PAGE_H - footH, AREA = BOTTOM - TOP;

    // 덩어리 나누기: 한 쪽에 안 들어가는 건 안쪽 요소로 쪼갠다 (일차 → 머리 + 장소 줄들)
    const pieces = [];
    const collect = (el, brk) => {
      const kids = [...el.children].filter((c) => c.getBoundingClientRect().height > 0);
      if (box(el).h > AREA * 0.9 && kids.length > 1) kids.forEach((c, i) => collect(c, brk && i === 0));
      else pieces.push({ el, brk, ...box(el) });
    };
    clone.querySelectorAll('.pr-frame > tbody > tr > td').forEach((td) => collect(td, td.parentElement.classList.contains('pr-break')));
    // 일차 제목·이동 줄은 다음 줄과 떨어지지 않게
    pieces.forEach((p) => { p.keep = p.el.matches('.pr-dayhead, .pr-leg, h2, .pr-sec > h2'); });

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const img = (c) => c.toDataURL('image/jpeg', 0.88);
    const stamp = () => {
      if (headC) pdf.addImage(img(headC), 'JPEG', 0, 0, PAGE_W, headH);
      if (footC) pdf.addImage(img(footC), 'JPEG', 0, BOTTOM, PAGE_W, footH);
    };
    stamp();
    let y = TOP;
    let first = true;
    const newPage = () => { pdf.addPage(); stamp(); y = TOP; first = true; };

    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i], prev = pieces[i - 1], next = pieces[i + 1];
      // 원래 화면에서의 위 간격을 그대로 (쪽 맨 위에선 0)
      const gap = first || !prev ? 0 : Math.max(0, Math.min(10, p.top - (prev.top + prev.h)));
      if (p.brk && y > TOP) newPage();
      let need = gap + p.h;
      if (p.keep && next && next.h < AREA * 0.5) need += next.h;
      if (y + need > BOTTOM && y > TOP && p.h <= AREA) newPage();
      else y += gap;

      const c = await shot(p.el);
      if (c) {
        const hMm = p.h;
        if (hMm <= AREA) {
          pdf.addImage(img(c), 'JPEG', p.x, y, p.w, hMm);
          y += hMm;
        } else {
          // 그래도 한 쪽보다 길면 잘라서 여러 쪽에
          const pxPerMm = c.height / hMm;
          let off = 0;
          while (off < c.height) {
            const room = BOTTOM - y;
            const sliceH = Math.min(c.height - off, Math.floor(room * pxPerMm));
            const part = document.createElement('canvas');
            part.width = c.width; part.height = sliceH;
            part.getContext('2d').drawImage(c, 0, off, c.width, sliceH, 0, 0, c.width, sliceH);
            pdf.addImage(img(part), 'JPEG', p.x, y, p.w, sliceH / pxPerMm);
            off += sliceH;
            if (off < c.height) newPage(); else y += sliceH / pxPerMm;
          }
        }
        first = false;
      }
      onProgress?.(i + 1, pieces.length);
    }
    const blob = pdf.output('blob');
    blob.photoFail = photoFail; blob.photoTotal = imgs.length;
    return blob;
  } finally {
    wrap.remove();
  }
}

const timeout = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
const blobToData = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
async function viaImage(url) {
  return new Promise((ok) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth; c.height = im.naturalHeight;
        c.getContext('2d').drawImage(im, 0, 0);
        ok(c.toDataURL('image/jpeg', 0.85));
      } catch { ok(null); }
    };
    im.onerror = () => ok(null);
    setTimeout(() => ok(null), 10000);
    im.src = url;
  });
}
// 사진 주소 → data: 주소. 실패하면 null
async function toDataUrl(src) {
  let url = src;
  try {
    // 구글 장소 사진(…/media?…): 넘겨 주지 말고 진짜 사진 주소(photoUri)를 알려 달라고 한다
    if (/places\.googleapis\.com\/v1\/.+\/media/.test(src)) {
      const u = new URL(src);
      u.searchParams.set('skipHttpRedirect', 'true');
      const r = await fetch(u, { signal: timeout(10000) });
      if (r.ok) { const j = await r.json(); if (j.photoUri) url = j.photoUri; }
    }
  } catch { /* 그대로 시도 */ }
  try {
    const r = await fetch(url, { mode: 'cors', signal: timeout(10000) });
    if (r.ok) { const b = await r.blob(); if (b.type.startsWith('image/')) return await blobToData(b); }
  } catch { /* 다음 방법 */ }
  return viaImage(url);
}

// 만든 PDF를 저장·공유. 공유 창(파일에 저장·카톡 등)을 먼저, 안 되면 내려받기
export async function savePdf(blob, name) {
  const fileName = `${(name || 'Trip Log').replace(/[\\/:*?"<>|]/g, '').trim() || 'Trip Log'}.pdf`;
  const file = new File([blob], fileName, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: fileName }); return 'shared'; }
    catch (e) { if (e?.name === 'AbortError') return 'cancel'; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'download';
}
