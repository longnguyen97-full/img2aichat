const CAPTURE_STORAGE_KEY = 'img2aichat_capture';
const MIN_CREATE_SIZE = 12;
const MIN_CROP_SIZE = 20;
const HANDLE_RADIUS = 7;
const AI_OPTIMAL_SLICE_HEIGHT = 1800;

const canvasStage = document.getElementById('canvas-stage');
const canvasWrapper = document.getElementById('canvas-wrapper');
const emptyState = document.getElementById('empty-state');
const fileFallback = document.getElementById('file-fallback');
const editorCanvas = document.getElementById('editor-canvas');
const ctx = editorCanvas.getContext('2d');

const imageInfoEl = document.getElementById('image-info');
const overlapInput = document.getElementById('overlap-input');
const btnClearCrops = document.getElementById('btn-clear-crops');
const btnSmartSlice = document.getElementById('btn-smart-slice');
const btnZoomFit = document.getElementById('btn-zoom-fit');
const btnZoomWidth = document.getElementById('btn-zoom-width');
const btnZoom100 = document.getElementById('btn-zoom-100');

const cropCountEl = document.getElementById('crop-count');
const cropListEl = document.getElementById('crop-list');
const bulkBar = document.getElementById('bulk-bar');
const selectAllCrops = document.getElementById('select-all-crops');
const bulkSelectLabel = document.getElementById('bulk-select-label');
const btnBulkCopy = document.getElementById('btn-bulk-copy');
const btnBulkDownload = document.getElementById('btn-bulk-download');
const btnBulkDelete = document.getElementById('btn-bulk-delete');
const sequentialBar = document.getElementById('sequential-bar');
const seqCounterEl = document.getElementById('seq-counter');
const btnPrevSlice = document.getElementById('btn-prev-slice');
const btnCopyNext = document.getElementById('btn-copy-next');
const btnNextSlice = document.getElementById('btn-next-slice');

const promptInput = document.getElementById('prompt-input');
const btnCopyPrompt = document.getElementById('btn-copy-prompt');
const btnClearPrompt = document.getElementById('btn-clear-prompt');
const toastEl = document.getElementById('toast');

const AI_LABELS = {
  gemini: 'Gemini',
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  aistudio: 'Google AI Studio',
  perplexity: 'Perplexity',
  grok: 'Grok',
};

const sourceCanvas = document.createElement('canvas');
const sourceCtx = sourceCanvas.getContext('2d');

let zoomMode = 'fit'; // 'fit' | 'width' | '100'
let displayScale = 1;
let crops = [];
let activeCropIndex = -1;
let nextCropId = 1;
const selectedCropIds = new Set();
let toastTimer = null;

// Drag interaction state
let dragState = null;

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 2600);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image data.'));
    img.src = src;
  });
}

function showEmptyState() {
  canvasWrapper.classList.add('hidden');
  emptyState.classList.remove('hidden');
  imageInfoEl.textContent = 'No image';
}

function showCanvasState() {
  emptyState.classList.add('hidden');
  canvasWrapper.classList.remove('hidden');
  imageInfoEl.textContent = `${sourceCanvas.width} × ${sourceCanvas.height} px`;
}

async function initCapture() {
  try {
    const data = await chrome.storage.local.get(CAPTURE_STORAGE_KEY);
    const capture = data?.[CAPTURE_STORAGE_KEY];
    if (!capture) {
      showEmptyState();
      return;
    }

    await chrome.storage.local.remove(CAPTURE_STORAGE_KEY);

    if (capture.mode === 'single' && capture.dataUrl) {
      const img = await loadImage(capture.dataUrl);
      sourceCanvas.width = img.naturalWidth;
      sourceCanvas.height = img.naturalHeight;
      sourceCtx.drawImage(img, 0, 0);
      showCanvasState();
      applyDefaultZoomForImage();
      return;
    }

    if (capture.mode === 'fullpage' && Array.isArray(capture.frames) && capture.frames.length > 0) {
      const frameImages = await Promise.all(capture.frames.map((f) => loadImage(f.dataUrl)));
      const firstImg = frameImages[0];
      const meta = capture.meta || {};
      const scale = meta.viewportWidth ? firstImg.naturalWidth / meta.viewportWidth : 1;
      const totalWidth = firstImg.naturalWidth;
      const lastFrame = capture.frames[capture.frames.length - 1];

      if (!meta.isInnerContainer) {
        const totalHeight = Math.max(
          firstImg.naturalHeight,
          Math.round(((lastFrame.scrollY || 0) + (meta.viewportHeight || firstImg.naturalHeight / scale)) * scale)
        );

        sourceCanvas.width = totalWidth;
        sourceCanvas.height = totalHeight;
        sourceCtx.fillStyle = '#ffffff';
        sourceCtx.fillRect(0, 0, totalWidth, totalHeight);

        for (let i = 0; i < capture.frames.length; i++) {
          const frame = capture.frames[i];
          const img = frameImages[i];
          let dy = Math.round((frame.scrollY || 0) * scale);
          if (dy + img.naturalHeight > totalHeight) {
            dy = Math.max(0, totalHeight - img.naturalHeight);
          }
          sourceCtx.drawImage(img, 0, dy);
        }
      } else {
        const topPx = Math.round((meta.containerTop || 0) * scale);
        const containerHPx = Math.round((meta.containerHeight || firstImg.naturalHeight / scale) * scale);
        const bottomStripPx = Math.max(0, firstImg.naturalHeight - (topPx + containerHPx));
        const lastScrollPx = Math.round((lastFrame.scrollY || 0) * scale);
        const totalHeight = Math.max(
          firstImg.naturalHeight,
          topPx + lastScrollPx + containerHPx + bottomStripPx
        );

        sourceCanvas.width = totalWidth;
        sourceCanvas.height = totalHeight;
        sourceCtx.fillStyle = '#ffffff';
        sourceCtx.fillRect(0, 0, totalWidth, totalHeight);

        sourceCtx.drawImage(firstImg, 0, 0);

        for (let i = 1; i < capture.frames.length; i++) {
          const frame = capture.frames[i];
          const img = frameImages[i];
          const destY = topPx + Math.round((frame.scrollY || 0) * scale);
          sourceCtx.drawImage(
            img,
            0,
            topPx,
            totalWidth,
            containerHPx,
            0,
            destY,
            totalWidth,
            containerHPx
          );
        }

        if (bottomStripPx > 0) {
          const lastImg = frameImages[frameImages.length - 1];
          sourceCtx.drawImage(
            lastImg,
            0,
            topPx + containerHPx,
            totalWidth,
            bottomStripPx,
            0,
            totalHeight - bottomStripPx,
            totalWidth,
            bottomStripPx
          );
        }
      }

      showCanvasState();
      applyDefaultZoomForImage();
      return;
    }

    showEmptyState();
  } catch (err) {
    console.error(err);
    showEmptyState();
    showToast('Failed to load screenshot: ' + (err?.message || 'Unknown error'));
  }
}

function setZoomMode(mode) {
  zoomMode = mode;
  btnZoomFit.classList.toggle('active', mode === 'fit');
  btnZoomWidth.classList.toggle('active', mode === 'width');
  btnZoom100.classList.toggle('active', mode === '100');
  updateCanvasDisplaySize();
  render();
}

function applyDefaultZoomForImage() {
  if (sourceCanvas.height > sourceCanvas.width * 2) {
    setZoomMode('width');
    canvasStage.scrollTop = 0;
  } else {
    setZoomMode('fit');
  }
}

function updateCanvasDisplaySize() {
  if (!sourceCanvas.width || !sourceCanvas.height) return;

  canvasStage.classList.remove('zoom-100', 'zoom-width');

  if (zoomMode === '100') {
    canvasStage.classList.add('zoom-100');
    displayScale = 1;
  } else if (zoomMode === 'width') {
    canvasStage.classList.add('zoom-width');
    const maxW = Math.max(200, canvasStage.clientWidth - 48);
    displayScale = Math.min(1, maxW / sourceCanvas.width);
  } else {
    const maxW = Math.max(200, canvasStage.clientWidth - 40);
    const maxH = Math.max(200, canvasStage.clientHeight - 40);
    displayScale = Math.min(1, maxW / sourceCanvas.width, maxH / sourceCanvas.height);
  }

  editorCanvas.width = Math.max(1, Math.round(sourceCanvas.width * displayScale));
  editorCanvas.height = Math.max(1, Math.round(sourceCanvas.height * displayScale));
}

function clampRect(rect) {
  const maxW = sourceCanvas.width;
  const maxH = sourceCanvas.height;
  const w = Math.max(MIN_CROP_SIZE, Math.min(maxW, Math.round(rect.w)));
  const h = Math.max(MIN_CROP_SIZE, Math.min(maxH, Math.round(rect.h)));
  const x = Math.max(0, Math.min(maxW - w, Math.round(rect.x)));
  const y = Math.max(0, Math.min(maxH - h, Math.round(rect.y)));
  return { ...rect, x, y, w, h };
}

function getHandlePositions(crop) {
  const x = crop.x * displayScale;
  const y = crop.y * displayScale;
  const w = crop.w * displayScale;
  const h = crop.h * displayScale;
  const mx = x + w / 2;
  const my = y + h / 2;
  return {
    nw: { x, y },
    n: { x: mx, y },
    ne: { x: x + w, y },
    e: { x: x + w, y: my },
    se: { x: x + w, y: y + h },
    s: { x: mx, y: y + h },
    sw: { x, y: y + h },
    w: { x, y: my },
  };
}

function render(previewRect = null) {
  if (!sourceCanvas.width) return;

  const cw = editorCanvas.width;
  const ch = editorCanvas.height;
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(sourceCanvas, 0, 0, cw, ch);

  if (crops.length > 0 || previewRect) {
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fillRect(0, 0, cw, ch);

    const drawClearBox = (rect) => {
      const dx = rect.x * displayScale;
      const dy = rect.y * displayScale;
      const dw = rect.w * displayScale;
      const dh = rect.h * displayScale;
      ctx.save();
      ctx.beginPath();
      ctx.rect(dx, dy, dw, dh);
      ctx.clip();
      ctx.drawImage(sourceCanvas, 0, 0, cw, ch);
      ctx.restore();
    };

    crops.forEach(drawClearBox);
    if (previewRect) drawClearBox(previewRect);
    ctx.restore();
  }

  crops.forEach((crop, idx) => {
    const isActive = idx === activeCropIndex;
    const dx = crop.x * displayScale;
    const dy = crop.y * displayScale;
    const dw = crop.w * displayScale;
    const dh = crop.h * displayScale;

    ctx.save();
    ctx.strokeStyle = isActive ? '#06b6d4' : '#818cf8';
    ctx.lineWidth = isActive ? 2.5 : 1.75;
    ctx.strokeRect(dx, dy, dw, dh);

    // Badge #N + size
    const label = `#${idx + 1} · ${crop.w}×${crop.h}`;
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const textW = ctx.measureText(label).width;
    const badgeW = textW + 12;
    const badgeH = 20;
    const badgeY = dy >= badgeH + 4 ? dy - badgeH - 2 : dy + 4;
    const badgeX = Math.max(2, Math.min(cw - badgeW - 2, dx));

    ctx.fillStyle = isActive ? '#0891b2' : '#4f46e5';
    ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, badgeX + 6, badgeY + badgeH / 2);

    if (isActive) {
      const handles = getHandlePositions(crop);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0891b2';
      ctx.lineWidth = 1.5;
      for (const pos of Object.values(handles)) {
        ctx.beginPath();
        ctx.rect(pos.x - 4, pos.y - 4, 8, 8);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  });

  if (previewRect) {
    const dx = previewRect.x * displayScale;
    const dy = previewRect.y * displayScale;
    const dw = previewRect.w * displayScale;
    const dh = previewRect.h * displayScale;
    ctx.save();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(dx, dy, dw, dh);
    ctx.restore();
  }
}

function getCropCanvas(crop) {
  const c = document.createElement('canvas');
  c.width = crop.w;
  c.height = crop.h;
  c.getContext('2d').drawImage(
    sourceCanvas,
    crop.x,
    crop.y,
    crop.w,
    crop.h,
    0,
    0,
    crop.w,
    crop.h
  );
  return c;
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to export PNG image.'));
    }, 'image/png');
  });
}

async function copyCropToClipboard(index) {
  const crop = crops[index];
  if (!crop) return false;

  const cropCanvas = getCropCanvas(crop);
  const blob = await canvasToBlob(cropCanvas);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  return true;
}

function downloadCrop(index) {
  const crop = crops[index];
  if (!crop) return;
  const url = getCropCanvas(crop).toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `img2aichat-piece-${index + 1}.png`;
  a.click();
}

function removeCrop(index) {
  crops.splice(index, 1);
  if (crops.length === 0) {
    activeCropIndex = -1;
  } else if (activeCropIndex >= crops.length) {
    activeCropIndex = crops.length - 1;
  }
  render();
  renderSidebar();
}

function syncSelectedIds() {
  const validIds = new Set(crops.map((c) => c.id));
  for (const id of selectedCropIds) {
    if (!validIds.has(id)) selectedCropIds.delete(id);
  }
}

function getSelectedCrops() {
  return crops.filter((c) => selectedCropIds.has(c.id));
}

function renderBulkBar() {
  if (crops.length === 0) {
    bulkBar.classList.add('hidden');
    return;
  }

  bulkBar.classList.remove('hidden');
  const count = selectedCropIds.size;
  selectAllCrops.checked = count > 0 && count === crops.length;
  selectAllCrops.indeterminate = count > 0 && count < crops.length;
  bulkSelectLabel.textContent = count > 0 ? `Selected ${count}/${crops.length}` : 'Select all';

  const disabled = count === 0;
  btnBulkCopy.disabled = disabled;
  btnBulkDownload.disabled = disabled;
  btnBulkDelete.disabled = disabled;

  btnBulkCopy.textContent = count > 0 ? `Copy (${count})` : 'Copy';
  btnBulkDownload.textContent = count > 0 ? `Download (${count})` : 'Download';
  btnBulkDelete.textContent = count > 0 ? `Delete (${count})` : 'Delete';
}

function stitchCropsCanvas(list) {
  if (list.length === 1) return getCropCanvas(list[0]);

  const gap = 12;
  const maxW = Math.max(...list.map((c) => c.w));
  const totalH = list.reduce((sum, c) => sum + c.h, 0) + gap * (list.length - 1);

  const merged = document.createElement('canvas');
  merged.width = maxW;
  merged.height = totalH;
  const mCtx = merged.getContext('2d');
  mCtx.fillStyle = '#ffffff';
  mCtx.fillRect(0, 0, maxW, totalH);

  let y = 0;
  for (const crop of list) {
    mCtx.drawImage(sourceCanvas, crop.x, crop.y, crop.w, crop.h, 0, y, crop.w, crop.h);
    y += crop.h + gap;
  }
  return merged;
}

function renderSidebar() {
  syncSelectedIds();
  renderBulkBar();
  cropCountEl.textContent = String(crops.length);

  if (crops.length === 0) {
    sequentialBar.classList.add('hidden');
    cropListEl.innerHTML =
      '<p class="empty-crops">No slices yet. Drag on the image to crop, pick Slice 2x/3x/4x or AI Smart Slice, or send the full image.</p>';
    return;
  }

  if (activeCropIndex < 0 || activeCropIndex >= crops.length) {
    activeCropIndex = 0;
  }

  sequentialBar.classList.remove('hidden');
  seqCounterEl.textContent = `Slice ${activeCropIndex + 1} / ${crops.length}`;
  cropListEl.innerHTML = '';

  crops.forEach((crop, idx) => {
    const card = document.createElement('div');
    card.className = 'crop-card' + (idx === activeCropIndex ? ' active' : '');

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'crop-check';
    checkbox.checked = selectedCropIds.has(crop.id);
    checkbox.setAttribute('aria-label', `Select slice #${idx + 1}`);
    checkbox.addEventListener('click', (e) => e.stopPropagation());
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        selectedCropIds.add(crop.id);
      } else {
        selectedCropIds.delete(crop.id);
      }
      renderBulkBar();
    });

    const thumb = document.createElement('img');
    thumb.className = 'crop-thumb';
    thumb.alt = `Slice #${idx + 1}`;
    thumb.src = getCropCanvas(crop).toDataURL('image/png');

    const meta = document.createElement('div');
    meta.className = 'crop-meta';

    const titleRow = document.createElement('div');
    titleRow.className = 'crop-title-row';

    const title = document.createElement('span');
    title.className = 'crop-title';
    title.textContent = `Slice #${idx + 1}`;

    const size = document.createElement('span');
    size.className = 'crop-size';
    size.textContent = `${crop.w} × ${crop.h}`;

    titleRow.append(title, size);

    const actions = document.createElement('div');
    actions.className = 'crop-actions';

    const btnCopy = document.createElement('button');
    btnCopy.type = 'button';
    btnCopy.className = 'mini-btn';
    btnCopy.textContent = 'Copy';
    btnCopy.addEventListener('click', async (e) => {
      e.stopPropagation();
      activeCropIndex = idx;
      render();
      renderSidebar();
      try {
        await copyCropToClipboard(idx);
        showToast(`Copied Slice #${idx + 1} to Clipboard`);
      } catch (err) {
        showToast('Failed to copy image: ' + err.message);
      }
    });

    const btnDl = document.createElement('button');
    btnDl.type = 'button';
    btnDl.className = 'mini-btn';
    btnDl.textContent = 'Download';
    btnDl.addEventListener('click', (e) => {
      e.stopPropagation();
      downloadCrop(idx);
    });

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'mini-btn danger';
    btnDel.textContent = 'Delete';
    btnDel.addEventListener('click', (e) => {
      e.stopPropagation();
      removeCrop(idx);
    });

    actions.append(btnCopy, btnDl, btnDel);
    meta.append(titleRow, actions);
    card.append(checkbox, thumb, meta);

    card.addEventListener('click', () => {
      activeCropIndex = idx;
      render();
      renderSidebar();
    });

    cropListEl.appendChild(card);
  });
}

function applyAutoSlice(count) {
  if (!sourceCanvas.width || !sourceCanvas.height) return;
  const overlapPct = Math.max(0, Math.min(20, Number(overlapInput.value) || 0));
  const totalW = sourceCanvas.width;
  const totalH = sourceCanvas.height;
  const baseH = totalH / count;
  const overlapPx = Math.round(baseH * (overlapPct / 100));

  const newCrops = [];
  for (let i = 0; i < count; i++) {
    const startY = Math.max(0, Math.round(i * baseH - (i > 0 ? overlapPx : 0)));
    const endY = Math.min(totalH, Math.round((i + 1) * baseH + (i < count - 1 ? overlapPx : 0)));
    newCrops.push({
      id: nextCropId++,
      x: 0,
      y: startY,
      w: totalW,
      h: Math.max(MIN_CROP_SIZE, endY - startY),
    });
  }

  selectedCropIds.clear();
  crops = newCrops;
  activeCropIndex = 0;
  render();
  renderSidebar();
  showToast(`Sliced into ${count} pieces (${overlapPct}% overlap)`);
}

function getPointerCoords(e) {
  const rect = editorCanvas.getBoundingClientRect();
  const displayX = e.clientX - rect.left;
  const displayY = e.clientY - rect.top;
  const scaleX = sourceCanvas.width / rect.width;
  const scaleY = sourceCanvas.height / rect.height;
  return {
    displayX,
    displayY,
    nativeX: Math.max(0, Math.min(sourceCanvas.width, displayX * scaleX)),
    nativeY: Math.max(0, Math.min(sourceCanvas.height, displayY * scaleY)),
  };
}

function hitTestHandle(displayX, displayY, crop) {
  const handles = getHandlePositions(crop);
  for (const [name, pos] of Object.entries(handles)) {
    if (
      Math.abs(displayX - pos.x) <= HANDLE_RADIUS &&
      Math.abs(displayY - pos.y) <= HANDLE_RADIUS
    ) {
      return name;
    }
  }
  return null;
}

function hitTestCrop(nativeX, nativeY) {
  for (let i = crops.length - 1; i >= 0; i--) {
    const c = crops[i];
    if (nativeX >= c.x && nativeX <= c.x + c.w && nativeY >= c.y && nativeY <= c.y + c.h) {
      return i;
    }
  }
  return -1;
}

editorCanvas.addEventListener('mousedown', (e) => {
  if (!sourceCanvas.width || e.button !== 0) return;
  const pt = getPointerCoords(e);

  if (activeCropIndex >= 0 && crops[activeCropIndex]) {
    const handle = hitTestHandle(pt.displayX, pt.displayY, crops[activeCropIndex]);
    if (handle) {
      dragState = {
        mode: 'resize',
        handle,
        index: activeCropIndex,
        startNativeX: pt.nativeX,
        startNativeY: pt.nativeY,
        orig: { ...crops[activeCropIndex] },
      };
      return;
    }
  }

  const hitIdx = hitTestCrop(pt.nativeX, pt.nativeY);
  if (hitIdx >= 0) {
    activeCropIndex = hitIdx;
    dragState = {
      mode: 'move',
      index: hitIdx,
      startNativeX: pt.nativeX,
      startNativeY: pt.nativeY,
      orig: { ...crops[hitIdx] },
    };
    render();
    renderSidebar();
    return;
  }

  dragState = {
    mode: 'create',
    startNativeX: pt.nativeX,
    startNativeY: pt.nativeY,
    currentRect: { x: pt.nativeX, y: pt.nativeY, w: 0, h: 0 },
  };
});

window.addEventListener('mousemove', (e) => {
  if (!dragState) return;
  const pt = getPointerCoords(e);
  const dx = pt.nativeX - dragState.startNativeX;
  const dy = pt.nativeY - dragState.startNativeY;

  if (dragState.mode === 'create') {
    const x = Math.min(dragState.startNativeX, pt.nativeX);
    const y = Math.min(dragState.startNativeY, pt.nativeY);
    const w = Math.abs(dx);
    const h = Math.abs(dy);
    dragState.currentRect = {
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
    };
    render(dragState.currentRect);
    return;
  }

  if (dragState.mode === 'move') {
    const orig = dragState.orig;
    const nx = Math.max(0, Math.min(sourceCanvas.width - orig.w, Math.round(orig.x + dx)));
    const ny = Math.max(0, Math.min(sourceCanvas.height - orig.h, Math.round(orig.y + dy)));
    crops[dragState.index] = { ...orig, x: nx, y: ny };
    render();
    return;
  }

  if (dragState.mode === 'resize') {
    const o = dragState.orig;
    let left = o.x;
    let top = o.y;
    let right = o.x + o.w;
    let bottom = o.y + o.h;
    const h = dragState.handle;

    if (h.includes('w')) left = Math.min(right - MIN_CROP_SIZE, Math.max(0, Math.round(o.x + dx)));
    if (h.includes('e')) right = Math.max(left + MIN_CROP_SIZE, Math.min(sourceCanvas.width, Math.round(o.x + o.w + dx)));
    if (h.includes('n')) top = Math.min(bottom - MIN_CROP_SIZE, Math.max(0, Math.round(o.y + dy)));
    if (h.includes('s')) bottom = Math.max(top + MIN_CROP_SIZE, Math.min(sourceCanvas.height, Math.round(o.y + o.h + dy)));

    crops[dragState.index] = {
      ...o,
      x: left,
      y: top,
      w: right - left,
      h: bottom - top,
    };
    render();
  }
});

window.addEventListener('mouseup', () => {
  if (!dragState) return;
  const state = dragState;
  dragState = null;

  if (state.mode === 'create') {
    const r = state.currentRect;
    if (r.w >= MIN_CREATE_SIZE && r.h >= MIN_CREATE_SIZE) {
      crops.push(clampRect({ id: nextCropId++, ...r }));
      activeCropIndex = crops.length - 1;
    }
    render();
    renderSidebar();
    return;
  }

  render();
  renderSidebar();
});

async function copyActiveAndAdvance() {
  if (crops.length === 0) return;
  const currentIdx = activeCropIndex >= 0 ? activeCropIndex : 0;
  try {
    await copyCropToClipboard(currentIdx);
    const nextIdx = (currentIdx + 1) % crops.length;
    if (crops.length > 1) {
      showToast(`Copied Slice #${currentIdx + 1} — ready for Slice #${nextIdx + 1}`);
      activeCropIndex = nextIdx;
      render();
      renderSidebar();
    } else {
      showToast(`Copied Slice #${currentIdx + 1} to Clipboard`);
    }
  } catch (err) {
    showToast('Failed to copy image: ' + err.message);
  }
}

function stepActiveSlice(delta) {
  if (crops.length === 0) return;
  activeCropIndex = (activeCropIndex + delta + crops.length) % crops.length;
  render();
  renderSidebar();
}

async function sendToAI(target) {
  if (!sourceCanvas.width) {
    showToast('No image to send.');
    return;
  }

  const selected = getSelectedCrops();
  const exportTargets =
    selected.length > 0
      ? selected.map((c) => getCropCanvas(c))
      : crops.length > 0
      ? crops.map((c) => getCropCanvas(c))
      : [sourceCanvas];

  const images = exportTargets.map((c) => c.toDataURL('image/png'));
  const prompt = promptInput.value.trim();

  // Copy first piece to clipboard as fallback
  try {
    const firstBlob = await canvasToBlob(exportTargets[0]);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': firstBlob })]);
  } catch {
    // Non-fatal fallback
  }

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'SEND_TO_AI',
      target,
      images,
      prompt,
    });
    if (res?.ok) {
      const label = AI_LABELS[target] || target;
      showToast(`Opening ${label} and attaching ${images.length} image(s)...`);
    } else {
      showToast(res?.error || 'Failed to send to AI.');
    }
  } catch (err) {
    showToast('Error sending to AI: ' + (err?.message || 'Unknown error'));
  }
}

document.querySelectorAll('[data-slice]').forEach((btn) => {
  btn.addEventListener('click', () => applyAutoSlice(Number(btn.dataset.slice)));
});

btnClearCrops.addEventListener('click', () => {
  selectedCropIds.clear();
  crops = [];
  activeCropIndex = -1;
  render();
  renderSidebar();
});

selectAllCrops.addEventListener('change', () => {
  if (selectAllCrops.checked) {
    crops.forEach((c) => selectedCropIds.add(c.id));
  } else {
    selectedCropIds.clear();
  }
  renderSidebar();
});

btnBulkCopy.addEventListener('click', async () => {
  const selected = getSelectedCrops();
  if (selected.length === 0) return;
  try {
    const canvas = stitchCropsCanvas(selected);
    const blob = await canvasToBlob(canvas);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    if (selected.length === 1) {
      showToast('Copied 1 slice to Clipboard');
    } else {
      showToast(`Merged & copied ${selected.length} slices as 1 image`);
    }
  } catch (err) {
    showToast('Failed to copy image: ' + err.message);
  }
});

btnBulkDownload.addEventListener('click', async () => {
  const selected = getSelectedCrops();
  if (selected.length === 0) return;
  showToast(`Downloading ${selected.length} slices...`);
  for (const crop of selected) {
    const originalIdx = crops.findIndex((c) => c.id === crop.id);
    downloadCrop(originalIdx);
    await new Promise((r) => setTimeout(r, 150));
  }
});

btnBulkDelete.addEventListener('click', () => {
  const count = selectedCropIds.size;
  if (count === 0) return;
  crops = crops.filter((c) => !selectedCropIds.has(c.id));
  selectedCropIds.clear();
  if (crops.length === 0) {
    activeCropIndex = -1;
  } else if (activeCropIndex >= crops.length) {
    activeCropIndex = crops.length - 1;
  }
  render();
  renderSidebar();
  showToast(`Deleted ${count} slice(s)`);
});

btnSmartSlice.addEventListener('click', () => {
  if (!sourceCanvas.width || !sourceCanvas.height) return;
  const count = Math.max(1, Math.ceil(sourceCanvas.height / AI_OPTIMAL_SLICE_HEIGHT));
  applyAutoSlice(count);
  const avgH = Math.round(sourceCanvas.height / count);
  showToast(`AI Smart Slice: ${count} pieces (~${avgH}px each)`);
});

btnZoomFit.addEventListener('click', () => setZoomMode('fit'));
btnZoomWidth.addEventListener('click', () => setZoomMode('width'));
btnZoom100.addEventListener('click', () => setZoomMode('100'));

btnPrevSlice.addEventListener('click', () => stepActiveSlice(-1));
btnNextSlice.addEventListener('click', () => stepActiveSlice(1));
btnCopyNext.addEventListener('click', copyActiveAndAdvance);

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    promptInput.value = chip.dataset.prompt || chip.textContent;
    promptInput.focus();
  });
});

btnCopyPrompt.addEventListener('click', async () => {
  const text = promptInput.value.trim();
  if (!text) return;
  await navigator.clipboard.writeText(text);
  showToast('Prompt copied to Clipboard');
});

btnClearPrompt.addEventListener('click', () => {
  promptInput.value = '';
});

document.querySelectorAll('[data-ai-target]').forEach((btn) => {
  btn.addEventListener('click', () => sendToAI(btn.dataset.aiTarget));
});

fileFallback.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const img = await loadImage(reader.result);
    sourceCanvas.width = img.naturalWidth;
    sourceCanvas.height = img.naturalHeight;
    sourceCtx.drawImage(img, 0, 0);
    crops = [];
    activeCropIndex = -1;
    showCanvasState();
    applyDefaultZoomForImage();
    renderSidebar();
  };
  reader.readAsDataURL(file);
});

window.addEventListener('resize', () => {
  if ((zoomMode === 'fit' || zoomMode === 'width') && sourceCanvas.width) {
    updateCanvasDisplaySize();
    render();
  }
});

window.addEventListener('keydown', async (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if ((e.key === 'Delete' || e.key === 'Backspace') && activeCropIndex >= 0) {
    e.preventDefault();
    removeCrop(activeCropIndex);
    return;
  }

  if (e.key === '[') {
    e.preventDefault();
    stepActiveSlice(-1);
    return;
  }

  if (e.key === ']') {
    e.preventDefault();
    stepActiveSlice(1);
    return;
  }

  if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    await copyActiveAndAdvance();
    return;
  }

  if (/^[1-9]$/.test(e.key)) {
    const idx = Number(e.key) - 1;
    if (idx < crops.length) {
      e.preventDefault();
      activeCropIndex = idx;
      render();
      renderSidebar();
      try {
        await copyCropToClipboard(idx);
        showToast(`Selected & copied Slice #${idx + 1}`);
      } catch (err) {
        showToast('Failed to copy image: ' + err.message);
      }
    }
  }
});

initCapture();
