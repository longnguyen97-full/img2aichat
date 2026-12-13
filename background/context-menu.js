import {
  CAPTURE_KEY_PREFIX,
  cleanupStaleCaptures,
  createCaptureId,
  isCapturableUrl,
  openEditorTab,
  runInTab,
  showTabErrorToast,
  sleep,
} from './constants.js';

const CONTEXT_MENU_ID = 'img2aichat-send-image';

export function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: CONTEXT_MENU_ID,
        title: 'Open image in Img2AIChat',
        contexts: ['image'],
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
  });
}

async function extractImageFromPage(targetUrl) {
  const blobToDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Failed to read image blob.'));
      reader.readAsDataURL(blob);
    });

  try {
    const resp = await fetch(targetUrl);
    if (resp.ok) {
      const blob = await resp.blob();
      if (blob.type.startsWith('image/')) {
        const dataUrl = await blobToDataUrl(blob);
        return { ok: true, mode: 'single', dataUrl };
      }
    }
  } catch {
    // Fallback to DOM image lookup
  }

  let decodedTarget = targetUrl;
  try {
    decodedTarget = decodeURI(targetUrl);
  } catch {
    // Ignore decode errors
  }

  const matchedImg = Array.from(document.images).find((img) => {
    const candidates = [img.currentSrc, img.src].filter(Boolean);
    return candidates.some((u) => u === targetUrl || u === decodedTarget);
  });

  if (!matchedImg) {
    return { ok: false, error: 'Unable to locate this image on the page.' };
  }

  try {
    const canvas = document.createElement('canvas');
    const w = matchedImg.naturalWidth || Math.round(matchedImg.getBoundingClientRect().width);
    const h = matchedImg.naturalHeight || Math.round(matchedImg.getBoundingClientRect().height);
    if (w > 0 && h > 0) {
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(matchedImg, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/png');
      return { ok: true, mode: 'single', dataUrl };
    }
  } catch {
    // Cross-origin tainted canvas; fall back to visible region capture
  }

  let rect = matchedImg.getBoundingClientRect();
  if (
    rect.width < 8 ||
    rect.height < 8 ||
    rect.bottom <= 0 ||
    rect.top >= window.innerHeight ||
    rect.right <= 0 ||
    rect.left >= window.innerWidth
  ) {
    matchedImg.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    rect = matchedImg.getBoundingClientRect();
  }

  const left = Math.max(0, Math.round(rect.left));
  const top = Math.max(0, Math.round(rect.top));
  const right = Math.min(window.innerWidth, Math.round(rect.right));
  const bottom = Math.min(window.innerHeight, Math.round(rect.bottom));
  const width = right - left;
  const height = bottom - top;

  if (width >= 8 && height >= 8) {
    return {
      ok: true,
      mode: 'region',
      region: { x: left, y: top, width, height },
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  }

  return { ok: false, error: 'Unable to read this image.' };
}

async function saveAndOpenSingle(dataUrl, tab) {
  await cleanupStaleCaptures();
  const captureId = createCaptureId();
  await chrome.storage.local.set({
    [`${CAPTURE_KEY_PREFIX}${captureId}`]: {
      mode: 'single',
      dataUrl,
      sourceTitle: tab?.title || '',
      sourceUrl: tab?.url || '',
      createdAt: Date.now(),
    },
  });
  await openEditorTab(captureId);
}

export async function handleContextMenuClick(info, tab) {
  if (info?.menuItemId !== CONTEXT_MENU_ID || !info?.srcUrl) {
    return;
  }

  const srcUrl = info.srcUrl;
  if (srcUrl.startsWith('data:image/')) {
    await saveAndOpenSingle(srcUrl, tab);
    return;
  }

  if (!tab?.id || !isCapturableUrl(tab.url)) {
    throw new Error('Cannot extract images from browser system pages.');
  }

  const result = await runInTab(tab.id, extractImageFromPage, [srcUrl]);

  if (result?.ok && result.mode === 'single' && result.dataUrl) {
    await saveAndOpenSingle(result.dataUrl, tab);
    return;
  }

  if (result?.ok && result.mode === 'region' && result.region) {
    await sleep(60);
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    await cleanupStaleCaptures();
    const captureId = createCaptureId();
    await chrome.storage.local.set({
      [`${CAPTURE_KEY_PREFIX}${captureId}`]: {
        mode: 'region',
        dataUrl,
        region: result.region,
        viewportWidth: result.viewportWidth,
        viewportHeight: result.viewportHeight,
        sourceTitle: tab.title || '',
        sourceUrl: tab.url || '',
        createdAt: Date.now(),
      },
    });
    await openEditorTab(captureId);
    return;
  }

  await showTabErrorToast(
    tab.id,
    `Img2AIChat: ${result?.error || 'Could not capture this image.'}`
  );
}
