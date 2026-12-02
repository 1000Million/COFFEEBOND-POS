import { httpsCallable } from 'firebase/functions';
import { customerFunctions, ensureCustomerAiAppCheckReady } from './customerAuth';
import { bondAiSafeRequest, type BondAiRequest, type BondAiResponse } from './customerBondAi';

const sendCallable = httpsCallable<BondAiRequest, BondAiResponse>(
  customerFunctions,
  'orderWithBondAi',
  { timeout: 25_000 },
);

/** The only browser-to-backend BOND transport; no provider credential reaches the client. */
export async function sendBondAiMessage(input: BondAiRequest, signal?: AbortSignal): Promise<BondAiResponse> {
  const safeInput = bondAiSafeRequest(input);
  let expired = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const stopped = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      expired = true;
      reject(new Error('BOND took too long to reply. Please try again or continue with the menu.'));
    }, 25_000);
    onAbort = () => { expired = true; reject(new Error('Request cancelled. Your basket is unchanged.')); };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, {once: true});
  });
  try {
    return await Promise.race([stopped, (async () => {
      await ensureCustomerAiAppCheckReady();
      if (expired || signal?.aborted) throw new Error('Request cancelled. Your basket is unchanged.');
      return (await sendCallable(safeInput)).data;
    })()]);
  } finally {
    if (timeout) clearTimeout(timeout);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
  }
}
