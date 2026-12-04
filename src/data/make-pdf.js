// 인쇄 미리보기(.pr-doc)를 A4 PDF 파일로 만든다. 휴대폰(아이폰 홈 화면 앱 포함)에서도 인쇄 창 없이 파일로 저장·공유하려고.
// 화면 밖에 넓은 복사본을 두고 덩어리(일차·장소 단위)별로 그림으로 떠서 페이지에 차곡차곡 붙인다.
// 한 번에 통째로 뜨면 아이폰 캔버스 크기 제한에 걸리므로 덩어리 단위로 나눈다.
const PAGE_W = 210, PAGE_H = 297, MARGIN = 10;
const CW = PAGE_W - MARGIN * 2, CH = PAGE_H - MARGIN * 2;
const RENDER_W = 760; // 화면 밖 복사본 폭(px). A4 본문 폭 190mm에 맞춘 비율
const GAP = 2; // 덩어리 사이 여백(mm)

export async function makePdf(docEl, { onProgress } = {}) {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);

  const wrap = document.createElement('div');
  wrap.style.cssText = `position:fixed;left:-${RENDER_W * 3}px;top:0;width:${RENDER_W}px;pointer-events:none;`;
  const clone = docEl.cloneNode(true);
  clone.style.cssText += ';width:100%;box-shadow:none;border-radius:0;';
  wrap.appendChild(clone);
  docEl.parentElement.appendChild(wrap);

  try {
    // 머리말·꼬리말(반복 줄)은 PDF에선 빼고 본문만
    clone.querySelectorAll('.pr-frame > thead, .pr-frame > tfoot').forEach((el) => el.remove());
    const mmPerPx = CW / RENDER_W;
    const tooTall = (el) => el.getBoundingClientRect().height * mmPerPx > CH * 0.85;
    // 한 쪽보다 큰 덩어리는 안쪽 요소로 쪼갠다 (일차 → 장소 하나하나)
    const pieces = [];
    const collect = (el, brk) => {
      const kids = [...el.children].filter((c) => c.getBoundingClientRect().height > 0);
      if (tooTall(el) && kids.length > 1) kids.forEach((c, i) => collect(c, brk && i === 0));
      else pieces.push({ el, brk });
    };
    clone.querySelectorAll('.pr-frame > tbody > tr > td').forEach((td) => collect(td, td.parentElement.classList.contains('pr-break')));

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    let y = MARGIN;
    const newPage = () => { pdf.addPage(); y = MARGIN; };
    for (let i = 0; i < pieces.length; i++) {
      const { el, brk } = pieces[i];
      if (brk && y > MARGIN) newPage();
      const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false, imageTimeout: 8000 });
      if (!canvas.width || !canvas.height) continue;
      const pxPerMm = canvas.width / CW;
      const hMm = canvas.height / pxPerMm;
      if (hMm <= CH) {
        if (y + hMm > PAGE_H - MARGIN) newPage();
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.85), 'JPEG', MARGIN, y, CW, hMm);
        y += hMm + GAP;
      } else {
        // 그래도 한 쪽보다 길면 잘라서 여러 쪽에
        if (y > MARGIN) newPage();
        let off = 0;
        while (off < canvas.height) {
          const sliceH = Math.min(canvas.height - off, Math.floor(CH * pxPerMm));
          const part = document.createElement('canvas');
          part.width = canvas.width; part.height = sliceH;
          part.getContext('2d').drawImage(canvas, 0, off, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
          pdf.addImage(part.toDataURL('image/jpeg', 0.85), 'JPEG', MARGIN, MARGIN, CW, sliceH / pxPerMm);
          off += sliceH;
          if (off < canvas.height) newPage(); else y = MARGIN + sliceH / pxPerMm + GAP;
        }
      }
      onProgress?.(i + 1, pieces.length);
    }
    return pdf.output('blob');
  } finally {
    wrap.remove();
  }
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
