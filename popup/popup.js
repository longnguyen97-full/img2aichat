const btnVisible = document.getElementById('btn-visible');
const btnFullpage = document.getElementById('btn-fullpage');
const statusBox = document.getElementById('status-box');
const errorBox = document.getElementById('error-box');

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
    showError(response?.error || 'Không thể chụp màn hình trang này.');
  } catch (err) {
    showError(err?.message || 'Đã xảy ra lỗi khi gửi lệnh chụp.');
  } finally {
    setBusy(false);
  }
}

btnVisible.addEventListener('click', () => {
  triggerCapture('CAPTURE_VISIBLE', 'Đang chụp vùng hiển thị...');
});

btnFullpage.addEventListener('click', () => {
  triggerCapture('CAPTURE_FULLPAGE', 'Đang cuộn và chụp trang...');
});
