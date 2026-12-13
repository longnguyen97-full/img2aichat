import {
  CAPTURE_KEY_PREFIX,
  cleanupStaleCaptures,
  createCaptureId,
  isCapturableUrl,
  openEditorTab,
  runInTab,
  sleep,
} from './constants.js';

function selectAreaOnPage() {
  if (typeof window.__img2aichatAreaCancel === 'function') {
    window.__img2aichatAreaCancel();
  }

  return new Promise((resolve) => {
    const existing = document.getElementById('img2aichat-area-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'img2aichat-area-overlay';
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      cursor: 'crosshair',
      background: 'rgba(2, 6, 23, 0.45)',
      userSelect: 'none',
    });

    const hud = document.createElement('div');
    hud.textContent = 'Drag to select an area - Press Esc to cancel';
    Object.assign(hud.style, {
      position: 'fixed',
      top: '16px',
      left: '50%',
      transform: 'translateX(-50%)',
      background: '#0f172a',
      color: '#f8fafc',
      border: '1px solid #22d3ee',
      borderRadius: '999px',
      padding: '8px 16px',
      fontSize: '13px',
      fontWeight: '600',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
      pointerEvents: 'none',
    });

    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      display: 'none',
      border: '2px solid #22d3ee',
      background: 'rgba(34, 211, 238, 0.08)',
      boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.45)',
      pointerEvents: 'none',
      boxSizing: 'border-box',
    });

    const badge = document.createElement('div');
    Object.assign(badge.style, {
      position: 'absolute',
      top: '-24px',
      left: '0',
      background: '#0891b2',
      color: '#ffffff',
      fontSize: '11px',
      fontWeight: '600',
      padding: '2px 7px',
      borderRadius: '4px',
      whiteSpace: 'nowrap',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    });
    box.appendChild(badge);
    overlay.appendChild(box);
    overlay.appendChild(hud);
    (document.body || document.documentElement).appendChild(overlay);

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let currentRect = null;

    const cleanup = () => {
      if (window.__img2aichatAreaCancel === cancelSelection) {
        delete window.__img2aichatAreaCancel;
      }
      window.removeEventListener('keydown', onKeyDown, true);
      overlay.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      overlay.removeEventListener('contextmenu', onContextMenu, true);
      overlay.remove();
    };

    const finish = (result) => {
      cleanup();
      if (!result) {
        resolve(null);
        return;
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve(result);
        });
      });
    };

    const cancelSelection = () => finish(null);

    const updateBox = (clientX, clientY) => {
      const clampedX = Math.max(0, Math.min(window.innerWidth, clientX));
      const clampedY = Math.max(0, Math.min(window.innerHeight, clientY));
      const x = Math.round(Math.min(startX, clampedX));
      const y = Math.round(Math.min(startY, clampedY));
      const width = Math.round(Math.abs(clampedX - startX));
      const height = Math.round(Math.abs(clampedY - startY));
      currentRect = { x, y, width, height };

      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${width}px`;
      box.style.height = `${height}px`;
      badge.textContent = `${width} x ${height} px`;
      badge.style.top = y >= 26 ? '-24px' : '4px';
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };

    const onContextMenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      finish(null);
    };

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      overlay.style.background = 'transparent';
      box.style.display = 'block';
      updateBox(e.clientX, e.clientY);
    };

    const onMouseMove = (e) => {
      if (!dragging) return;
      e.preventDefault();
      updateBox(e.clientX, e.clientY);
    };

    const onMouseUp = (e) => {
      if (!dragging) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = false;
      updateBox(e.clientX, e.clientY);

      if (!currentRect || currentRect.width < 8 || currentRect.height < 8) {
        finish(null);
        return;
      }

      finish({
        rect: currentRect,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
    };

    window.__img2aichatAreaCancel = cancelSelection;
    window.addEventListener('keydown', onKeyDown, true);
    overlay.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', onMouseUp, true);
    overlay.addEventListener('contextmenu', onContextMenu, true);
  });
}

export async function captureArea(tab) {
  if (!tab || !isCapturableUrl(tab.url)) {
    throw new Error('Cannot capture browser system pages or restricted URLs.');
  }

  const selection = await runInTab(tab.id, selectAreaOnPage);
  if (!selection || !selection.rect) {
    return;
  }

  await sleep(60);
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  await cleanupStaleCaptures();
  const captureId = createCaptureId();

  await chrome.storage.local.set({
    [`${CAPTURE_KEY_PREFIX}${captureId}`]: {
      mode: 'region',
      dataUrl,
      region: selection.rect,
      viewportWidth: selection.viewportWidth,
      viewportHeight: selection.viewportHeight,
      sourceTitle: tab.title || '',
      sourceUrl: tab.url || '',
      createdAt: Date.now(),
    },
  });
  await openEditorTab(captureId);
}
