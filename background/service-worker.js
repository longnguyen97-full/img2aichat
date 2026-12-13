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
import { handleAttachInMainWorld } from './main-world-attach.js';
import { handlePeekPendingPaste, handleSendToAI } from './ai-sender.js';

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

chrome.commands.onCommand.addListener(async (command) => {
  try {
    const tab = await getActiveTab();
    if (command === 'capture-visible') {
      await captureVisible(tab);
    } else if (command === 'capture-fullpage') {
      await captureFullPage(tab);
    }
  } catch (err) {
    console.error('[Img2AIChat] Command error:', err);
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
        case 'CAPTURE_FULLPAGE': {
          const tab = await getActiveTab();
          if (!tab || !isCapturableUrl(tab.url)) {
            throw new Error(
              'Cannot capture browser system pages (chrome://, Chrome Web Store, etc.). Please open a regular webpage.'
            );
          }
          sendResponse({ ok: true });
          captureFullPage(tab).catch((err) => {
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
