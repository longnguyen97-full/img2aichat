(() => {
  if (window.__img2aichatAutoPasteInit) return;
  window.__img2aichatAutoPasteInit = true;

  const COMPOSER_SELECTORS = {
    chatgpt: [
      '#prompt-textarea',
      'div.ProseMirror[contenteditable="true"]',
      'textarea[data-id]',
    ],
    gemini: [
      '.ql-editor[contenteditable="true"]',
      'rich-textarea [contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
    ],
    claude: [
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][data-testid="chat-input"]',
      'fieldset [contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
    ],
    aistudio: [
      'textarea[aria-label*="prompt" i]',
      'textarea[placeholder*="Type something" i]',
      'ms-autosize-textarea textarea',
      'textarea',
      'div[contenteditable="true"]',
    ],
    perplexity: [
      '#ask-input',
      'div[contenteditable="true"][role="textbox"]',
      'textarea[placeholder*="Ask" i]',
      'textarea',
    ],
    grok: [
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'textarea[aria-label*="Grok" i]',
      'textarea',
    ],
  };

  const MAX_WAIT_MS = 12000;
  let isPasting = false;

  function detectSite() {
    const host = location.hostname;
    if (host.includes('gemini.google.com')) return 'gemini';
    if (host.includes('chatgpt.com')) return 'chatgpt';
    if (host.includes('claude.ai')) return 'claude';
    if (host.includes('aistudio.google.com')) return 'aistudio';
    if (host.includes('perplexity.ai')) return 'perplexity';
    if (host.includes('grok.com')) return 'grok';
    return 'gemini';
  }

  function findComposer(site) {
    const selectors = COMPOSER_SELECTORS[site] || [];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) {
        return el;
      }
    }
    return null;
  }

  function waitForComposer(site, timeoutMs = MAX_WAIT_MS) {
    const existing = findComposer(site);
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve) => {
      let settled = false;
      const finish = (el) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearInterval(pollTimer);
        clearTimeout(timeoutTimer);
        resolve(el);
      };

      const observer = new MutationObserver(() => {
        const el = findComposer(site);
        if (el) finish(el);
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });

      const pollTimer = setInterval(() => {
        const el = findComposer(site);
        if (el) finish(el);
      }, 300);

      const timeoutTimer = setTimeout(() => finish(null), timeoutMs);
    });
  }

  function showPageToast(message, isWarning = false) {
    const existing = document.getElementById('img2aichat-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'img2aichat-toast';
    toast.textContent = message;
    Object.assign(toast.style, {
      position: 'fixed',
      bottom: '24px',
      right: '24px',
      zIndex: '2147483647',
      background: '#0f172a',
      color: '#f8fafc',
      border: isWarning ? '1px solid #f59e0b' : '1px solid #06b6d4',
      borderRadius: '10px',
      padding: '10px 14px',
      fontSize: '13px',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
      maxWidth: '340px',
      lineHeight: '1.4',
    });

    document.body.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 4500);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function pastePayload(site, _composer, payload) {
    const res = await chrome.runtime.sendMessage({
      type: 'ATTACH_IN_MAIN_WORLD',
      site,
      selectors: COMPOSER_SELECTORS[site] || [],
      images: payload.images,
      prompt: payload.prompt || '',
    });

    if (res?.ok) {
      const imgCount = payload.images.length;
      const promptNote = payload.prompt ? ' + Prompt' : '';
      showPageToast(
        `Img2AIChat: Attached ${imgCount} image(s)${promptNote} (press Ctrl+V if the site did not pick it up).`
      );
      return;
    }

    showPageToast(
      'Img2AIChat: Could not auto-attach on this page. Press Ctrl+V to paste Slice #1.',
      true
    );
  }

  async function checkAndPaste() {
    if (isPasting) return;
    isPasting = true;
    try {
      const site = detectSite();
      const peeked = await chrome.runtime.sendMessage({
        type: 'PEEK_PENDING_PASTE',
        site,
      });
      if (!peeked?.ok || !peeked.payload) return;

      const composer = await waitForComposer(site);
      if (!composer) {
        showPageToast(
          'Img2AIChat: Chat input not found (sign in first, or press Ctrl+V to paste Slice #1).',
          true
        );
        return;
      }

      await sleep(450);

      const consumed = await chrome.runtime.sendMessage({
        type: 'CONSUME_PENDING_PASTE',
        site,
        timestamp: peeked.payload.timestamp,
      });
      if (!consumed?.ok || !consumed.payload) return;

      await pastePayload(site, composer, consumed.payload);
    } catch {
      // Ignore if extension context invalidated or no pending payload
    } finally {
      isPasting = false;
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'TRIGGER_PASTE') {
      checkAndPaste();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(checkAndPaste, 300));
  } else {
    setTimeout(checkAndPaste, 300);
  }
})();
