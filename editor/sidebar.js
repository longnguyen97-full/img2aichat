import { dom, pushHistory, showToast, sourceCanvas, state } from './state.js';
import {
  canvasToBlob,
  exportCanvasToDataUrl,
  getCompositedCanvas,
  getCropCanvas,
  render,
} from './canvas-renderer.js';

const thumbCache = new Map();
const THUMB_MAX_WIDTH = 160;

function getThumbKey(crop) {
  return `${crop.id}:${crop.x},${crop.y},${crop.w},${crop.h}:${state.annotationsVersion}`;
}

function getThumbnailDataUrl(crop) {
  const key = getThumbKey(crop);
  if (thumbCache.has(key)) {
    return thumbCache.get(key);
  }

  const base = getCompositedCanvas();
  const scale = Math.min(1, THUMB_MAX_WIDTH / Math.max(1, crop.w));
  const w = Math.max(1, Math.round(crop.w * scale));
  const h = Math.max(1, Math.round(crop.h * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(base, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);

  let dataUrl = c.toDataURL('image/webp', 0.75);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = c.toDataURL('image/png');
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

export function renderBulkBar() {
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

  const base = getCompositedCanvas();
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
    mCtx.drawImage(base, crop.x, crop.y, crop.w, crop.h, 0, y, crop.w, crop.h);
    y += crop.h + gap;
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
}

export function renderSidebar() {
  syncSelectedIds();
  renderBulkBar();
  pruneThumbCache();
  dom.cropCountEl.textContent = String(state.crops.length);

  if (state.crops.length === 0) {
    dom.sequentialBar.classList.add('hidden');
    dom.cropListEl.innerHTML =
      '<p class="empty-crops">No slices yet. Drag on the image to crop, pick Slice 2x/3x/4x or AI Smart Slice, or send the full image.</p>';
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

    const thumb = document.createElement('img');
    thumb.className = 'crop-thumb';
    thumb.alt = `Slice #${idx + 1}`;
    thumb.src = getThumbnailDataUrl(crop);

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
      state.activeCropIndex = idx;
      render();
      updateActiveSliceUI();
    });

    dom.cropListEl.appendChild(card);
  });
}
