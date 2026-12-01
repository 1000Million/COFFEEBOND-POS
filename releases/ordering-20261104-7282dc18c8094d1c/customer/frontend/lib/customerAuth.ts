import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { AppCheck, getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  Auth,
  ConfirmationResult,
  RecaptchaVerifier,
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
  signInWithPhoneNumber,
  signOut,
} from 'firebase/auth';
import { Functions, connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { firebaseConfig } from './firebase';

const CUSTOMER_APP_NAME = 'coffee-bond-customer-auth';

function customerApp(): FirebaseApp {
  return getApps().some(candidate => candidate.name === CUSTOMER_APP_NAME)
    ? getApp(CUSTOMER_APP_NAME)
    : initializeApp(firebaseConfig, CUSTOMER_APP_NAME);
}

const customerFirebaseApp = customerApp();
let customerAiAppCheck: AppCheck | undefined;

/** Initialize attestation only for an explicit AI send; ordinary ordering and OTP
 * never need this prerequisite. Enforcement is limited to the AI callable. */
export async function ensureCustomerAiAppCheckReady(): Promise<void> {
  if (import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true') return;
  const siteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_RECAPTCHA_ENTERPRISE_SITE_KEY;
  if (typeof window === 'undefined' || import.meta.env.VITE_FIREBASE_APP_CHECK_ENABLED !== 'true' || !siteKey) {
    throw new Error('BOND is unavailable right now. Please continue with the menu.');
  }
  try {
    customerAiAppCheck ||= initializeAppCheck(customerFirebaseApp, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: false,
    });
    await getToken(customerAiAppCheck);
  } catch {
    throw new Error('BOND could not verify this connection. Please try again or continue with the menu.');
  }
}

export const customerAuth: Auth = getAuth(customerFirebaseApp);
export const customerFunctions: Functions = getFunctions(
  customerFirebaseApp,
  import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || 'us-central1',
);

declare global {
  // eslint-disable-next-line no-var
  var __coffeeBondCustomerEmulatorsConnected: boolean | undefined;
}

// The customer app is a separate Firebase app from the staff one, so it needs its own
// emulator wiring. Same opt-in flag; production builds leave this untouched.
if (
  import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true'
  && typeof window !== 'undefined'
  && !globalThis.__coffeeBondCustomerEmulatorsConnected
) {
  connectAuthEmulator(customerAuth, import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL || 'http://127.0.0.1:9099', {
    disableWarnings: true,
  });
  connectFunctionsEmulator(
    customerFunctions,
    import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_HOST || '127.0.0.1',
    Number(import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT || 5001),
  );
  globalThis.__coffeeBondCustomerEmulatorsConnected = true;
}

export const customerAuthPersistenceReady = setPersistence(customerAuth, browserLocalPersistence);

export type CustomerProfile = {
  customerUid: string;
  normalisedPhone: string;
  displayName: string;
  defaultOrderType: 'PICKUP' | 'DINE_IN';
};

export type CustomerProfileUpdate = {
  displayName: string;
  defaultOrderType: 'PICKUP' | 'DINE_IN';
};

export const resolveCustomerProfile = httpsCallable<
  { displayName?: string; defaultOrderType?: 'PICKUP' | 'DINE_IN' },
  CustomerProfile
>(customerFunctions, 'resolveCustomerProfile');

export const updateCustomerProfile = httpsCallable<CustomerProfileUpdate, CustomerProfile>(
  customerFunctions,
  'updateCustomerProfile',
);

export async function waitForCustomerAuthRestoration() {
  await customerAuthPersistenceReady;
  await customerAuth.authStateReady();
  return customerAuth.currentUser;
}

export async function restoreCustomerProfile(): Promise<CustomerProfile | null> {
  const user = await waitForCustomerAuthRestoration();
  if (!user) return null;
  try {
    const result = await resolveCustomerProfile({});
    return result.data;
  } catch {
    if (!user.phoneNumber) return null;
    return {
      customerUid: user.uid,
      normalisedPhone: user.phoneNumber,
      displayName: user.displayName || '',
      defaultOrderType: 'PICKUP',
    };
  }
}

export function normalizedIndianE164(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  const national = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9][0-9]{9}$/.test(national) ? `+91${national}` : null;
}

export async function sendCustomerOtp(
  mobile: string,
  container: HTMLElement,
): Promise<{ confirmation: ConfirmationResult; verifier: RecaptchaVerifier }> {
  await customerAuthPersistenceReady;
  const phoneNumber = normalizedIndianE164(mobile);
  if (!phoneNumber) throw new Error('Enter a valid 10-digit Indian mobile number.');
  const verifier = new RecaptchaVerifier(customerAuth, container, {
    size: 'invisible',
  });
  try {
    const confirmation = await signInWithPhoneNumber(customerAuth, phoneNumber, verifier);
    return { confirmation, verifier };
  } catch (error) {
    verifier.clear();
    const code = String((error as { code?: string })?.code || '');
    if (code.includes('too-many-requests')) {
      throw new Error('Too many OTP requests. Please wait before trying again.');
    }
    if (code.includes('invalid-phone-number')) {
      throw new Error('Enter a valid 10-digit Indian mobile number.');
    }
    throw new Error('We could not send the SMS code. Please try again.');
  }
}

export async function verifyCustomerOtp(
  confirmation: ConfirmationResult,
  code: string,
): Promise<CustomerProfile> {
  await customerAuthPersistenceReady;
  if (!/^[0-9]{6}$/.test(code)) throw new Error('Enter the 6-digit SMS code.');
  await confirmation.confirm(code);
  const result = await resolveCustomerProfile({});
  return result.data;
}

export async function invalidateCustomerVerification(): Promise<void> {
  if (customerAuth.currentUser) await signOut(customerAuth);
}

export async function signOutCustomer(): Promise<void> {
  await invalidateCustomerVerification();
}

export function customerPhoneFromAuth(): string {
  return customerAuth.currentUser?.phoneNumber || '';
}
