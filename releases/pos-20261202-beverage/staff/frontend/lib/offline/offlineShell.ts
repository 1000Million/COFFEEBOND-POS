// Ask the controlling worker. A waiting worker may have cached a different POS.
let lastCheck: { worker: ServiceWorker; entry: string; until: number; result: Promise<boolean> } | undefined;

export async function offlineShellReady(): Promise<boolean> {
  const worker = navigator.serviceWorker?.controller;
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  if (!worker || !script) return false;
  const url = new URL(script.src);
  if (url.origin !== location.origin || !/^\/assets\/index-[\w-]+\.js$/.test(url.pathname)) return false;

  const entry = url.pathname;
  if (lastCheck?.worker === worker && lastCheck.entry === entry && performance.now() < lastCheck.until) {
    return lastCheck.result;
  }
  const result = new Promise<boolean>(resolve => {
    const channel = new MessageChannel();
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(ready && navigator.serviceWorker.controller === worker);
    };
    const timer = setTimeout(() => finish(false), 1800);
    channel.port1.onmessage = event => finish(event.data?.ready === true && event.data?.entry === entry);
    channel.port1.onmessageerror = () => finish(false);
    try {
      worker.postMessage({ type: 'CHECK_OFFLINE_SHELL', entry }, [channel.port2]);
    } catch {
      channel.port2.close();
      finish(false);
    }
  });
  lastCheck = { worker, entry, result, until: performance.now() + 10000 };
  return result;
}
