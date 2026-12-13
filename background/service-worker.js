import {
  CAPTURE_KEY_PREFIX,
  cleanupStaleCaptures,
  createCaptureId,
  getActiveTab,
  isCapturableUrl,
  openEditorTab,
  showTabErrorToast,
} from './constants.js';
import { captureFullPage } from './capture-fullpage.js';
import { captureArea } from './capture-area.js';
import { handleContextMenuClick, registerContextMenus } from './context-menu.js';
import { handleAttachInMainWorld } from './main-world-attach.js';
import { handlePeekPendingPaste, handleSendToAI } from './ai-sender.js';

const activeCaptureTabs = new Set();

async function runExclusiveCapture(tab, fn) {
  if (!tab?.id || activeCaptureTabs.has(tab.id)) {
    return false;
  }
  activeCaptureTabs.add(tab.id);
  try {
    await fn(tab);
    return true;
  } finally {
    activeCaptureTabs.delete(tab.id);
  }
}

async function captureVisible(tab) {
  if (!tab || !isCapturableUrl(tab.url)) {
    throw new Error('Cannot capture browser system pages or restricted URLs.');
  }

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  await cleanupStaleCaptures();
  const captureId = createCaptureId();

  await chrome.storage.local.set({
    [`${CAPTURE_KEY_PREFIX}${captureId}`]: {
      mode: 'single',
      dataUrl,
      sourceTitle: tab.title || '',
      sourceUrl: tab.url || '',
      createdAt: Date.now(),
    },
  });
  await openEditorTab(captureId);
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenus();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  handleContextMenuClick(info, tab).catch((err) => {
    console.error('[Img2AIChat] Context menu error:', err);
  });
});

chrome.commands.onCommand.addListener(async (command) => {
  try {
    const tab = await getActiveTab();
    if (command === 'capture-visible') {
      await captureVisible(tab);
    } else if (command === 'capture-area') {
      await runExclusiveCapture(tab, captureArea);
    } else if (command === 'capture-fullpage') {
      await runExclusiveCapture(tab, captureFullPage);
    }
  } catch (err) {
    if (String(err?.message || '').includes('restricted URLs')) {
      console.warn('[Img2AIChat] Command skipped:', err.message);
    } else {
      console.error('[Img2AIChat] Command error:', err);
    }
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'CAPTURE_VISIBLE': {
          const tab = await getActiveTab();
          await captureVisible(tab);
          sendResponse({ ok: true });
          break;
        }
        case 'CAPTURE_AREA': {
          const tab = await getActiveTab();
          if (!tab || !isCapturableUrl(tab.url)) {
            throw new Error(
              'Cannot capture browser system pages (chrome://, Chrome Web Store, etc.). Please open a regular webpage.'
            );
          }
          if (activeCaptureTabs.has(tab.id)) {
            throw new Error('A capture is already in progress on this tab.');
          }
          sendResponse({ ok: true });
          runExclusiveCapture(tab, captureArea).catch((err) => {
            console.error('[Img2AIChat] Area capture error:', err);
            showTabErrorToast(
              tab.id,
              `Img2AIChat: Area capture failed (${err?.message || 'Unknown error'}).`
            );
          });
          break;
        }
        case 'CAPTURE_FULLPAGE': {
          const tab = await getActiveTab();
          if (!tab || !isCapturableUrl(tab.url)) {
            throw new Error(
              'Cannot capture browser system pages (chrome://, Chrome Web Store, etc.). Please open a regular webpage.'
            );
          }
          if (activeCaptureTabs.has(tab.id)) {
            throw new Error('A capture is already in progress on this tab.');
          }
          sendResponse({ ok: true });
          runExclusiveCapture(tab, captureFullPage).catch((err) => {
            console.error('[Img2AIChat] Fullpage capture error:', err);
            showTabErrorToast(
              tab.id,
              `Img2AIChat: Full-page capture failed (${err?.message || 'Unknown error'}).`
            );
          });
          break;
        }
        case 'SEND_TO_AI': {
          await handleSendToAI(message);
          sendResponse({ ok: true });
          break;
        }
        case 'PEEK_PENDING_PASTE': {
          const result = await handlePeekPendingPaste(message.site);
          sendResponse(result);
          break;
        }
        case 'ATTACH_IN_MAIN_WORLD': {
          const result = await handleAttachInMainWorld(sender.tab?.id, message);
          sendResponse(result);
          break;
        }
        default:
          sendResponse({ ok: false, error: 'Unsupported message type' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Unknown error' });
    }
  })();

  return true;
});
