export const CAPTURE_KEY_PREFIX = 'img2aichat_capture_';
export const LEGACY_CAPTURE_KEY = 'img2aichat_capture';
export const PENDING_PASTE_KEY = 'img2aichat_pending_paste';
export const CAPTURE_TTL_MS = 10 * 60 * 1000;
export const PENDING_PASTE_TTL_MS = 60000;

export const RESTRICTED_PREFIXES = [
  'chrome://',
  'edge://',
  'about:',
  'chrome-extension://',
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
];

export function isCapturableUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return !RESTRICTED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

export async function runInTab(tabId, func, args = []) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func,
    args,
  });
  return results?.[0]?.result;
}

export function createCaptureId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function openEditorTab(captureId) {
  const query = captureId ? `?id=${encodeURIComponent(captureId)}` : '';
  await chrome.tabs.create({ url: chrome.runtime.getURL(`editor/editor.html${query}`) });
}

export async function cleanupStaleCaptures() {
  try {
    const all = await chrome.storage.local.get(null);
    const now = Date.now();
    const keysToRemove = [];
    for (const [key, value] of Object.entries(all)) {
      if (!key.startsWith(CAPTURE_KEY_PREFIX) && key !== LEGACY_CAPTURE_KEY) continue;
      const createdAt = Number(value?.createdAt || 0);
      if (!createdAt || now - createdAt > CAPTURE_TTL_MS) {
        keysToRemove.push(key);
      }
    }
    if (keysToRemove.length > 0) {
      await chrome.storage.local.remove(keysToRemove);
    }
  } catch {
    // Non-fatal cleanup
  }
}

export async function showTabErrorToast(tabId, message) {
  if (!tabId || !message) return;
  try {
    await runInTab(
      tabId,
      (msg) => {
        const existing = document.getElementById('img2aichat-error-toast');
        if (existing) existing.remove();
        const toast = document.createElement('div');
        toast.id = 'img2aichat-error-toast';
        toast.textContent = msg;
        Object.assign(toast.style, {
          position: 'fixed',
          top: '16px',
          right: '16px',
          zIndex: '2147483647',
          background: '#0f172a',
          color: '#fecaca',
          border: '1px solid #ef4444',
          borderRadius: '10px',
          padding: '10px 14px',
          fontSize: '13px',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
          maxWidth: '360px',
        });
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 4500);
      },
      [message]
    );
  } catch {
    // Ignore if page cannot be scripted
  }
}
