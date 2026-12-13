import {
  CAPTURE_KEY_PREFIX,
  cleanupStaleCaptures,
  createCaptureId,
  isCapturableUrl,
  openEditorTab,
  runInTab,
  sleep,
} from './constants.js';

const MAX_FULLPAGE_HEIGHT = 16000;
const MAX_FULLPAGE_STEPS = 25;
const CAPTURE_DELAY_MS = 550;

export async function captureFullPage(tab) {
  if (!tab || !isCapturableUrl(tab.url)) {
    throw new Error('Cannot run full-page capture on browser system pages or restricted URLs.');
  }

  const meta = await runInTab(tab.id, () => {
    const docScroller = document.scrollingElement || document.documentElement;
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    const docScrollRange = Math.max(0, docScroller.scrollHeight - winH);

    document.querySelectorAll('[data-img2aichat-scroll-target="1"]').forEach((el) => {
      delete el.dataset.img2aichatScrollTarget;
    });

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
    throw new Error('Could not read page dimensions for full-page capture.');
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
            textEl.textContent = `Img2AIChat: Capturing full page (${count}/${maxSteps})...`;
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
        window.__img2aichatFixedScanned = false;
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
        text.textContent = `Img2AIChat: Capturing full page (1/${maxSteps})...`;

        const stopBtn = document.createElement('button');
        stopBtn.id = 'img2aichat-hud-stop';
        stopBtn.type = 'button';
        stopBtn.textContent = 'Stop & Open Editor (Esc)';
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
          stopBtn.textContent = 'Stopping...';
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

          await new Promise((r) => setTimeout(r, 220));

          const currentScrollTop = getScrollTop();
          if (currentScrollTop > 0) {
            const winW = window.innerWidth;
            const winH = window.innerHeight;
            const selector = window.__img2aichatFixedScanned
              ? 'header, nav, aside, footer, [style*="fixed"], [style*="sticky"]'
              : '*';
            const elements = document.querySelectorAll(selector);
            window.__img2aichatFixedScanned = true;

            for (const el of elements) {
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
        delete window.__img2aichatFixedScanned;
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

  await cleanupStaleCaptures();
  const captureId = createCaptureId();
  await chrome.storage.local.set({
    [`${CAPTURE_KEY_PREFIX}${captureId}`]: {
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
  await openEditorTab(captureId);
}
