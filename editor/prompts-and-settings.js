import { AI_TARGETS, AI_TARGETS_BY_ID } from '../shared/ai-targets.js';
import { dom, showToast, sourceCanvas, state } from './state.js';
import { canvasToBlob, exportCanvasToDataUrl, getExportCanvas } from './canvas-renderer.js';
import { getSelectedCrops } from './sidebar.js';

const CUSTOM_PROMPTS_KEY = 'img2aichat_custom_prompts';
const SETTINGS_KEY = 'img2aichat_settings';

const DEFAULT_PROMPTS = [
  'Explain this chart',
  'Convert this table to Markdown',
  'Summarize the key points',
  'Explain & debug this code',
  'Extract all text accurately',
];

let customPrompts = [];

function renderPromptChips() {
  dom.presetChipsEl.innerHTML = '';

  const createChip = (text, isCustom) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (isCustom ? ' custom' : '');
    chip.title = text;

    const label = document.createElement('span');
    label.textContent = text;
    chip.appendChild(label);

    chip.addEventListener('click', () => {
      dom.promptInput.value = text;
      dom.promptInput.focus();
    });

    if (isCustom) {
      const del = document.createElement('span');
      del.className = 'chip-remove';
      del.textContent = 'x';
      del.title = 'Remove preset';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        customPrompts = customPrompts.filter((p) => p !== text);
        await chrome.storage.sync.set({ [CUSTOM_PROMPTS_KEY]: customPrompts });
        renderPromptChips();
      });
      chip.appendChild(del);
    }

    dom.presetChipsEl.appendChild(chip);
  };

  DEFAULT_PROMPTS.forEach((p) => createChip(p, false));
  customPrompts.forEach((p) => createChip(p, true));
}

function getCalloutNumbers() {
  const nums = new Set();
  for (const ann of state.annotations) {
    if (ann.type === 'callout') {
      const n = Number(ann.number);
      if (Number.isFinite(n) && n > 0) nums.add(n);
    }
  }
  return Array.from(nums).sort((a, b) => a - b);
}

function insertTextAtCursor(textarea, text) {
  const value = textarea.value || '';
  const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : value.length;
  const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : value.length;
  const needsLeadingSpace = start > 0 && !/\s/.test(value[start - 1]);
  const inserted = (needsLeadingSpace ? ' ' : '') + text;
  textarea.value = value.slice(0, start) + inserted + value.slice(end);
  const nextPos = start + inserted.length;
  textarea.focus();
  textarea.setSelectionRange(nextPos, nextPos);
}

export function renderCalloutMentionBar() {
  if (!dom.calloutMentionBar || !dom.calloutMentionChips) return;
  const numbers = getCalloutNumbers();
  dom.calloutMentionChips.innerHTML = '';

  if (numbers.length === 0) {
    dom.calloutMentionBar.classList.add('hidden');
    return;
  }

  dom.calloutMentionBar.classList.remove('hidden');

  for (const num of numbers) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'callout-tag-chip';
    btn.textContent = `#${num}`;
    btn.title = `Insert #${num} at cursor`;
    btn.addEventListener('click', () => insertTextAtCursor(dom.promptInput, `#${num} `));
    dom.calloutMentionChips.appendChild(btn);
  }

  const explainBtn = document.createElement('button');
  explainBtn.type = 'button';
  explainBtn.className = 'callout-action-chip';
  explainBtn.textContent = 'Explain all';
  explainBtn.title = 'Fill prompt to explain all numbered markers';
  explainBtn.addEventListener('click', () => {
    dom.promptInput.value =
      numbers.length === 1
        ? `Explain the area marked #${numbers[0]} (red circle) in this image.`
        : `Explain each numbered red marker (${numbers.map((n) => `#${n}`).join(', ')}) in this image.`;
    dom.promptInput.focus();
  });
  dom.calloutMentionChips.appendChild(explainBtn);

  const listBtn = document.createElement('button');
  listBtn.type = 'button';
  listBtn.className = 'callout-action-chip';
  listBtn.textContent =
    numbers.length === 1 ? 'Template' : `List #${numbers[0]}-#${numbers[numbers.length - 1]}`;
  listBtn.title = 'Fill a structured list template for all markers';
  listBtn.addEventListener('click', () => {
    const lines = [
      'Refer to the red numbered markers in the image:',
      ...numbers.map((n) => `- #${n}: `),
    ];
    dom.promptInput.value = lines.join('\n');
    const firstItemEnd = lines[0].length + 1 + lines[1].length;
    dom.promptInput.focus();
    dom.promptInput.setSelectionRange(firstItemEnd, firstItemEnd);
  });
  dom.calloutMentionChips.appendChild(listBtn);
}

export function renderSendButtons(onSend) {
  dom.sendGridEl.innerHTML = '';
  for (const target of AI_TARGETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `send-btn ${target.btnClass}`;
    btn.dataset.aiTarget = target.id;
    btn.textContent = target.label;
    btn.addEventListener('click', () => onSend(target.id));
    dom.sendGridEl.appendChild(btn);
  }
}

export function updatePageContextUI() {
  const url = state.sourceContext?.url || '';
  if (!url) {
    dom.pageContextRow.classList.add('hidden');
    dom.pageContextPreview.textContent = '';
    dom.pageContextRow.title = '';
    return;
  }

  let compactUrl = url;
  try {
    const parsed = new URL(url);
    compactUrl = `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`;
  } catch {
    // Use raw URL
  }

  dom.pageContextRow.classList.remove('hidden');
  dom.pageContextPreview.textContent = compactUrl;
  dom.pageContextRow.title = state.sourceContext.title
    ? `${state.sourceContext.title}\n${url}`
    : url;
}

export function buildFinalPrompt() {
  const basePrompt = dom.promptInput.value.trim();
  const url = state.sourceContext?.url || '';
  if (!state.settings.includePageContext || !url) {
    return basePrompt;
  }

  const lines = [];
  if (state.sourceContext.title) {
    lines.push(`Page: ${state.sourceContext.title}`);
  }
  lines.push(`URL: ${url}`);
  const contextBlock = lines.join('\n');

  return basePrompt ? `${basePrompt}\n\n${contextBlock}` : contextBlock;
}

export async function sendToAI(target) {
  if (!sourceCanvas.width && state.crops.length === 0) {
    showToast('No image to send.');
    return;
  }

  const maxW = state.settings.maxWidth || 0;
  const format = state.settings.format || 'png';
  const selected = getSelectedCrops();

  const exportTargets =
    selected.length > 0
      ? selected.map((c) => getExportCanvas(c, maxW))
      : state.crops.length > 0
      ? state.crops.map((c) => getExportCanvas(c, maxW))
      : [getExportCanvas(null, maxW)];

  const images = exportTargets.map((c) => exportCanvasToDataUrl(c, format));
  const prompt = buildFinalPrompt();

  try {
    const firstBlob = await canvasToBlob(exportTargets[0], 'image/png');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': firstBlob })]);
  } catch {
    // Non-fatal fallback
  }

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'SEND_TO_AI',
      target,
      images,
      prompt,
      alwaysNewTab: state.settings.alwaysNewTab,
    });
    if (res?.ok) {
      const label = AI_TARGETS_BY_ID[target]?.displayLabel || target;
      showToast(`Opening ${label} and attaching ${images.length} image(s)...`);
    } else {
      showToast(res?.error || 'Failed to send to AI.');
    }
  } catch (err) {
    showToast('Error sending to AI: ' + (err?.message || 'Unknown error'));
  }
}

async function saveSettings() {
  try {
    await chrome.storage.sync.set({ [SETTINGS_KEY]: state.settings });
  } catch {
    // Non-fatal
  }
}

export async function initPromptsAndSettings() {
  try {
    const data = await chrome.storage.sync.get([CUSTOM_PROMPTS_KEY, SETTINGS_KEY]);
    if (Array.isArray(data?.[CUSTOM_PROMPTS_KEY])) {
      customPrompts = data[CUSTOM_PROMPTS_KEY].filter(
        (p) => typeof p === 'string' && p.trim()
      );
    }
    if (data?.[SETTINGS_KEY] && typeof data[SETTINGS_KEY] === 'object') {
      const s = data[SETTINGS_KEY];
      if (['png', 'webp', 'jpeg'].includes(s.format)) {
        state.settings.format = s.format;
      }
      if ([0, 2048, 1600].includes(Number(s.maxWidth))) {
        state.settings.maxWidth = Number(s.maxWidth);
      }
      state.settings.alwaysNewTab = Boolean(s.alwaysNewTab);
      state.settings.includePageContext = Boolean(s.includePageContext);
    }
  } catch {
    // Use defaults
  }

  dom.formatSelect.value = state.settings.format;
  dom.maxWidthSelect.value = String(state.settings.maxWidth);
  dom.alwaysNewTabCheck.checked = state.settings.alwaysNewTab;
  dom.includePageContextCheck.checked = state.settings.includePageContext;

  dom.formatSelect.addEventListener('change', () => {
    state.settings.format = dom.formatSelect.value;
    saveSettings();
  });

  dom.maxWidthSelect.addEventListener('change', () => {
    state.settings.maxWidth = Number(dom.maxWidthSelect.value) || 0;
    saveSettings();
  });

  dom.alwaysNewTabCheck.addEventListener('change', () => {
    state.settings.alwaysNewTab = dom.alwaysNewTabCheck.checked;
    saveSettings();
  });

  dom.includePageContextCheck.addEventListener('change', () => {
    state.settings.includePageContext = dom.includePageContextCheck.checked;
    saveSettings();
  });

  dom.btnSavePrompt.addEventListener('click', async () => {
    const text = dom.promptInput.value.trim();
    if (!text) {
      showToast('Enter a prompt first to save it as a preset.');
      return;
    }
    if (DEFAULT_PROMPTS.includes(text) || customPrompts.includes(text)) {
      showToast('This prompt preset already exists.');
      return;
    }
    customPrompts.push(text);
    await chrome.storage.sync.set({ [CUSTOM_PROMPTS_KEY]: customPrompts });
    renderPromptChips();
    showToast('Saved custom prompt preset');
  });

  dom.btnCopyPrompt.addEventListener('click', async () => {
    const text = buildFinalPrompt();
    if (!text) return;
    await navigator.clipboard.writeText(text);
    showToast('Prompt copied to Clipboard');
  });

  dom.btnClearPrompt.addEventListener('click', () => {
    dom.promptInput.value = '';
  });

  renderPromptChips();
  renderCalloutMentionBar();
}
