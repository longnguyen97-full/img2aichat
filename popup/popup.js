const btnVisible = document.getElementById('btn-visible');
const btnFullpage = document.getElementById('btn-fullpage');
const statusBox = document.getElementById('status-box');
const errorBox = document.getElementById('error-box');
const extVersionEl = document.getElementById('ext-version');

if (extVersionEl && chrome?.runtime?.getManifest) {
  extVersionEl.textContent = `v${chrome.runtime.getManifest().version}`;
}

function setBusy(busy, message = '') {
  btnVisible.disabled = busy;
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

btnFullpage.addEventListener('click', () => {
  triggerCapture('CAPTURE_FULLPAGE', 'Scrolling and capturing page...');
});
