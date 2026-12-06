const CAPTURE_STORAGE_KEY = 'img2aichat_capture';
const PENDING_PASTE_KEY = 'img2aichat_pending_paste';
const MAX_FULLPAGE_HEIGHT = 16000;
const MAX_FULLPAGE_STEPS = 25;
const CAPTURE_DELAY_MS = 550;
const PENDING_PASTE_TTL_MS = 60000;

const RESTRICTED_PREFIXES = [
  'chrome://',
  'edge://',
  'about:',
  'chrome-extension://',
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
];

const AI_TARGETS = {
  gemini: {
    url: 'https://gemini.google.com/app',
    matchPattern: 'https://gemini.google.com/*',
  },
  chatgpt: {
    url: 'https://chatgpt.com/',
    matchPattern: 'https://chatgpt.com/*',
  },
  claude: {
    url: 'https://claude.ai/new',
    matchPattern: 'https://claude.ai/*',
  },
  aistudio: {
    url: 'https://aistudio.google.com/prompts/new_chat',
    matchPattern: 'https://aistudio.google.com/*',
  },
  perplexity: {
    url: 'https://www.perplexity.ai/',
    matchPattern: 'https://*.perplexity.ai/*',
  },
  grok: {
    url: 'https://grok.com/',
    matchPattern: 'https://grok.com/*',
  },
};

function isCapturableUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return !RESTRICTED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function openEditorTab() {
  await chrome.tabs.create({ url: chrome.runtime.getURL('editor/editor.html') });
}

async function captureVisible(tab) {
  if (!tab || !isCapturableUrl(tab.url)) {
    throw new Error('Không thể chụp trang hệ thống hoặc trang bị hạn chế bởi trình duyệt.');
  }

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  await chrome.storage.local.set({
    [CAPTURE_STORAGE_KEY]: {
      mode: 'single',
      dataUrl,
      sourceTitle: tab.title || '',
      sourceUrl: tab.url || '',
      createdAt: Date.now(),
    },
  });
  await openEditorTab();
}

async function runInTab(tabId, func, args = []) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func,
    args,
  });
  return results?.[0]?.result;
}

async function captureFullPage(tab) {
  if (!tab || !isCapturableUrl(tab.url)) {
    throw new Error('Không thể chụp toàn trang trên tab hệ thống hoặc tab bị hạn chế.');
  }

  const meta = await runInTab(tab.id, () => {
    const docScroller = document.scrollingElement || document.documentElement;
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    const docScrollRange = Math.max(0, docScroller.scrollHeight - winH);

    // Clear stale markers if any
    document.querySelectorAll('[data-img2aichat-scroll-target="1"]').forEach((el) => {
      delete el.dataset.img2aichatScrollTarget;
    });

    // Detect inner scroll container (common in SPAs where html/body are overflow: hidden)
    let bestInner = null;
    let bestInnerRange = 0;
    let bestRect = null;

    const candidates = document.querySelectorAll('div, main, section, article');
    for (const el of candidates) {
      if (el === document.documentElement || el === document.body) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (style.overflowY !== 'auto' && style.overflowY !== 'scroll' && style.overflowY !== 'overlay') {
        continue;
      }

      const range = el.scrollHeight - el.clientHeight;
      if (range <= 20) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width < winW * 0.4 || rect.height < winH * 0.4) continue;

      if (range > bestInnerRange) {
        bestInner = el;
        bestInnerRange = range;
        bestRect = rect;
      }
    }

    const useInner = Boolean(
      bestInner && (docScroller.scrollHeight <= winH + 20 || bestInnerRange > docScrollRange + 100)
    );

    if (!document.getElementById('img2aichat-scroll-hide')) {
      const style = document.createElement('style');
      style.id = 'img2aichat-scroll-hide';
      style.textContent = [
        'html, body, [data-img2aichat-scroll-target="1"] {',
        '  scrollbar-width: none !important;',
        '  scroll-behavior: auto !important;',
        '}',
        'html::-webkit-scrollbar, body::-webkit-scrollbar, [data-img2aichat-scroll-target="1"]::-webkit-scrollbar {',
        '  display: none !important;',
        '}',
      ].join('\n');
      (document.head || document.documentElement).appendChild(style);
    }

    let isInnerContainer = false;
    let containerTop = 0;
    let containerHeight = winH;
    let scrollHeight = docScroller.scrollHeight;
    let originalScrollX = window.scrollX;
    let originalScrollTop = window.scrollY;

    if (useInner && bestInner && bestRect) {
      bestInner.dataset.img2aichatScrollTarget = '1';
      isInnerContainer = true;
      containerTop = Math.max(0, Math.round(bestRect.top));
      containerHeight = Math.min(winH - containerTop, Math.round(bestInner.clientHeight));
      scrollHeight = bestInner.scrollHeight;
      originalScrollTop = bestInner.scrollTop;
      bestInner.scrollTop = 0;
    } else {
      window.scrollTo(0, 0);
    }

    return {
      isInnerContainer,
      windowWidth: winW,
      windowHeight: winH,
      containerTop,
      containerHeight,
      scrollHeight,
      dpr: window.devicePixelRatio || 1,
      originalScrollX,
      originalScrollTop,
    };
  });

  if (!meta || !meta.containerHeight) {
    throw new Error('Không đọc được kích thước trang để chụp cuộn.');
  }

  const frames = [];
  let prevScrollTop = 0;
  let currentScrollHeight = meta.scrollHeight;
  let clientHeight = meta.containerHeight;

  const setHudVisible = async (visible, stepCount) => {
    return await runInTab(
      tab.id,
      async (show, count, maxSteps) => {
        const hud = document.getElementById('img2aichat-capture-hud');
        if (hud) {
          const textEl = document.getElementById('img2aichat-hud-text');
          if (textEl) {
            textEl.textContent = `Img2AIChat: Đang chụp toàn trang (${count}/${maxSteps})...`;
          }
          hud.style.display = show ? 'flex' : 'none';
        }
        if (!show) {
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r))
          );
        }
        return Boolean(window.__img2aichatStopCapture);
      },
      [visible, stepCount, MAX_FULLPAGE_STEPS]
    ).catch(() => false);
  };

  try {
    await runInTab(
      tab.id,
      (maxSteps) => {
        window.__img2aichatStopCapture = false;
        const oldHud = document.getElementById('img2aichat-capture-hud');
        if (oldHud) oldHud.remove();

        const hud = document.createElement('div');
        hud.id = 'img2aichat-capture-hud';
        Object.assign(hud.style, {
          position: 'fixed',
          top: '16px',
          right: '16px',
          zIndex: '2147483647',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '8px 12px',
          background: '#0f172a',
          color: '#f8fafc',
          border: '1px solid #06b6d4',
          borderRadius: '10px',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          fontSize: '12px',
        });

        const text = document.createElement('span');
        text.id = 'img2aichat-hud-text';
        text.textContent = `Img2AIChat: Đang chụp toàn trang (1/${maxSteps})...`;

        const stopBtn = document.createElement('button');
        stopBtn.id = 'img2aichat-hud-stop';
        stopBtn.type = 'button';
        stopBtn.textContent = 'Dừng & Mở Editor (Esc)';
        Object.assign(stopBtn.style, {
          background: '#ef4444',
          color: '#ffffff',
          border: 'none',
          borderRadius: '6px',
          padding: '5px 10px',
          fontSize: '12px',
          fontWeight: '600',
          cursor: 'pointer',
        });

        const triggerStop = () => {
          window.__img2aichatStopCapture = true;
          stopBtn.textContent = 'Đang dừng...';
          stopBtn.disabled = true;
          stopBtn.style.opacity = '0.7';
        };

        const onKeyDown = (e) => {
          if (e.key === 'Escape') {
            triggerStop();
          }
        };

        stopBtn.addEventListener('click', triggerStop);
        window.addEventListener('keydown', onKeyDown, true);
        window.__img2aichatHudCleanup = () => {
          window.removeEventListener('keydown', onKeyDown, true);
        };

        hud.append(text, stopBtn);
        document.body.appendChild(hud);
      },
      [MAX_FULLPAGE_STEPS]
    );

    await sleep(300);
    await setHudVisible(false, 1);
    const firstDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    let lastCaptureTime = Date.now();
    frames.push({ dataUrl: firstDataUrl, scrollY: 0 });
    const stoppedAfterFirst = await setHudVisible(true, 1);

    while (!stoppedAfterFirst && frames.length < MAX_FULLPAGE_STEPS) {
      if (prevScrollTop + clientHeight >= currentScrollHeight - 2 || prevScrollTop >= MAX_FULLPAGE_HEIGHT) {
        break;
      }

      const deltaToScroll = Math.max(120, Math.round(clientHeight * 0.88));
      const res = await runInTab(
        tab.id,
        async (isInner, delta) => {
          if (window.__img2aichatStopCapture) {
            return { stopped: true };
          }

          const target = isInner
            ? document.querySelector('[data-img2aichat-scroll-target="1"]')
            : document.scrollingElement || document.documentElement;
          if (!target) return null;

          const getScrollTop = () => (isInner ? target.scrollTop : window.scrollY);
          const scrollByStep = (dy) => {
            if (isInner) {
              target.scrollTop += dy;
            } else {
              window.scrollBy(0, dy);
            }
          };

          const wheelTarget =
            document.elementFromPoint(
              Math.floor(window.innerWidth / 2),
              Math.floor(window.innerHeight / 2)
            ) || target;

          const chunkSize = 140;
          const chunks = Math.min(12, Math.max(1, Math.ceil(delta / chunkSize)));
          let remaining = delta;

          for (let i = 0; i < chunks && remaining > 0; i++) {
            if (window.__img2aichatStopCapture) break;
            const stepDelta = i === chunks - 1 ? remaining : Math.min(chunkSize, remaining);
            remaining -= stepDelta;

            const before = getScrollTop();
            wheelTarget.dispatchEvent(
              new WheelEvent('wheel', {
                deltaY: stepDelta,
                deltaMode: 0,
                bubbles: true,
                cancelable: true,
              })
            );
            scrollByStep(stepDelta);

            await new Promise((r) => setTimeout(r, 35));
            const after = getScrollTop();
            if (after <= before && i > 0) break;
          }

          if (window.__img2aichatStopCapture) {
            return { stopped: true };
          }

          // Allow lazy images and IntersectionObserver animations to settle
          await new Promise((r) => setTimeout(r, 220));

          const currentScrollTop = getScrollTop();
          if (currentScrollTop > 0) {
            const winW = window.innerWidth;
            const winH = window.innerHeight;
            const allElements = document.querySelectorAll('*');
            for (const el of allElements) {
              if (el.id === 'img2aichat-capture-hud' || el.closest('#img2aichat-capture-hud')) {
                continue;
              }
              if (el.dataset.img2aichatHidden === '1') continue;
              if (el === target || el.contains(target)) continue;
              const style = window.getComputedStyle(el);
              if (style.position !== 'fixed' && style.position !== 'sticky') continue;
              const rect = el.getBoundingClientRect();
              if (rect.width >= winW * 0.7 && rect.height >= winH * 0.7) continue;

              el.dataset.img2aichatHidden = '1';
              el.dataset.img2aichatPrevVis = el.style.visibility || '';
              el.style.setProperty('visibility', 'hidden', 'important');
            }
          }

          return {
            stopped: Boolean(window.__img2aichatStopCapture),
            scrollTop: currentScrollTop,
            scrollHeight: target.scrollHeight,
            clientHeight: isInner ? target.clientHeight : window.innerHeight,
          };
        },
        [meta.isInnerContainer, deltaToScroll]
      );

      if (!res || res.stopped || res.scrollTop <= prevScrollTop + 1) {
        break;
      }

      const elapsed = Date.now() - lastCaptureTime;
      if (elapsed < CAPTURE_DELAY_MS) {
        await sleep(CAPTURE_DELAY_MS - elapsed);
      }

      const stoppedBeforeCap = await setHudVisible(false, frames.length + 1);
      if (stoppedBeforeCap) {
        break;
      }

      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      lastCaptureTime = Date.now();
      frames.push({ dataUrl, scrollY: res.scrollTop });

      prevScrollTop = res.scrollTop;
      currentScrollHeight = res.scrollHeight;
      clientHeight = res.clientHeight || clientHeight;

      const stoppedAfterCap = await setHudVisible(true, frames.length);
      if (stoppedAfterCap) {
        break;
      }
    }
  } finally {
    await runInTab(
      tab.id,
      (isInner, origX, origTop) => {
        if (typeof window.__img2aichatHudCleanup === 'function') {
          window.__img2aichatHudCleanup();
        }
        delete window.__img2aichatHudCleanup;
        delete window.__img2aichatStopCapture;
        const hud = document.getElementById('img2aichat-capture-hud');
        if (hud) hud.remove();

        const hidden = document.querySelectorAll('[data-img2aichat-hidden="1"]');
        for (const el of hidden) {
          el.style.visibility = el.dataset.img2aichatPrevVis || '';
          delete el.dataset.img2aichatHidden;
          delete el.dataset.img2aichatPrevVis;
        }
        const styleTag = document.getElementById('img2aichat-scroll-hide');
        if (styleTag) styleTag.remove();

        const target = isInner
          ? document.querySelector('[data-img2aichat-scroll-target="1"]')
          : null;
        if (target) {
          target.scrollTop = origTop;
          delete target.dataset.img2aichatScrollTarget;
        } else {
          window.scrollTo(origX, origTop);
        }
      },
      [meta.isInnerContainer, meta.originalScrollX, meta.originalScrollTop]
    ).catch(() => {});
  }

  await chrome.storage.local.set({
    [CAPTURE_STORAGE_KEY]: {
      mode: 'fullpage',
      frames,
      meta: {
        isInnerContainer: meta.isInnerContainer,
        viewportWidth: meta.windowWidth,
        viewportHeight: meta.windowHeight,
        containerTop: meta.containerTop,
        containerHeight: clientHeight,
        totalHeight: Math.min(currentScrollHeight, prevScrollTop + clientHeight),
        dpr: meta.dpr,
      },
      sourceTitle: tab.title || '',
      sourceUrl: tab.url || '',
      createdAt: Date.now(),
    },
  });
  await openEditorTab();
}

async function handleSendToAI(message) {
  const target = AI_TARGETS[message?.target] ? message.target : 'gemini';
  const images = Array.isArray(message?.images) ? message.images : [];
  const prompt = typeof message?.prompt === 'string' ? message.prompt : '';

  if (images.length === 0) {
    throw new Error('Không có mảnh ảnh nào để gửi.');
  }

  await chrome.storage.local.set({
    [PENDING_PASTE_KEY]: {
      target,
      images,
      prompt,
      timestamp: Date.now(),
    },
  });

  const config = AI_TARGETS[target];
  const existingTabs = await chrome.tabs.query({ url: config.matchPattern });

  if (existingTabs.length > 0) {
    const targetTab = existingTabs[0];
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
  } else {
    await chrome.tabs.create({ url: config.url, active: true });
  }
}

async function handlePeekPendingPaste(site) {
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

  return { ok: true, payload };
}

async function handleConsumePendingPaste(site, expectedTimestamp) {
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

  if (
    typeof expectedTimestamp === 'number' &&
    payload.timestamp !== expectedTimestamp
  ) {
    return { ok: false };
  }

  await chrome.storage.local.remove(PENDING_PASTE_KEY);
  return { ok: true, payload };
}

async function attachInMainWorld(site, selectors, images, prompt) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const findComposer = () => {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  };

  const composer = findComposer();
  if (!composer) {
    return { ok: false, reason: 'no-composer' };
  }

  const dataUrlToBlob = (dataUrl) => {
    const [header, base64] = dataUrl.split(',');
    const mimeMatch = header.match(/data:(.*?);base64/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new window.Blob([bytes], { type: mime });
  };

  const files = images.map((dataUrl, i) => {
    const blob = dataUrlToBlob(dataUrl);
    return new window.File([blob], `img2aichat-${i + 1}.png`, {
      type: 'image/png',
      lastModified: Date.now(),
    });
  });

  const buildDT = (fileList) => {
    const dt = new window.DataTransfer();
    for (const file of fileList) {
      dt.items.add(file);
    }
    return dt;
  };

  const isImageCompatibleInput = (input) => {
    if (!input || input.disabled) return false;
    const accept = (input.getAttribute('accept') || '').trim().toLowerCase();
    if (!accept) return true;
    return (
      accept.includes('*') ||
      accept.includes('image') ||
      accept.includes('png')
    );
  };

  const findBestFileInput = (fileCount) => {
    const candidates = [];
    let container = composer;
    for (let depth = 0; depth < 6 && container; depth++) {
      const scoped = container.querySelectorAll?.('input[type="file"]');
      if (scoped && scoped.length > 0) {
        for (const el of scoped) {
          if (isImageCompatibleInput(el) && !candidates.includes(el)) {
            candidates.push(el);
          }
        }
        if (candidates.length > 0) break;
      }
      container = container.parentElement;
    }

    if (candidates.length === 0) {
      const formOrMain = composer.closest('form, main') || document;
      const fallbackInputs = formOrMain.querySelectorAll('input[type="file"]');
      for (const el of fallbackInputs) {
        if (isImageCompatibleInput(el) && !candidates.includes(el)) {
          candidates.push(el);
        }
      }
    }

    if (candidates.length === 0 && composer.closest('form, main')) {
      const docInputs = document.querySelectorAll('input[type="file"]');
      for (const el of docInputs) {
        if (isImageCompatibleInput(el) && !candidates.includes(el)) {
          candidates.push(el);
        }
      }
    }

    if (candidates.length === 0) return null;
    if (fileCount > 1) {
      const multi = candidates.find((el) => el.multiple);
      if (multi) return multi;
    }
    return candidates[0];
  };

  const tryFileInputUpload = () => {
    const input = findBestFileInput(files.length);
    if (!input) return false;

    const targetFiles = input.multiple ? files : [files[0]];
    const dt = buildDT(targetFiles);
    const filesSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'files'
    )?.set;

    if (filesSetter) {
      filesSetter.call(input, dt.files);
    } else {
      input.files = dt.files;
    }

    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };

  const dispatchPaste = () => {
    composer.focus();
    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: buildDT(files),
    });
    composer.dispatchEvent(pasteEvent);
    return pasteEvent.defaultPrevented;
  };

  const dispatchDrop = () => {
    const dropTarget =
      composer.closest('rich-textarea, form, [role="region"]') || composer;
    const eventInit = {
      bubbles: true,
      cancelable: true,
      dataTransfer: buildDT(files),
    };
    dropTarget.dispatchEvent(new DragEvent('dragenter', eventInit));
    dropTarget.dispatchEvent(new DragEvent('dragover', eventInit));
    dropTarget.dispatchEvent(new DragEvent('drop', eventInit));
  };

  let method = 'paste';
  if (site === 'aistudio') {
    const handled = dispatchPaste();
    if (!handled && tryFileInputUpload()) {
      method = 'file-input';
    }
  } else if (tryFileInputUpload()) {
    method = 'file-input';
  } else {
    const handled = dispatchPaste();
    await sleep(250);
    if (!handled) {
      dispatchDrop();
      method = 'drop';
    }
  }

  if (prompt) {
    await sleep(450);
    composer.focus();

    if (composer.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value'
      )?.set;
      const nextVal = composer.value ? `${composer.value}\n${prompt}` : prompt;
      if (setter) {
        setter.call(composer, nextVal);
      } else {
        composer.value = nextVal;
      }
      composer.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      const inserted = document.execCommand('insertText', false, prompt);
      if (!inserted) {
        const p = document.createElement('p');
        p.textContent = prompt;
        composer.appendChild(p);
        composer.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: prompt,
          })
        );
      }
    }
  }

  return { ok: true, method };
}

async function handleAttachInMainWorld(tabId, message) {
  if (!tabId) return { ok: false, reason: 'no-tab' };
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: attachInMainWorld,
    args: [
      message.site,
      Array.isArray(message.selectors) ? message.selectors : [],
      Array.isArray(message.images) ? message.images : [],
      typeof message.prompt === 'string' ? message.prompt : '',
    ],
  });
  return results?.[0]?.result || { ok: false };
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
              'Không thể chụp trang hệ thống của Chrome (chrome://, Chrome Web Store...). Hãy mở một trang web thông thường.'
            );
          }
          sendResponse({ ok: true });
          captureFullPage(tab).catch((err) => {
            console.error('[Img2AIChat] Fullpage capture error:', err);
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
        case 'CONSUME_PENDING_PASTE': {
          const result = await handleConsumePendingPaste(
            message.site,
            message.timestamp
          );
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
      sendResponse({ ok: false, error: err?.message || 'Lỗi không xác định' });
    }
  })();

  return true;
});
