import { MAX_SLICES, dom, pushHistory, showToast, state } from './state.js';
import {
  canvasToBlob,
  exportCanvasToDataUrl,
  getCropCanvas,
  render,
} from './canvas-renderer.js';
import { addExternalImageFiles } from './external-images.js';

const thumbCache = new Map();
const THUMB_MAX_WIDTH = 320;

function getThumbKey(crop) {
  if (crop.kind === 'image') {
    return `${crop.id}:image`;
  }
  return `${crop.id}:${crop.x},${crop.y},${crop.w},${crop.h}:${state.annotationsVersion}`;
}

function getThumbnailDataUrl(crop) {
  const key = getThumbKey(crop);
  if (thumbCache.has(key)) {
    return thumbCache.get(key);
  }

  let dataUrl;
  if (crop.kind === 'image') {
    if (crop.imageEl) {
      const scale = Math.min(1, THUMB_MAX_WIDTH / Math.max(1, crop.w));
      const w = Math.max(1, Math.round(crop.w * scale));
      const h = Math.max(1, Math.round(crop.h * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(crop.imageEl, 0, 0, crop.w, crop.h, 0, 0, w, h);
      dataUrl = c.toDataURL('image/webp', 0.75);
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = c.toDataURL('image/png');
      }
    } else {
      dataUrl = crop.dataUrl;
    }
  } else {
    const base = getCropCanvas(crop, 0);
    const scale = Math.min(1, THUMB_MAX_WIDTH / Math.max(1, crop.w));
    const w = Math.max(1, Math.round(crop.w * scale));
    const h = Math.max(1, Math.round(crop.h * scale));

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(base, 0, 0, crop.w, crop.h, 0, 0, w, h);

    dataUrl = c.toDataURL('image/webp', 0.75);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = c.toDataURL('image/png');
    }
  }
  thumbCache.set(key, dataUrl);
  return dataUrl;
}

function pruneThumbCache() {
  const validKeys = new Set(state.crops.map(getThumbKey));
  for (const key of thumbCache.keys()) {
    if (!validKeys.has(key)) {
      thumbCache.delete(key);
    }
  }
}

export async function copyCropToClipboard(index) {
  const crop = state.crops[index];
  if (!crop) return false;
  const cropCanvas = getCropCanvas(crop, state.settings.maxWidth);
  const blob = await canvasToBlob(cropCanvas, 'image/png');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  return true;
}

export function downloadCrop(index) {
  const crop = state.crops[index];
  if (!crop) return;
  const format = state.settings.format || 'png';
  const ext = format === 'jpeg' ? 'jpg' : format;
  const url = exportCanvasToDataUrl(getCropCanvas(crop, state.settings.maxWidth), format);
  const a = document.createElement('a');
  a.href = url;
  a.download = `img2aichat-piece-${index + 1}.${ext}`;
  a.click();
}

export function removeCrop(index) {
  if (index < 0 || index >= state.crops.length) return;
  pushHistory();
  state.crops.splice(index, 1);
  if (state.crops.length === 0) {
    state.activeCropIndex = -1;
  } else if (state.activeCropIndex >= state.crops.length) {
    state.activeCropIndex = state.crops.length - 1;
  }
  render();
  renderSidebar();
}

function syncSelectedIds() {
  const validIds = new Set(state.crops.map((c) => c.id));
  for (const id of state.selectedCropIds) {
    if (!validIds.has(id)) state.selectedCropIds.delete(id);
  }
}

export function getSelectedCrops() {
  return state.crops.filter((c) => state.selectedCropIds.has(c.id));
}

export function updateSendScopeBadge() {
  if (!dom.sendScopeBadge) return;
  const selectedCount = state.selectedCropIds.size;
  const total = state.crops.length;
  if (selectedCount > 0) {
    dom.sendScopeBadge.textContent = `Selected (${selectedCount})`;
  } else if (total > 0) {
    dom.sendScopeBadge.textContent = `All ${total} slice${total > 1 ? 's' : ''}`;
  } else {
    dom.sendScopeBadge.textContent = 'Full image';
  }
}

export function syncFilmstripVisibility() {
  if (!dom.filmstrip) return;
  if (state.crops.length === 0) {
    state.filmstripMinimized = false;
    dom.filmstrip.classList.add('hidden');
    dom.filmstrip.classList.remove('minimized');
    return;
  }

  dom.filmstrip.classList.remove('hidden');
  dom.filmstrip.classList.toggle('minimized', state.filmstripMinimized);
  if (dom.btnToggleFilmstrip) {
    dom.btnToggleFilmstrip.textContent = state.filmstripMinimized ? '▴' : '▾';
    dom.btnToggleFilmstrip.setAttribute('aria-expanded', String(!state.filmstripMinimized));
  }
}

export function renderBulkBar() {
  updateSendScopeBadge();
  if (state.crops.length === 0) {
    dom.bulkBar.classList.add('hidden');
    return;
  }

  dom.bulkBar.classList.remove('hidden');
  const count = state.selectedCropIds.size;
  dom.selectAllCrops.checked = count > 0 && count === state.crops.length;
  dom.selectAllCrops.indeterminate = count > 0 && count < state.crops.length;
  dom.bulkSelectLabel.textContent =
    count > 0 ? `Selected ${count}/${state.crops.length}` : 'Select all';

  const disabled = count === 0;
  dom.btnBulkCopy.disabled = disabled;
  dom.btnBulkDownload.disabled = disabled;
  dom.btnBulkDelete.disabled = disabled;

  dom.btnBulkCopy.textContent = count > 0 ? `Copy (${count})` : 'Copy';
  dom.btnBulkDownload.textContent = count > 0 ? `Download (${count})` : 'Download';
  dom.btnBulkDelete.textContent = count > 0 ? `Delete (${count})` : 'Delete';
}

export function stitchCropsCanvas(list) {
  if (list.length === 1) return getCropCanvas(list[0], state.settings.maxWidth);

  const canvases = list.map((item) => getCropCanvas(item, state.settings.maxWidth));
  const gap = 12;
  const maxW = Math.max(...canvases.map((c) => c.width));
  const totalH = canvases.reduce((sum, c) => sum + c.height, 0) + gap * (canvases.length - 1);

  const merged = document.createElement('canvas');
  merged.width = maxW;
  merged.height = totalH;
  const mCtx = merged.getContext('2d');
  mCtx.fillStyle = '#ffffff';
  mCtx.fillRect(0, 0, maxW, totalH);

  let y = 0;
  for (const canvas of canvases) {
    mCtx.drawImage(canvas, 0, y);
    y += canvas.height + gap;
  }
  return merged;
}

export function updateActiveSliceUI() {
  if (state.crops.length === 0) return;
  if (state.activeCropIndex < 0 || state.activeCropIndex >= state.crops.length) {
    state.activeCropIndex = 0;
  }
  dom.seqCounterEl.textContent = `Slice ${state.activeCropIndex + 1} / ${state.crops.length}`;
  const cards = dom.cropListEl.querySelectorAll('.crop-card');
  if (cards.length !== state.crops.length) {
    renderSidebar();
    return;
  }
  cards.forEach((card, idx) => {
    card.classList.toggle('active', idx === state.activeCropIndex);
  });
  cards[state.activeCropIndex]?.scrollIntoView({
    behavior: 'smooth',
    inline: 'nearest',
    block: 'nearest',
  });
}

export function renderSidebar() {
  syncSelectedIds();
  renderBulkBar();
  syncFilmstripVisibility();
  pruneThumbCache();
  dom.cropCountEl.textContent = `${state.crops.length}/${MAX_SLICES}`;

  if (state.crops.length === 0) {
    dom.sequentialBar.classList.add('hidden');
    dom.cropListEl.innerHTML = '';
    return;
  }

  if (state.activeCropIndex < 0 || state.activeCropIndex >= state.crops.length) {
    state.activeCropIndex = 0;
  }

  dom.sequentialBar.classList.remove('hidden');
  dom.seqCounterEl.textContent = `Slice ${state.activeCropIndex + 1} / ${state.crops.length}`;
  dom.cropListEl.innerHTML = '';

  state.crops.forEach((crop, idx) => {
    const card = document.createElement('div');
    card.className = 'crop-card' + (idx === state.activeCropIndex ? ' active' : '');

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'crop-thumb-wrap';

    const thumb = document.createElement('img');
    thumb.className = 'crop-thumb';
    thumb.alt = `Slice #${idx + 1}`;
    thumb.src = getThumbnailDataUrl(crop);

    const overlayTop = document.createElement('div');
    overlayTop.className = 'crop-overlay-top';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'crop-check';
    checkbox.checked = state.selectedCropIds.has(crop.id);
    checkbox.setAttribute('aria-label', `Select slice #${idx + 1}`);
    checkbox.addEventListener('click', (e) => e.stopPropagation());
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        state.selectedCropIds.add(crop.id);
      } else {
        state.selectedCropIds.delete(crop.id);
      }
      renderBulkBar();
    });

    const badge = document.createElement('span');
    badge.className = 'crop-badge';
    badge.textContent = `#${idx + 1}`;

    overlayTop.append(checkbox, badge);

    const sizePill = document.createElement('span');
    sizePill.className = 'crop-size-pill';
    sizePill.textContent = crop.kind === 'image' ? `${crop.w}×${crop.h} · File` : `${crop.w}×${crop.h}`;
    if (crop.kind === 'image' && crop.name) {
      card.title = crop.name;
    }

    thumbWrap.append(thumb, overlayTop, sizePill);

    const actions = document.createElement('div');
    actions.className = 'crop-actions';

    const btnCopy = document.createElement('button');
    btnCopy.type = 'button';
    btnCopy.className = 'mini-btn';
    btnCopy.textContent = 'Copy';
    btnCopy.addEventListener('click', async (e) => {
      e.stopPropagation();
      state.activeCropIndex = idx;
      render();
      updateActiveSliceUI();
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
    btnDl.textContent = 'Save';
    btnDl.title = 'Download slice';
    btnDl.addEventListener('click', (e) => {
      e.stopPropagation();
      downloadCrop(idx);
    });

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'mini-btn danger';
    btnDel.textContent = '×';
    btnDel.title = 'Delete slice';
    btnDel.setAttribute('aria-label', `Delete slice #${idx + 1}`);
    btnDel.addEventListener('click', (e) => {
      e.stopPropagation();
      removeCrop(idx);
    });

    actions.append(btnCopy, btnDl, btnDel);
    card.append(thumbWrap, actions);

    card.addEventListener('click', () => {
      state.activeCropIndex = idx;
      render();
      updateActiveSliceUI();
    });

    dom.cropListEl.appendChild(card);
  });

  const isAtLimit = state.crops.length >= MAX_SLICES;
  const addCard = document.createElement('button');
  addCard.type = 'button';
  addCard.disabled = isAtLimit;
  addCard.className = 'filmstrip-add-card' + (state.forceCreateCrop ? ' active' : '');
  addCard.title = isAtLimit
    ? `Maximum ${MAX_SLICES} slices reached. Delete a slice to add more.`
    : 'Click to draw a new crop slice (or hold Alt + drag). Drop local images here to add them.';
  const addLabel = document.createElement('span');
  addLabel.textContent = isAtLimit
    ? `Max ${MAX_SLICES} Slices`
    : state.forceCreateCrop
    ? 'Drawing Slice...'
    : '+ Add Slice';
  const addSub = document.createElement('span');
  addSub.className = 'filmstrip-add-sub';
  addSub.textContent = isAtLimit ? 'Delete a slice to add more' : 'Click to crop · Drop image';
  addCard.append(addLabel, addSub);

  addCard.addEventListener('click', () => {
    if (state.crops.length >= MAX_SLICES) {
      showToast(`Maximum ${MAX_SLICES} slices reached. Delete a slice to add more.`);
      return;
    }
    state.forceCreateCrop = !state.forceCreateCrop;
    if (state.forceCreateCrop) {
      state.activeTool = 'crop';
      document.querySelectorAll('[data-tool]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tool === 'crop');
      });
      dom.editorCanvas.style.cursor = 'crosshair';
      showToast('Drag anywhere on the image to draw a new slice (Esc to cancel)');
    }
    renderSidebar();
  });

  addCard.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    addCard.classList.add('drag-over');
  });

  addCard.addEventListener('dragleave', (e) => {
    e.stopPropagation();
    addCard.classList.remove('drag-over');
  });

  addCard.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    addCard.classList.remove('drag-over');
    dom.filmstrip?.classList.remove('drag-over');
    await addExternalImageFiles(e.dataTransfer?.files, { render, renderSidebar });
  });

  dom.cropListEl.appendChild(addCard);
}
