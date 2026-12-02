import { useSyncExternalStore } from 'react';

// Presentation only: a viewport change never replaces the cart or checkout state.
const PHONE_QUERY = '(max-width: 767px)';
const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export function usePhoneViewport(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}
