import {
  CAPTURE_KEY_PREFIX,
  LEGACY_CAPTURE_KEY,
  clearHistory,
  showCanvasState,
  showEmptyState,
  showToast,
  sourceCanvas,
  sourceCtx,
  state,
} from './state.js';
import { invalidateCompositeCache } from './canvas-renderer.js';

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image data.'));
    img.src = src;
  });
}

function resetEditorForNewImage() {
  state.crops = [];
  state.activeCropIndex = -1;
  state.forceCreateCrop = false;
  state.selectedCropIds.clear();
  state.annotations = [];
  state.annotationsVersion += 1;
  invalidateCompositeCache();
  clearHistory();
}

export async function loadImageFileIntoCanvas(
  fileOrBlob,
  { applyDefaultZoom, renderSidebar, onSourceContextChange }
) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(fileOrBlob);
  });

  const img = await loadImage(dataUrl);
  sourceCanvas.width = img.naturalWidth;
  sourceCanvas.height = img.naturalHeight;
  sourceCtx.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);
  sourceCtx.drawImage(img, 0, 0);

  state.sourceContext = { title: '', url: '' };
  onSourceContextChange?.();

  resetEditorForNewImage();
  showCanvasState();
  applyDefaultZoom();
  renderSidebar();
}

export async function loadCaptureIntoCanvas({ applyDefaultZoom, onSourceContextChange }) {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('id');
    const storageKey = id ? `${CAPTURE_KEY_PREFIX}${id}` : LEGACY_CAPTURE_KEY;

    let data = await chrome.storage.local.get(storageKey);
    let capture = data?.[storageKey];
    let resolvedKey = storageKey;

    if (!capture && id) {
      data = await chrome.storage.local.get(LEGACY_CAPTURE_KEY);
      capture = data?.[LEGACY_CAPTURE_KEY];
      resolvedKey = LEGACY_CAPTURE_KEY;
    }

    if (!capture) {
      showEmptyState();
      return;
    }

    await chrome.storage.local.remove(resolvedKey);

    state.sourceContext = {
      title: capture.sourceTitle || '',
      url: capture.sourceUrl || '',
    };
    onSourceContextChange?.();

    if (capture.mode === 'single' && capture.dataUrl) {
      const img = await loadImage(capture.dataUrl);
      sourceCanvas.width = img.naturalWidth;
      sourceCanvas.height = img.naturalHeight;
      sourceCtx.drawImage(img, 0, 0);
      resetEditorForNewImage();
      showCanvasState();
      applyDefaultZoom();
      return;
    }

    if (capture.mode === 'region' && capture.dataUrl && capture.region) {
      const img = await loadImage(capture.dataUrl);
      const scaleX = capture.viewportWidth ? img.naturalWidth / capture.viewportWidth : 1;
      const scaleY = capture.viewportHeight ? img.naturalHeight / capture.viewportHeight : scaleX;
      const sx = Math.max(0, Math.min(img.naturalWidth - 1, Math.round(capture.region.x * scaleX)));
      const sy = Math.max(0, Math.min(img.naturalHeight - 1, Math.round(capture.region.y * scaleY)));
      const sw = Math.max(1, Math.min(img.naturalWidth - sx, Math.round(capture.region.width * scaleX)));
      const sh = Math.max(1, Math.min(img.naturalHeight - sy, Math.round(capture.region.height * scaleY)));

      sourceCanvas.width = sw;
      sourceCanvas.height = sh;
      sourceCtx.clearRect(0, 0, sw, sh);
      sourceCtx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      resetEditorForNewImage();
      showCanvasState();
      applyDefaultZoom();
      return;
    }

    if (
      capture.mode === 'fullpage' &&
      Array.isArray(capture.frames) &&
      capture.frames.length > 0
    ) {
      const frameImages = await Promise.all(
        capture.frames.map((f) => loadImage(f.dataUrl))
      );
      const firstImg = frameImages[0];
      const meta = capture.meta || {};
      const scale = meta.viewportWidth ? firstImg.naturalWidth / meta.viewportWidth : 1;
      const totalWidth = firstImg.naturalWidth;
      const lastFrame = capture.frames[capture.frames.length - 1];

      if (!meta.isInnerContainer) {
        const totalHeight = Math.max(
          firstImg.naturalHeight,
          Math.round(
            ((lastFrame.scrollY || 0) +
              (meta.viewportHeight || firstImg.naturalHeight / scale)) *
              scale
          )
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
        const containerHPx = Math.round(
          (meta.containerHeight || firstImg.naturalHeight / scale) * scale
        );
        const bottomStripPx = Math.max(
          0,
          firstImg.naturalHeight - (topPx + containerHPx)
        );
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

      resetEditorForNewImage();
      showCanvasState();
      applyDefaultZoom();
      return;
    }

    showEmptyState();
  } catch (err) {
    console.error(err);
    showEmptyState();
    showToast('Failed to load screenshot: ' + (err?.message || 'Unknown error'));
  }
}
