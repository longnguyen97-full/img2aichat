import {
  AI_OPTIMAL_SLICE_HEIGHT,
  MAX_SLICES,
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
  syncFilmstripVisibility,
  updateActiveSliceUI,
} from './sidebar.js';
import { loadCaptureIntoCanvas, loadImageFileIntoCanvas } from './stitcher.js';
import { addExternalImageFiles } from './external-images.js';
import {
  initPromptsAndSettings,
  renderCalloutMentionBar,
  renderSendButtons,
  sendToAI,
  updatePageContextUI,
} from './prompts-and-settings.js';

function syncEditorUI() {
  renderSidebar();
  renderCalloutMentionBar();
}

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
  if (tool !== 'crop' && state.forceCreateCrop) {
    state.forceCreateCrop = false;
    renderSidebar();
  }
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
  if (tool === 'text') {
    dom.editorCanvas.style.cursor = 'text';
  } else if (tool === 'callout') {
    dom.editorCanvas.style.cursor = 'pointer';
  } else {
    dom.editorCanvas.style.cursor = 'crosshair';
  }
}

function applyAutoSlice(count) {
  if (!sourceCanvas.width || !sourceCanvas.height) return;
  const safeCount = Math.max(1, Math.min(MAX_SLICES, Math.floor(count)));
  const overlapPct = Math.max(0, Math.min(20, Number(dom.overlapInput.value) || 0));
  const totalW = sourceCanvas.width;
  const totalH = sourceCanvas.height;
  const baseH = totalH / safeCount;
  const overlapPx = Math.round(baseH * (overlapPct / 100));

  pushHistory();
  const newCrops = [];
  for (let i = 0; i < safeCount; i++) {
    const startY = Math.max(0, Math.round(i * baseH - (i > 0 ? overlapPx : 0)));
    const endY = Math.min(
      totalH,
      Math.round((i + 1) * baseH + (i < safeCount - 1 ? overlapPx : 0))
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
  state.filmstripMinimized = false;
  render();
  renderSidebar();
  showToast(`Sliced into ${safeCount} pieces (${overlapPct}% overlap)`);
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

function handleUndo() {
  if (!undo()) return;
  invalidateCompositeCache();
  render();
  syncEditorUI();
  showToast('Undid last action');
}

function handleRedo() {
  if (!redo()) return;
  invalidateCompositeCache();
  render();
  syncEditorUI();
  showToast('Redid action');
}

function deleteSelectedCrops() {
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
}

function confirmReplaceCanvasIfDirty() {
  if (sourceCanvas.width > 0 && (state.crops.length > 0 || state.annotations.length > 0)) {
    return window.confirm(
      'Replace the current canvas image? Existing slices and annotations will be cleared. (Tip: Drop images onto the bottom Slices bar to add them instead.)'
    );
  }
  return true;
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
    state.forceCreateCrop = false;
    invalidateCompositeCache();
    render();
    syncEditorUI();
  });

  dom.btnClearSlices?.addEventListener('click', () => {
    if (state.crops.length === 0) return;
    pushHistory();
    state.selectedCropIds.clear();
    state.crops = [];
    state.activeCropIndex = -1;
    state.forceCreateCrop = false;
    render();
    renderSidebar();
    showToast('Cleared all slices');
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

  dom.btnBulkDelete.addEventListener('click', deleteSelectedCrops);

  dom.btnSmartSlice.addEventListener('click', () => {
    if (!sourceCanvas.width || !sourceCanvas.height) return;
    const rawCount = Math.max(1, Math.ceil(sourceCanvas.height / AI_OPTIMAL_SLICE_HEIGHT));
    const count = Math.min(MAX_SLICES, rawCount);
    applyAutoSlice(count);
    const avgH = Math.round(sourceCanvas.height / count);
    showToast(
      `AI Smart Slice: ${count} pieces (~${avgH}px each)${
        rawCount > MAX_SLICES ? ` (max ${MAX_SLICES} slices)` : ''
      }`
    );
  });

  dom.btnZoomFit.addEventListener('click', () => setZoomMode('fit'));
  dom.btnZoomWidth.addEventListener('click', () => setZoomMode('width'));
  dom.btnZoom100.addEventListener('click', () => setZoomMode('100'));

  dom.btnToggleSidebar?.addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    dom.workspace?.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
    dom.btnToggleSidebar.classList.toggle('active', !state.sidebarCollapsed);
    dom.btnToggleSidebar.setAttribute('aria-pressed', String(!state.sidebarCollapsed));
  });

  dom.btnToggleFilmstrip?.addEventListener('click', () => {
    state.filmstripMinimized = !state.filmstripMinimized;
    syncFilmstripVisibility();
  });

  if (typeof ResizeObserver === 'function' && dom.canvasStage) {
    let stageResizeRaf = null;
    const stageObserver = new ResizeObserver(() => {
      if ((state.zoomMode !== 'fit' && state.zoomMode !== 'width') || !sourceCanvas.width) return;
      if (stageResizeRaf !== null) cancelAnimationFrame(stageResizeRaf);
      stageResizeRaf = requestAnimationFrame(() => {
        stageResizeRaf = null;
        updateCanvasDisplaySize();
        render();
      });
    });
    stageObserver.observe(dom.canvasStage);
  }

  dom.btnPrevSlice.addEventListener('click', () => stepActiveSlice(-1));
  dom.btnNextSlice.addEventListener('click', () => stepActiveSlice(1));
  dom.btnCopyNext.addEventListener('click', copyActiveAndAdvance);

  dom.fileFallback.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadImageFileIntoCanvas(file, {
      applyDefaultZoom: applyDefaultZoomForImage,
      renderSidebar: syncEditorUI,
      onSourceContextChange: updatePageContextUI,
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
    if (!confirmReplaceCanvasIfDirty()) return;
    await loadImageFileIntoCanvas(file, {
      applyDefaultZoom: applyDefaultZoomForImage,
      renderSidebar: syncEditorUI,
      onSourceContextChange: updatePageContextUI,
    });
    showToast('Loaded dropped image');
  });

  if (dom.filmstrip) {
    dom.filmstrip.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dom.filmstrip.classList.add('drag-over');
    });
    dom.filmstrip.addEventListener('dragleave', (e) => {
      e.stopPropagation();
      if (!dom.filmstrip.contains(e.relatedTarget)) {
        dom.filmstrip.classList.remove('drag-over');
      }
    });
    dom.filmstrip.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      dom.filmstrip.classList.remove('drag-over');
      await addExternalImageFiles(e.dataTransfer?.files, { render, renderSidebar });
    });
  }

  window.addEventListener('paste', async (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    if (!confirmReplaceCanvasIfDirty()) return;
    await loadImageFileIntoCanvas(file, {
      applyDefaultZoom: applyDefaultZoomForImage,
      renderSidebar: syncEditorUI,
      onSourceContextChange: updatePageContextUI,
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

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (state.selectedCropIds.size > 0) {
        e.preventDefault();
        deleteSelectedCrops();
        return;
      }
      if (state.activeCropIndex >= 0) {
        e.preventDefault();
        removeCrop(state.activeCropIndex);
        return;
      }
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
        showToast(`Selected Slice #${idx + 1}`);
      }
    }
  });
}

async function boot() {
  initEventBindings();
  initInteractions({
    onSidebarUpdate: syncEditorUI,
    onActiveSliceChange: updateActiveSliceUI,
  });
  renderSendButtons(sendToAI);
  await initPromptsAndSettings();
  await loadCaptureIntoCanvas({
    applyDefaultZoom: applyDefaultZoomForImage,
    onSourceContextChange: updatePageContextUI,
  });
  updatePageContextUI();
  syncEditorUI();
}

boot();
