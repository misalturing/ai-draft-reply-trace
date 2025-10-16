function saveOptions() {
  const apiKey = document.getElementById('apiKey').value;
  chrome.storage.local.set({ apiKey }, () => {
    const status = document.getElementById('status');
    status.textContent = 'Options saved.';
    setTimeout(() => {
      status.textContent = '';
    }, 1000);
  });
}

function restoreOptions() {
  chrome.storage.local.get({ apiKey: '' }, (items) => {
    document.getElementById('apiKey').value = items.apiKey;
  });
}

document.addEventListener('DOMContentLoaded', restoreOptions);
document.getElementById('save').addEventListener('click', saveOptions);