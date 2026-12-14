// Local, pinned PDF.js: document bytes never leave the authenticated app.
let pdfModule;
const assets = new URL('../assets/pdfjs/', import.meta.url);

export function createInventoryPdfPreview(container, blob, label) {
  const doc = container.ownerDocument;
  const controls = doc.createElement('div');
  controls.className = 'inventory-actions';
  const previous = doc.createElement('button');
  const next = doc.createElement('button');
  for (const button of [previous, next]) {
    button.type = 'button'; button.className = 'btn outline'; button.disabled = true;
  }
  previous.textContent = '이전 페이지'; next.textContent = '다음 페이지';
  const status = doc.createElement('p');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  status.textContent = 'PDF 내용을 불러오는 중…';
  const pages = doc.createElement('div');
  pages.className = 'inventory-pdf-pages';
  controls.append(previous, next);
  container.replaceChildren(controls, status, pages);
  let pdf, loading, task, closed = false, revision = 0, pageNumber = 1, zoom = 100;
  let pendingRender = Promise.resolve();

  async function draw() {
    const version = ++revision;
    if (task) task.cancel();
    const cancelled = pendingRender;
    pendingRender = (async () => {
      await cancelled.catch(() => {});
      if (closed || version !== revision || !pdf) return;
      const page = await pdf.getPage(pageNumber);
      if (closed || version !== revision) return;
      const base = page.getViewport({ scale: 1 });
      const width = Math.max(240, Math.min(container.clientWidth - 24 || 640, 1600));
      const viewport = page.getViewport({ scale: width / base.width * zoom / 100 });
      const pixelRatio = Math.min(globalThis.devicePixelRatio || 1, 2,
        Math.sqrt(16_000_000 / (viewport.width * viewport.height)));
      const canvas = doc.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
      canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
      canvas.style.width = viewport.width + 'px';
      canvas.style.height = viewport.height + 'px';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `${label} · ${pageNumber} / ${pdf.numPages} 페이지`);
      task = page.render({ canvasContext: canvas.getContext('2d'), viewport,
        transform: pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0] });
      await task.promise;
      if (closed || version !== revision) return;
      pages.replaceChildren(canvas);
      status.textContent = `${pageNumber} / ${pdf.numPages} 페이지`;
      previous.disabled = pageNumber <= 1;
      next.disabled = pageNumber >= pdf.numPages;
      page.cleanup();
    })().catch(error => {
      if (!closed && version === revision && error?.name !== 'RenderingCancelledException') {
        status.textContent = 'PDF 내용을 표시하지 못했습니다. 다운로드하여 확인하세요.';
      }
    });
    return pendingRender;
  }
  previous.onclick = () => { if (pageNumber > 1) { --pageNumber; return draw(); } };
  next.onclick = () => { if (pdf && pageNumber < pdf.numPages) { ++pageNumber; return draw(); } };
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (pdf) void draw(); }) : null;
  resize?.observe(container);
  const ready = (async () => {
    pdfModule ||= import('../assets/pdfjs/pdf.mjs');
    const engine = await pdfModule;
    if (closed) return;
    engine.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', assets).href;
    loading = engine.getDocument({ data: new Uint8Array(await blob.arrayBuffer()),
      cMapUrl: new URL('cmaps/', assets).href, cMapPacked: true,
      standardFontDataUrl: new URL('standard_fonts/', assets).href,
      wasmUrl: new URL('wasm/', assets).href, isEvalSupported: false, enableXfa: false });
    loading.onPassword = () => {
      status.textContent = '암호가 설정된 PDF입니다. 다운로드하여 열어 주세요.';
      void loading.destroy();
    };
    pdf = await loading.promise;
    if (closed) { await pdf.destroy(); return; }
    await draw();
  })().catch(() => {
    if (!closed && !status.textContent.startsWith('암호가')) {
      status.textContent = 'PDF 내용을 표시하지 못했습니다. 다운로드하여 확인하세요.';
    }
  });
  return {
    ready,
    setZoom(value) { zoom = Math.max(75, Math.min(300, Number(value) || 100)); return draw(); },
    destroy() {
      closed = true; ++revision; resize?.disconnect(); task?.cancel();
      if (loading) void loading.destroy().catch(() => {});
      pages.replaceChildren();
    }
  };
}
