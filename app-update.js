(() => {
  const BUILD_VERSION = '20261228-associate-directory-v1';
  const VERSION_KEY = 'steadyhands-app-build';

  async function registerFreshWorker() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      const registration = await navigator.serviceWorker.register('sw.js', {
        scope: './',
        updateViaCache: 'none'
      });
      await registration.update().catch(() => {});
      return registration;
    } catch (error) {
      console.warn('App update service unavailable:', error);
      return null;
    }
  }

  async function clearOldAppCaches() {
    if (!('caches' in window)) return;
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map(key => caches.delete(key)));
    } catch {}
  }


  function showUpdatePopup(registration) {
    if (document.querySelector('#appUpdatePopup')) return;


    const popup = document.createElement('div');
    popup.id = 'appUpdatePopup';
    popup.className = 'app-update-popup';
    popup.innerHTML = `
      <div class="app-update-popup-copy">
        <strong>Update available</strong>
        <span>A newer version is ready.</span>
      </div>
      <button type="button">Update</button>
    `;

    const button = popup.querySelector('button');
    button.addEventListener('click', async () => {
      button.disabled = true;
      button.textContent = 'Updating…';

      try {
        await clearOldAppCaches();

        if (registration?.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
          return;
        }

        if ('serviceWorker' in navigator) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          for (const reg of registrations) {
            await reg.update().catch(() => {});
            reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
          }
        }

        localStorage.setItem(VERSION_KEY, BUILD_VERSION);
        const url = new URL(location.href);
        url.searchParams.set('app_update', Date.now().toString());
        location.replace(url.toString());
      } catch (error) {
        console.error('Unable to update app:', error);
        button.disabled = false;
        button.textContent = 'Update';
      }
    });

    document.body.appendChild(popup);
  }

  function rememberCurrentBuild() {
    try {
      localStorage.setItem(VERSION_KEY, BUILD_VERSION);
    } catch {}
  }

  async function initUpdater() {
    const registration = await registerFreshWorker();

    if (!registration) {
      rememberCurrentBuild();
      return;
    }

    // If a new service worker is already waiting, silent activation may not have
    // been possible because the installed app is still using the old controller.
    if (registration.waiting && navigator.serviceWorker.controller) {
      showUpdatePopup(registration);
      return;
    }

    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;

      worker.addEventListener('statechange', () => {
        if (
          worker.state === 'installed' &&
          navigator.serviceWorker.controller
        ) {
          showUpdatePopup(registration);
        }
      });
    });

    // Normal case: no popup. Fresh files load automatically.
    rememberCurrentBuild();
  }

  let reloading = false;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      rememberCurrentBuild();
      location.reload();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUpdater, { once:true });
  } else {
    initUpdater();
  }
})();
