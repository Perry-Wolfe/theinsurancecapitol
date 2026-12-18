// Renders a PDF into the page with an overlay for signatures, the seal and other marks.
import * as pdfjs from 'pdfjs-dist';
import { h } from './ui.js';

pdfjs.GlobalWorkerOptions.workerSrc = '/notary/app/vendor/pdf.worker.min.mjs';

export async function pageCount(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
  const count = doc.numPages;
  await doc.destroy();
  return count;
}

// Renders every page. onPlace(page, x, y, aspect) is called with normalized coordinates when the user
// clicks a page while placing is on. Returns { el, setMarks, setPlacing, destroy }.
export async function renderDocument(bytes, onPlace) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
  const el = h('div', { class: 'doc-pages' });
  const pages = [];
  let placing = false;

  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = h('canvas', { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    const layer = h('div', { class: 'mark-layer' });
    const wrap = h('div', { class: 'page-wrap', dataset: { page: String(n) } }, canvas, layer);
    wrap.style.maxWidth = `${Math.floor(viewport.width / 1.5)}px`;
    wrap.addEventListener('click', (event) => {
      if (!placing || !onPlace) return;
      const rect = canvas.getBoundingClientRect();
      onPlace(n, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height, canvas.width / canvas.height);
    });
    pages.push({ wrap, layer });
    el.append(wrap);
  }

  function setMarks(marks) {
    for (const { layer } of pages) layer.replaceChildren();
    for (const mark of marks) {
      const target = pages[mark.page - 1];
      if (!target) continue;
      const box = h('div', { class: mark.text ? 'mark mark-text' : 'mark' },
        mark.image ? h('img', { src: mark.image, alt: '' }) : mark.text);
      Object.assign(box.style, {
        left: `${mark.x * 100}%`, top: `${mark.y * 100}%`, width: `${mark.w * 100}%`, height: `${mark.h * 100}%`,
      });
      target.layer.append(box);
    }
  }

  function setPlacing(on) {
    placing = on;
    for (const { wrap } of pages) wrap.classList.toggle('placing', on);
  }

  return { el, setMarks, setPlacing, destroy: () => doc.destroy() };
}
