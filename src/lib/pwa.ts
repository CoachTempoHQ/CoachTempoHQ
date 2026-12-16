import { registerSW } from 'virtual:pwa-register';
import { isNativePlatform } from './nativePlatform';

let updateSwFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

export function initPwaServiceWorker(): void {
  if (isNativePlatform() || typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  updateSwFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('cdh:sw-update-available'));
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        setInterval(() => {
          void registration.update();
        }, 60 * 60 * 1000);
      }
    },
  });
}

export async function applyServiceWorkerUpdate(): Promise<void> {
  if (typeof window === 'undefined') return;

  let reloaded = false;
  const doReload = () => {
    if (!reloaded) {
      reloaded = true;
      window.location.reload();
    }
  };

  navigator.serviceWorker?.addEventListener('controllerchange', doReload, { once: true });

  if (updateSwFn) {
    await updateSwFn(true).catch(() => {});
  }

  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (reg?.waiting) {
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  setTimeout(doReload, 400);
}
