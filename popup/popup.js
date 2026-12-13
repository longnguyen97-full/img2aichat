const btnVisible = document.getElementById('btn-visible');
const btnArea = document.getElementById('btn-area');
const btnFullpage = document.getElementById('btn-fullpage');
const btnShortcuts = document.getElementById('btn-shortcuts');
const statusBox = document.getElementById('status-box');
const errorBox = document.getElementById('error-box');
const extVersionEl = document.getElementById('ext-version');

if (extVersionEl && chrome?.runtime?.getManifest) {
  extVersionEl.textContent = `v${chrome.runtime.getManifest().version}`;
}

function setBusy(busy, message = '') {
  btnVisible.disabled = busy;
  btnArea.disabled = busy;
  btnFullpage.disabled = busy;
  if (busy && message) {
    statusBox.textContent = message;
    statusBox.classList.remove('hidden');
  } else {
    statusBox.classList.add('hidden');
    statusBox.textContent = '';
  }
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.classList.add('hidden');
  errorBox.textContent = '';
}

async function triggerCapture(type, loadingMessage) {
  clearError();
  setBusy(true, loadingMessage);
  try {
    const response = await chrome.runtime.sendMessage({ type });
    if (response?.ok) {
      window.close();
      return;
    }
    showError(response?.error || 'Unable to capture this page.');
  } catch (err) {
    showError(err?.message || 'Failed to send capture command.');
  } finally {
    setBusy(false);
  }
}

btnVisible.addEventListener('click', () => {
  triggerCapture('CAPTURE_VISIBLE', 'Capturing visible area...');
});

btnArea.addEventListener('click', () => {
  triggerCapture('CAPTURE_AREA', 'Select an area on the page...');
});

btnFullpage.addEventListener('click', () => {
  triggerCapture('CAPTURE_FULLPAGE', 'Scrolling and capturing page...');
});

async function loadShortcuts() {
  if (!chrome?.commands?.getAll) return;
  try {
    const commands = await chrome.commands.getAll();
    const map = new Map(commands.map((cmd) => [cmd.name, cmd.shortcut]));
    document.querySelectorAll('.shortcut[data-command]').forEach((el) => {
      const shortcut = map.get(el.dataset.command) || '';
      if (shortcut) {
        el.textContent = shortcut;
        el.classList.remove('unset');
        el.removeAttribute('title');
      } else {
        el.textContent = 'Not set';
        el.classList.add('unset');
        el.title = 'Not assigned (may conflict with another shortcut). Click Customize shortcuts to set one.';
      }
    });
  } catch (err) {
    console.warn('Failed to load extension shortcuts:', err);
  }
}

loadShortcuts();

if (btnShortcuts) {
  btnShortcuts.addEventListener('click', async () => {
    try {
      await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
      window.close();
    } catch (err) {
      showError(err?.message || 'Unable to open Chrome shortcuts page.');
    }
  });
}
