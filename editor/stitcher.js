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
  state.selectedCropIds.clear();
  state.annotations = [];
  state.annotationsVersion += 1;
  invalidateCompositeCache();
  clearHistory();
}

export async function loadImageFileIntoCanvas(fileOrBlob, { applyDefaultZoom, renderSidebar }) {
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

  resetEditorForNewImage();
  showCanvasState();
  applyDefaultZoom();
  renderSidebar();
}

export async function loadCaptureIntoCanvas({ applyDefaultZoom }) {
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
