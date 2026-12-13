import { AI_TARGETS_BY_ID } from '../shared/ai-targets.js';
import {
  AI_OPTIMAL_SLICE_HEIGHT,
  MIN_CROP_SIZE,
  canRedo,
  canUndo,
  dom,
  pushHistory,
  redo,
  setHistoryChangeHandler,
  showToast,
  sourceCanvas,
  state,
  undo,
} from './state.js';
import {
  canvasToBlob,
  exportCanvasToDataUrl,
  getExportCanvas,
  invalidateCompositeCache,
  render,
  updateCanvasDisplaySize,
} from './canvas-renderer.js';
import { initInteractions } from './interactions.js';
import {
  copyCropToClipboard,
  downloadCrop,
  getSelectedCrops,
  removeCrop,
  renderSidebar,
  stitchCropsCanvas,
  updateActiveSliceUI,
} from './sidebar.js';
import { loadCaptureIntoCanvas, loadImageFileIntoCanvas } from './stitcher.js';
import { initPromptsAndSettings, renderSendButtons } from './prompts-and-settings.js';

function setZoomMode(mode) {
  state.zoomMode = mode;
  dom.btnZoomFit.classList.toggle('active', mode === 'fit');
  dom.btnZoomWidth.classList.toggle('active', mode === 'width');
  dom.btnZoom100.classList.toggle('active', mode === '100');
  updateCanvasDisplaySize();
  render();
}

function applyDefaultZoomForImage() {
  if (sourceCanvas.height > sourceCanvas.width * 2) {
    setZoomMode('width');
    dom.canvasStage.scrollTop = 0;
  } else {
    setZoomMode('fit');
  }
}

function setActiveTool(tool) {
  state.activeTool = tool;
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
  dom.editorCanvas.style.cursor = 'crosshair';
}

function applyAutoSlice(count) {
  if (!sourceCanvas.width || !sourceCanvas.height) return;
  const overlapPct = Math.max(0, Math.min(20, Number(dom.overlapInput.value) || 0));
  const totalW = sourceCanvas.width;
  const totalH = sourceCanvas.height;
  const baseH = totalH / count;
  const overlapPx = Math.round(baseH * (overlapPct / 100));

  pushHistory();
  const newCrops = [];
  for (let i = 0; i < count; i++) {
    const startY = Math.max(0, Math.round(i * baseH - (i > 0 ? overlapPx : 0)));
    const endY = Math.min(
      totalH,
      Math.round((i + 1) * baseH + (i < count - 1 ? overlapPx : 0))
    );
    newCrops.push({
      id: state.nextCropId++,
      x: 0,
      y: startY,
      w: totalW,
      h: Math.max(MIN_CROP_SIZE, endY - startY),
    });
  }

  state.selectedCropIds.clear();
  state.crops = newCrops;
  state.activeCropIndex = 0;
  render();
  renderSidebar();
  showToast(`Sliced into ${count} pieces (${overlapPct}% overlap)`);
}

async function copyActiveAndAdvance() {
  if (state.crops.length === 0) return;
  const currentIdx = state.activeCropIndex >= 0 ? state.activeCropIndex : 0;
  try {
    await copyCropToClipboard(currentIdx);
    const nextIdx = (currentIdx + 1) % state.crops.length;
    if (state.crops.length > 1) {
      showToast(`Copied Slice #${currentIdx + 1} — ready for Slice #${nextIdx + 1}`);
      state.activeCropIndex = nextIdx;
      render();
      updateActiveSliceUI();
    } else {
      showToast(`Copied Slice #${currentIdx + 1} to Clipboard`);
    }
  } catch (err) {
    showToast('Failed to copy image: ' + err.message);
  }
}

function stepActiveSlice(delta) {
  if (state.crops.length === 0) return;
  state.activeCropIndex =
    (state.activeCropIndex + delta + state.crops.length) % state.crops.length;
  render();
  updateActiveSliceUI();
}

async function sendToAI(target) {
  if (!sourceCanvas.width) {
    showToast('No image to send.');
    return;
  }

  const maxW = state.settings.maxWidth || 0;
  const format = state.settings.format || 'png';
  const selected = getSelectedCrops();

  const exportTargets =
    selected.length > 0
      ? selected.map((c) => getExportCanvas(c, maxW))
      : state.crops.length > 0
      ? state.crops.map((c) => getExportCanvas(c, maxW))
      : [getExportCanvas(null, maxW)];

  const images = exportTargets.map((c) => exportCanvasToDataUrl(c, format));
  const prompt = dom.promptInput.value.trim();

  try {
    const firstBlob = await canvasToBlob(exportTargets[0], 'image/png');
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
      alwaysNewTab: state.settings.alwaysNewTab,
    });
    if (res?.ok) {
      const label = AI_TARGETS_BY_ID[target]?.displayLabel || target;
      showToast(`Opening ${label} and attaching ${images.length} image(s)...`);
    } else {
      showToast(res?.error || 'Failed to send to AI.');
    }
  } catch (err) {
    showToast('Error sending to AI: ' + (err?.message || 'Unknown error'));
  }
}

function handleUndo() {
  if (!undo()) return;
  invalidateCompositeCache();
  render();
  renderSidebar();
  showToast('Undid last action');
}

function handleRedo() {
  if (!redo()) return;
  invalidateCompositeCache();
  render();
  renderSidebar();
  showToast('Redid action');
}

function initEventBindings() {
  setHistoryChangeHandler(() => {
    dom.btnUndo.disabled = !canUndo();
    dom.btnRedo.disabled = !canRedo();
  });

  document.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
  });

  document.querySelectorAll('[data-slice]').forEach((btn) => {
    btn.addEventListener('click', () => applyAutoSlice(Number(btn.dataset.slice)));
  });

  dom.btnUndo.addEventListener('click', handleUndo);
  dom.btnRedo.addEventListener('click', handleRedo);

  dom.btnClearCrops.addEventListener('click', () => {
    if (state.crops.length === 0 && state.annotations.length === 0) return;
    pushHistory();
    state.selectedCropIds.clear();
    state.crops = [];
    state.annotations = [];
    state.annotationsVersion += 1;
    state.activeCropIndex = -1;
    invalidateCompositeCache();
    render();
    renderSidebar();
  });

  dom.selectAllCrops.addEventListener('change', () => {
    if (dom.selectAllCrops.checked) {
      state.crops.forEach((c) => state.selectedCropIds.add(c.id));
    } else {
      state.selectedCropIds.clear();
    }
    renderSidebar();
  });

  dom.btnBulkCopy.addEventListener('click', async () => {
    const selected = getSelectedCrops();
    if (selected.length === 0) return;
    try {
      const canvas = stitchCropsCanvas(selected);
      const blob = await canvasToBlob(canvas, 'image/png');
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

  dom.btnBulkDownload.addEventListener('click', async () => {
    const selected = getSelectedCrops();
    if (selected.length === 0) return;
    showToast(`Downloading ${selected.length} slices...`);
    for (const crop of selected) {
      const originalIdx = state.crops.findIndex((c) => c.id === crop.id);
      downloadCrop(originalIdx);
      await new Promise((r) => setTimeout(r, 150));
    }
  });

  dom.btnBulkDelete.addEventListener('click', () => {
    const count = state.selectedCropIds.size;
    if (count === 0) return;
    pushHistory();
    state.crops = state.crops.filter((c) => !state.selectedCropIds.has(c.id));
    state.selectedCropIds.clear();
    if (state.crops.length === 0) {
      state.activeCropIndex = -1;
    } else if (state.activeCropIndex >= state.crops.length) {
      state.activeCropIndex = state.crops.length - 1;
    }
    render();
    renderSidebar();
    showToast(`Deleted ${count} slice(s)`);
  });

  dom.btnSmartSlice.addEventListener('click', () => {
    if (!sourceCanvas.width || !sourceCanvas.height) return;
    const count = Math.max(1, Math.ceil(sourceCanvas.height / AI_OPTIMAL_SLICE_HEIGHT));
    applyAutoSlice(count);
    const avgH = Math.round(sourceCanvas.height / count);
    showToast(`AI Smart Slice: ${count} pieces (~${avgH}px each)`);
  });

  dom.btnZoomFit.addEventListener('click', () => setZoomMode('fit'));
  dom.btnZoomWidth.addEventListener('click', () => setZoomMode('width'));
  dom.btnZoom100.addEventListener('click', () => setZoomMode('100'));

  dom.btnPrevSlice.addEventListener('click', () => stepActiveSlice(-1));
  dom.btnNextSlice.addEventListener('click', () => stepActiveSlice(1));
  dom.btnCopyNext.addEventListener('click', copyActiveAndAdvance);

  dom.fileFallback.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadImageFileIntoCanvas(file, {
      applyDefaultZoom: applyDefaultZoomForImage,
      renderSidebar,
    });
  });

  dom.canvasStage.addEventListener('dragover', (e) => {
    e.preventDefault();
    dom.canvasStage.classList.add('drag-over');
  });

  dom.canvasStage.addEventListener('dragleave', () => {
    dom.canvasStage.classList.remove('drag-over');
  });

  dom.canvasStage.addEventListener('drop', async (e) => {
    e.preventDefault();
    dom.canvasStage.classList.remove('drag-over');
    const file = Array.from(e.dataTransfer?.files || []).find((f) =>
      f.type.startsWith('image/')
    );
    if (!file) return;
    await loadImageFileIntoCanvas(file, {
      applyDefaultZoom: applyDefaultZoomForImage,
      renderSidebar,
    });
    showToast('Loaded dropped image');
  });

  window.addEventListener('paste', async (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    await loadImageFileIntoCanvas(file, {
      applyDefaultZoom: applyDefaultZoomForImage,
      renderSidebar,
    });
    showToast('Pasted image from Clipboard');
  });

  window.addEventListener('resize', () => {
    if ((state.zoomMode === 'fit' || state.zoomMode === 'width') && sourceCanvas.width) {
      updateCanvasDisplaySize();
      render();
    }
  });

  window.addEventListener('keydown', async (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const isMod = e.ctrlKey || e.metaKey;
    if (isMod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }

    if (isMod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && state.activeCropIndex >= 0) {
      e.preventDefault();
      removeCrop(state.activeCropIndex);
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

    if (e.key.toLowerCase() === 'c' && !isMod) {
      e.preventDefault();
      await copyActiveAndAdvance();
      return;
    }

    if (/^[1-9]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      if (idx < state.crops.length) {
        e.preventDefault();
        state.activeCropIndex = idx;
        render();
        updateActiveSliceUI();
        try {
          await copyCropToClipboard(idx);
          showToast(`Selected & copied Slice #${idx + 1}`);
        } catch (err) {
          showToast('Failed to copy image: ' + err.message);
        }
      }
    }
  });
}

async function boot() {
  initEventBindings();
  initInteractions({
    onSidebarUpdate: renderSidebar,
    onActiveSliceChange: updateActiveSliceUI,
  });
  renderSendButtons(sendToAI);
  await initPromptsAndSettings();
  await loadCaptureIntoCanvas({ applyDefaultZoom: applyDefaultZoomForImage });
  renderSidebar();
}

boot();
