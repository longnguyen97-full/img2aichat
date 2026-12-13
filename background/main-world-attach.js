import { PENDING_PASTE_KEY, PENDING_PASTE_TTL_MS } from './constants.js';

export async function attachInMainWorld(site, selectors, images, prompt) {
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
    return { blob: new window.Blob([bytes], { type: mime }), mime };
  };

  const extFromMime = (mime) => {
    if (mime === 'image/webp') return 'webp';
    if (mime === 'image/jpeg') return 'jpg';
    return 'png';
  };

  const files = images.map((dataUrl, i) => {
    const { blob, mime } = dataUrlToBlob(dataUrl);
    return new window.File([blob], `img2aichat-${i + 1}.${extFromMime(mime)}`, {
      type: mime,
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
      accept.includes('png') ||
      accept.includes('webp') ||
      accept.includes('jpeg')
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

export async function handleAttachInMainWorld(tabId, message) {
  if (!tabId) return { ok: false, reason: 'no-tab' };

  const data = await chrome.storage.local.get(PENDING_PASTE_KEY);
  const payload = data?.[PENDING_PASTE_KEY];
  if (!payload) return { ok: false, reason: 'no-payload' };

  const isExpired = Date.now() - payload.timestamp >= PENDING_PASTE_TTL_MS;
  if (isExpired) {
    await chrome.storage.local.remove(PENDING_PASTE_KEY);
    return { ok: false, reason: 'expired' };
  }

  if (payload.target !== message.site) {
    return { ok: false, reason: 'target-mismatch' };
  }

  if (typeof message.timestamp === 'number' && payload.timestamp !== message.timestamp) {
    return { ok: false, reason: 'timestamp-mismatch' };
  }

  await chrome.storage.local.remove(PENDING_PASTE_KEY);

  const images = Array.isArray(payload.images) ? payload.images : [];
  const prompt = typeof payload.prompt === 'string' ? payload.prompt : '';

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: attachInMainWorld,
    args: [
      message.site,
      Array.isArray(message.selectors) ? message.selectors : [],
      images,
      prompt,
    ],
  });

  const res = results?.[0]?.result || { ok: false };
  return {
    ...res,
    imageCount: images.length,
    hasPrompt: Boolean(prompt),
  };
}
