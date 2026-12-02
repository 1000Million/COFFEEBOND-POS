import {updatesAreSafe} from './connectivity';
export const PWA_UPDATE_AVAILABLE_EVENT = 'coffee-bond:pwa-update-available';

let refreshRequested = false;

function announceWaitingWorker(registration: ServiceWorkerRegistration): void {
  if (!registration.waiting) return;
  window.dispatchEvent(new CustomEvent(PWA_UPDATE_AVAILABLE_EVENT, {
    detail: { registration },
  }));
}
export function activateWaitingServiceWorker(registration: ServiceWorkerRegistration): void {
  if (!registration.waiting || !updatesAreSafe()) return;
  refreshRequested = true;
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
}

export async function registerCoffeeBondServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  if (!(import.meta.env.PROD || import.meta.env.VITE_ENABLE_PWA_DEV === 'true')) return null;

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  announceWaitingWorker(registration);
  navigator.serviceWorker.addEventListener('message',event=>{
    if(event.data?.type==='UPDATE_SAFETY_QUERY')event.source?.postMessage({type:'UPDATE_SAFETY_REPLY',id:event.data.id,safe:updatesAreSafe()});
  });

  registration.addEventListener('updatefound', () => {
    const installingWorker = registration.installing;
    if (!installingWorker) return;
    installingWorker.addEventListener('statechange', () => {
      if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
        announceWaitingWorker(registration);
      }
    });
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!refreshRequested || !updatesAreSafe()) { refreshRequested=false; return; }
    refreshRequested = false;
    window.location.reload();
  });

  const checkForUpdate = () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return;
    void registration.update().catch((error: unknown) => {
      // Wi-Fi can stay connected while the origin is unreachable. Keep the current
      // worker active and let the next visibility or interval check retry.
      if (error instanceof Error && (error.name === 'NetworkError' || error.name === 'AbortError'
        || /HTTP response code \(5\d\d\)|network error|failed to fetch|ERR_INTERNET_DISCONNECTED/i.test(error.message))) return;
      console.warn('Coffee Bond service worker update check failed.', error);
    });
  };
  document.addEventListener('visibilitychange', checkForUpdate);
  window.setInterval(checkForUpdate, 60 * 60 * 1000);

  return registration;
}
