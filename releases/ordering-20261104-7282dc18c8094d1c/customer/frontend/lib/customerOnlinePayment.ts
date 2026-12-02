import policy from '../../functions/policies/customerOnlinePaymentRelease.json';

export const ONLINE_PAYMENT_UNAVAILABLE_MESSAGE = policy.customerMessage;

// The production supplier hold was removed. Preserve the missing-store guard.
export function isCustomerOnlinePaymentHeld(store: { id?: string; code?: string; storeCode?: string } | null): boolean {
  return !store;
}
