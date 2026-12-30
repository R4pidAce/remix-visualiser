// "Install app": uses the browser's own install prompt where there is one (Android, Chrome, Edge), and
// explains the steps where there isn't (iPhone and iPad).
export function setupInstall({ button, help }) {
  navigator.serviceWorker?.register('sw.js').catch(() => {});

  // Ask the browser not to clear the saved playlist to free up space.
  const keepSongs = () => navigator.storage?.persist?.().catch(() => {});
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) {
    keepSongs();
    return;
  }

  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let prompt = null;
  button.hidden = !apple;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    prompt = event;
    button.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    button.hidden = true;
    keepSongs();
  });
  button.addEventListener('click', async () => {
    if (!prompt) {
      help.showModal();
      return;
    }
    const asked = prompt;
    prompt = null; // each prompt can only be used once
    button.hidden = true;
    await asked.prompt();
  });
}
