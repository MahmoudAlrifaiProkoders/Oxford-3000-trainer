export interface PwaUpdateHandle {
  applyUpdate: () => void;
}

/**
 * Registers the Service Worker in production builds and listens for new versions.
 * When an update is downloaded and waiting, calls `onUpdateAvailable` with a
 * safe `applyUpdate()` trigger that never touches IndexedDB progress data.
 */
export function registerServiceWorker(
  onUpdateAvailable: (handle: PwaUpdateHandle) => void
): void {
  if (!import.meta.env.PROD || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((registration) => {
        const notify = (worker: ServiceWorker | null) => {
          if (!worker) return;
          onUpdateAvailable({
            applyUpdate: () => {
              worker.postMessage({ type: 'SKIP_WAITING' });
            },
          });
        };

        // Already waiting from an earlier visit
        if (registration.waiting) {
          notify(registration.waiting);
        }

        // Newly found update finishing installation
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notify(installing);
            }
          });
        });

        // Periodically check for updates in the background
        window.setInterval(() => {
          void registration.update();
        }, 60 * 60 * 1000);
      })
      .catch(() => {
        // Offline or unsupported context; app continues working normally
      });
  });
}
