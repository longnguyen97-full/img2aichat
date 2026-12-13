export const CAPTURE_KEY_PREFIX = 'img2aichat_capture_';
export const LEGACY_CAPTURE_KEY = 'img2aichat_capture';
export const MIN_CREATE_SIZE = 12;
export const MIN_CROP_SIZE = 20;
export const HANDLE_RADIUS = 7;
export const AI_OPTIMAL_SLICE_HEIGHT = 1800;
export const MAX_SLICES = 10;
const MAX_HISTORY = 40;

export const dom = {
  workspace: document.getElementById('workspace'),
  canvasStage: document.getElementById('canvas-stage'),
  filmstrip: document.getElementById('filmstrip'),
  btnToggleFilmstrip: document.getElementById('btn-toggle-filmstrip'),
  btnToggleSidebar: document.getElementById('btn-toggle-sidebar'),
  canvasWrapper: document.getElementById('canvas-wrapper'),
  emptyState: document.getElementById('empty-state'),
  fileFallback: document.getElementById('file-fallback'),
  editorCanvas: document.getElementById('editor-canvas'),
  imageInfoEl: document.getElementById('image-info'),
  overlapInput: document.getElementById('overlap-input'),
  btnClearCrops: document.getElementById('btn-clear-crops'),
  btnSmartSlice: document.getElementById('btn-smart-slice'),
  btnUndo: document.getElementById('btn-undo'),
  btnRedo: document.getElementById('btn-redo'),
  btnZoomFit: document.getElementById('btn-zoom-fit'),
  btnZoomWidth: document.getElementById('btn-zoom-width'),
  btnZoom100: document.getElementById('btn-zoom-100'),
  cropCountEl: document.getElementById('crop-count'),
  btnClearSlices: document.getElementById('btn-clear-slices'),
  cropListEl: document.getElementById('crop-list'),
  bulkBar: document.getElementById('bulk-bar'),
  selectAllCrops: document.getElementById('select-all-crops'),
  bulkSelectLabel: document.getElementById('bulk-select-label'),
  btnBulkCopy: document.getElementById('btn-bulk-copy'),
  btnBulkDownload: document.getElementById('btn-bulk-download'),
  btnBulkDelete: document.getElementById('btn-bulk-delete'),
  sequentialBar: document.getElementById('sequential-bar'),
  seqCounterEl: document.getElementById('seq-counter'),
  btnPrevSlice: document.getElementById('btn-prev-slice'),
  btnCopyNext: document.getElementById('btn-copy-next'),
  btnNextSlice: document.getElementById('btn-next-slice'),
  presetChipsEl: document.getElementById('preset-chips'),
  calloutMentionBar: document.getElementById('callout-mention-bar'),
  calloutMentionChips: document.getElementById('callout-mention-chips'),
  promptInput: document.getElementById('prompt-input'),
  pageContextRow: document.getElementById('page-context-row'),
  includePageContextCheck: document.getElementById('include-page-context'),
  pageContextPreview: document.getElementById('page-context-preview'),
  btnSavePrompt: document.getElementById('btn-save-prompt'),
  btnCopyPrompt: document.getElementById('btn-copy-prompt'),
  btnClearPrompt: document.getElementById('btn-clear-prompt'),
  sendGridEl: document.getElementById('send-grid'),
  sendScopeBadge: document.getElementById('send-scope-badge'),
  formatSelect: document.getElementById('export-format'),
  maxWidthSelect: document.getElementById('export-max-width'),
  alwaysNewTabCheck: document.getElementById('always-new-tab'),
  toastEl: document.getElementById('toast'),
};

export const ctx = dom.editorCanvas.getContext('2d');
export const sourceCanvas = document.createElement('canvas');
export const sourceCtx = sourceCanvas.getContext('2d');

export const state = {
  zoomMode: 'fit',
  displayScale: 1,
  crops: [],
  activeCropIndex: -1,
  nextCropId: 1,
  selectedCropIds: new Set(),
  annotations: [],
  nextAnnotationId: 1,
  annotationsVersion: 0,
  editingTextAnnotationId: null,
  activeTool: 'crop',
  forceCreateCrop: false,
  filmstripMinimized: false,
  sidebarCollapsed: false,
  sourceContext: {
    title: '',
    url: '',
  },
  settings: {
    format: 'png',
    maxWidth: 0,
    alwaysNewTab: false,
    includePageContext: false,
  },
};

const historyStack = [];
const redoStack = [];
let toastTimer = null;
let onHistoryChange = null;

export function setHistoryChangeHandler(fn) {
  onHistoryChange = fn;
  notifyHistory();
}

function notifyHistory() {
  if (typeof onHistoryChange === 'function') {
    onHistoryChange();
  }
}

export function showToast(message) {
  dom.toastEl.textContent = message;
  dom.toastEl.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toastEl.classList.add('hidden');
  }, 2600);
}

export function showEmptyState() {
  dom.canvasWrapper.classList.add('hidden');
  dom.emptyState.classList.remove('hidden');
  dom.imageInfoEl.textContent = 'No image';
}

export function showCanvasState() {
  dom.emptyState.classList.add('hidden');
  dom.canvasWrapper.classList.remove('hidden');
  dom.imageInfoEl.textContent = `${sourceCanvas.width} × ${sourceCanvas.height} px`;
}

function snapshotState() {
  return {
    crops: state.crops.map((c) => ({ ...c })),
    annotations: state.annotations.map((a) => ({ ...a })),
    activeCropIndex: state.activeCropIndex,
  };
}

function restoreSnapshot(snap) {
  state.crops = snap.crops.map((c) => ({ ...c }));
  state.annotations = snap.annotations.map((a) => ({ ...a }));
  state.activeCropIndex = snap.activeCropIndex;
  state.forceCreateCrop = false;
  state.editingTextAnnotationId = null;
  state.annotationsVersion += 1;
}

export function pushHistory() {
  historyStack.push(snapshotState());
  if (historyStack.length > MAX_HISTORY) {
    historyStack.shift();
  }
  redoStack.length = 0;
  notifyHistory();
}

export function canUndo() {
  return historyStack.length > 0;
}

export function canRedo() {
  return redoStack.length > 0;
}

export function undo() {
  if (historyStack.length === 0) return false;
  redoStack.push(snapshotState());
  restoreSnapshot(historyStack.pop());
  notifyHistory();
  return true;
}

export function redo() {
  if (redoStack.length === 0) return false;
  historyStack.push(snapshotState());
  restoreSnapshot(redoStack.pop());
  notifyHistory();
  return true;
}

export function clearHistory() {
  historyStack.length = 0;
  redoStack.length = 0;
  notifyHistory();
}

export function clampRect(rect) {
  const maxW = sourceCanvas.width;
  const maxH = sourceCanvas.height;
  const w = Math.max(MIN_CROP_SIZE, Math.min(maxW, Math.round(rect.w)));
  const h = Math.max(MIN_CROP_SIZE, Math.min(maxH, Math.round(rect.h)));
  const x = Math.max(0, Math.min(maxW - w, Math.round(rect.x)));
  const y = Math.max(0, Math.min(maxH - h, Math.round(rect.y)));
  return { ...rect, x, y, w, h };
}
