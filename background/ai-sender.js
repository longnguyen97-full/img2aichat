import { AI_TARGETS_BY_ID } from '../shared/ai-targets.js';
import { PENDING_PASTE_KEY, PENDING_PASTE_TTL_MS } from './constants.js';

function pickPreferredTab(tabs, currentWindowId) {
  if (!Array.isArray(tabs) || tabs.length === 0) return null;
  const activeInCurrent = tabs.find(
    (t) => t.windowId === currentWindowId && t.active
  );
  if (activeInCurrent) return activeInCurrent;

  const anyInCurrent = tabs.find((t) => t.windowId === currentWindowId);
  if (anyInCurrent) return anyInCurrent;

  return tabs[0];
}

export async function handleSendToAI(message) {
  const target = AI_TARGETS_BY_ID[message?.target] ? message.target : 'gemini';
  const images = Array.isArray(message?.images) ? message.images : [];
  const prompt = typeof message?.prompt === 'string' ? message.prompt : '';
  const alwaysNewTab = Boolean(message?.alwaysNewTab);

  if (images.length === 0) {
    throw new Error('No image slices to send.');
  }

  await chrome.storage.local.set({
    [PENDING_PASTE_KEY]: {
      target,
      images,
      prompt,
      timestamp: Date.now(),
    },
  });

  const config = AI_TARGETS_BY_ID[target];
  if (!alwaysNewTab) {
    const [existingTabs, currentWindow] = await Promise.all([
      chrome.tabs.query({ url: config.matchPattern }),
      chrome.windows.getLastFocused().catch(() => null),
    ]);

    const targetTab = pickPreferredTab(existingTabs, currentWindow?.id);
    if (targetTab) {
      await chrome.windows.update(targetTab.windowId, { focused: true });
      await chrome.tabs.update(targetTab.id, { active: true });
      try {
        await chrome.tabs.sendMessage(targetTab.id, { type: 'TRIGGER_PASTE' });
      } catch {
        await chrome.scripting.executeScript({
          target: { tabId: targetTab.id },
          files: ['content/auto-paste.js'],
        });
      }
      return;
    }
  }

  await chrome.tabs.create({ url: config.url, active: true });
}

export async function handlePeekPendingPaste(site) {
  const data = await chrome.storage.local.get(PENDING_PASTE_KEY);
  const payload = data?.[PENDING_PASTE_KEY];
  if (!payload) return { ok: false };

  const isExpired = Date.now() - payload.timestamp >= PENDING_PASTE_TTL_MS;
  if (isExpired) {
    await chrome.storage.local.remove(PENDING_PASTE_KEY);
    return { ok: false };
  }

  if (payload.target !== site) {
    return { ok: false };
  }

  return {
    ok: true,
    timestamp: payload.timestamp,
    imageCount: Array.isArray(payload.images) ? payload.images.length : 0,
    hasPrompt: Boolean(payload.prompt),
  };
}
