import { gstSourceStore, effectiveStoreGstRate, storeGstTreatment, type GstTreatment } from '../../lib/storeGstTreatment';
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  CakeSlice,
  ChevronRight,
  CheckCircle2,
  ChevronDown,
  Coffee,
  Copy,
  CupSoda,
  Leaf,
  MapPin,
  Minus,
  Navigation,
  Pencil,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import CustomerProductCustomizationSheet from '../../components/customer/CustomerProductCustomizationSheet';
import CustomerBasketItemCard from '../../components/customer/CustomerBasketItemCard';
import CustomerBasketEmptyState from '../../components/customer/CustomerBasketEmptyState';
import CustomerPickupSummary from '../../components/customer/CustomerPickupSummary';
import CustomerCheckoutTotalsPanel from '../../components/customer/CustomerCheckoutTotalsPanel';
import CustomerCouponSection from '../../components/customer/CustomerCouponSection';
import CustomerPaymentSelector from '../../components/customer/CustomerPaymentSelector';
import { isCustomerOnlinePaymentHeld, ONLINE_PAYMENT_UNAVAILABLE_MESSAGE } from '../../lib/customerOnlinePayment';
import CustomerCheckoutNotice from '../../components/customer/CustomerCheckoutNotice';
import CustomerCheckoutActionBar from '../../components/customer/CustomerCheckoutActionBar';
import CustomerHeader from '../../components/customer/CustomerHeader';
import CustomerOtpPanel from '../../components/customer/CustomerOtpPanel';
import { useConnectivity } from '../../contexts/ConnectivityContext';
import {
  activeAddOnGroupsForProduct,
  addOnSelectionKey,
  addOnTaxForLine,
  addOnTotal,
  canonicalAddOnSelections,
  unitPriceWithAddOns,
} from '../../lib/addOns';
import { db } from '../../lib/firebase';
import { CustomerProfile, customerFunctions, restoreCustomerProfile } from '../../lib/customerAuth';
import {
  CheckoutHydrationState,
  CustomerCheckoutDraft,
  CustomerCheckoutDraftInput,
  PersistedCheckoutAddOn,
  checkoutCatalogMarker,
  clearCustomerCheckoutDraft,
  readCustomerCheckoutDraft,
  restoreCustomerCheckoutDraft,
  writeCustomerCheckoutDraft,
} from '../../lib/customerCheckoutPersistence';
import { rememberCustomerOrder } from '../../lib/customerOrderPersistence';
import CustomerMyUsualCard from '../../components/customer/CustomerMyUsualCard';
import CustomerBondAiCard from '../../components/customer/CustomerBondAiCard';
import { bondAiHasCheckoutLock } from '../../lib/customerBondAi';
import { withCommittedCustomerCartItem, withCustomerCartLineQuantity } from '../../lib/customerCartMutations';
import {
  CustomerMyUsual,
  buildMyUsualPayload,
  purgeLegacyDeviceMyUsual,
} from '../../lib/customerMyUsual';
import {
  deleteCustomerMyUsual as deleteCustomerMyUsualRequest,
  getCustomerMyUsual as getCustomerMyUsualRequest,
  saveCustomerMyUsual as saveCustomerMyUsualRequest,
} from '../../lib/customerMyUsualApi';
import { beginCriticalOperation, OFFLINE_ACTION_MESSAGE } from '../../lib/connectivity';
import {
  customerCategoryOrder,
  customerMenuCategory,
  customerStorePresentation,
  isTastingRoomStore,
  requestedCustomerStore,
  trustedDietaryClassification,
} from '../../lib/customerMenuPresentation';
import { CUSTOMER_HOME_PATH, CUSTOMER_MY_ORDERS_PATH, customerStatusPath, customerTrackingUrl, normalizeTrackingPath } from '../../lib/customerRoutes';
import CustomerProductCard from '../../components/customer/CustomerProductCard';
import CustomerStoreCard from '../../components/customer/CustomerStoreCard';
import CustomerBasketBar from '../../components/customer/CustomerBasketBar';
import { maskedPhone } from '../../components/customer/CustomerAccountSheet';
import CustomerCategoryRail from '../../components/customer/CustomerCategoryRail';
import CustomerBottomNav from '../../components/customer/CustomerBottomNav';
import CustomerBondSummaryCard from '../../components/customer/CustomerBondSummaryCard';
import CustomerLiveOrderBanner from '../../components/customer/CustomerLiveOrderBanner';
import CustomerSignedOutStartCard from '../../components/customer/CustomerSignedOutStartCard';
import HorizontalScroller from '../../components/customer/HorizontalScroller';
import {
  BondSummary,
  estimateBondPoints,
  explicitBondDemoKey,
  getCustomerBondSummary,
} from '../../lib/bondLoyalty';
import {
  loadRazorpayCheckout,
  RazorpayCheckoutSuccess,
  RazorpayOrderResponse,
  validateRazorpayOrderResponse,
} from '../../lib/razorpayCheckout';
import {
  deriveCustomerOrderingState,
  prepWindowLabel,
  storeOnlineMessage,
} from '../../lib/customerOrderingState';
import { matchesCustomerSearch } from '../../lib/customerMenuSearch';
import { isGoldenISetupWarningOnly } from '../../lib/publicMenuAvailability';
import {
  CustomerOrderSummary,
  compactCustomerOrderItemSummary,
  customerHomeLiveOrderStatus,
  isLiveCustomerOrderStatus,
  listMyCustomerOrders,
  selectMostRecentCurrentCustomerOrder,
} from '../../lib/customerOrderHistory';
import { publicStatusMessage, publicTrackingDocRef } from '../../lib/publicOrderTracking';
import { selectCustomerHomeSignatures } from '../../lib/customerHomeSignatures';
import { AddOnSelection, OnlineOrderType, PaymentProvider, PublicOrderStatus, PublicOrderTracking, PublicOrderTrackingItem, Store } from '../../types';
import { AddOnGroup, FinishedGood } from '../../types/menu-management';

type CustomerMenuItem = FinishedGood & { id: string };

type CartLine = {
  id: string;
  item: CustomerMenuItem;
  quantity: number;
  addOns: AddOnSelection[];
};

/**
 * Confirmation dialogs owned by My Usual. Nothing here submits an order, creates a
 * payment or opens a checkout session — SIGN_IN reuses the existing customer OTP panel
 * purely to obtain the profile the usual is saved to.
 */
class BondAiBoundary extends React.Component<{children: React.ReactNode; onClose: () => void}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  render() { return this.state.failed ? <div role="status" className="fixed bottom-4 left-4 z-50 rounded-xl bg-white p-4">BOND is unavailable. <button type="button" onClick={this.props.onClose}>Continue with menu</button></div> : this.props.children; }
}
const CustomerBondAiController = lazy(() => import('../../components/customer/CustomerBondAiController'));

type MyUsualDialog =
  | null
  | { type: 'SIGN_IN'; source?: 'JOIN' }
  | { type: 'CONFIRM_PENDING_SAVE' }
  | { type: 'SAVE_NEW' }
  | { type: 'REPLACE_USUAL' }
  | { type: 'REPLACE_BASKET'; lines: CartLine[]; intent: 'ORDER' | 'EDIT' }
  // A usual belongs to the customer, not to a store. When something in it cannot be
  // rebuilt at the CURRENTLY selected store, the customer is told exactly what and
  // offered a different store — never forced back to the store it was saved from.
  | { type: 'UNAVAILABLE'; items: string[]; addOns: { product: string; addOn: string }[] }
  | { type: 'STORE_CLOSED'; message: string }
  | { type: 'DELETE' };

type ConfirmationState = {
  gstTreatmentSnapshot?: GstTreatment;
  discount?: number;
  id: string;
  publicOrderReference: string;
  storeName: string;
  estimatedPrepMinutes?: number;
  storeMessage: string;
  customerName: string;
  orderType: OnlineOrderType;
  tableNumber?: string | null;
  items: PublicOrderTrackingItem[];
  subtotal: number;
  gstTotal: number;
  total: number;
  status: PublicOrderStatus;
  paymentProvider: PaymentProvider;
  paymentStatus: 'NOT_STARTED';
};

type GstConfig = {
  defaultRate: number;
  storeOverrides: Record<string, number>;
};

type ItemAvailability = {
  available: boolean;
  reason: string;
  fromSnapshot?: boolean;
};

type IconComponent = React.ComponentType<{ size?: number; className?: string }>;

type PublicAvailabilityItem = {
  itemCode?: string;
  fgCode?: string;
  available?: boolean;
  publicStatus?: 'AVAILABLE' | 'CURRENTLY_UNAVAILABLE' | 'STORE_DISABLED' | 'SETUP_INCOMPLETE';
  publicMessage?: string;
};

type PublicAvailabilitySnapshot = {
  storeId?: string;
  storeCode?: string;
  storeName?: string;
  updatedAt?: unknown;
  expiresAt?: unknown;
  items?: Record<string, PublicAvailabilityItem>;
  menuItems?: Record<string, CustomerMenuItem>;
  addOnGroups?: Record<string, AddOnGroup>;
};

type SubmissionLock = {
  createdAt?: number;
  clientIdempotencyKey?: string;
  trackingToken?: string;
  status?: 'SENDING' | 'SUBMITTED';
};

type CouponTotals = { couponCode: string; subtotal: number; discount: number; discountPercent?: number; taxableAmount: number; gstTotal: number; grandTotal: number };

type SubmitCustomerOrderRequest = {
  expectedGstRevision?: number;
  couponCode?: string;
  storeCode: string;
  customerName: string;
  customerPhone: string;
  orderType: OnlineOrderType;
  tableNumber?: string | null;
  notes: string;
  items: Array<{
    itemCode: string;
    quantity: number;
    addOns?: Array<{
      groupId: string;
      optionId: string;
      quantity: number;
    }>;
  }>;
  clientIdempotencyKey: string;
  paymentProvider: PaymentProvider;
};

type SubmitCustomerOrderResponse = {
  discount?: number;
  couponCode?: string;
  trackingToken: string;
  publicOrderReference: string;
  storeName: string;
  orderType: OnlineOrderType;
  tableNumber?: string | null;
  items: PublicOrderTrackingItem[];
  subtotal: number;
  gstTotal: number;
  total: number;
  status: PublicOrderStatus;
  paymentProvider: PaymentProvider;
  paymentStatus: 'NOT_STARTED';
  customerStatusMessage: string;
  estimatedPrepMinutes?: number;
  storeMessage: string;
};

const validateCustomerCoupon = httpsCallable<{ expectedGstRevision?: number; storeId: string; storeCode: string; couponCode: string; items: SubmitCustomerOrderRequest['items'] }, CouponTotals>(customerFunctions, 'validateCustomerCoupon');
const createCustomerCheckoutSession = httpsCallable<
  Omit<SubmitCustomerOrderRequest, 'customerPhone' | 'paymentProvider'> & { storeId: string },
  RazorpayOrderResponse & { totals?: CouponTotals }
>(customerFunctions, 'createCustomerCheckoutSession');
const verifyCustomerRazorpayPayment = httpsCallable<
  RazorpayCheckoutSuccess & { sessionId: string },
  {
    onlineOrderId: string;
    trackingToken: string;
    trackingPath: string;
    customerStatusMessage: string;
  }
>(customerFunctions, 'verifyCustomerRazorpayPayment');

const APP_TAX_RATE_KEYS = ['defaultGstRate', 'gstRate', 'taxRate', 'defaultTaxRate', 'defaultGSTPercent', 'gstPercent', 'taxPercent'];
const STORE_TAX_RATE_KEYS = ['gstRate', 'taxRate', 'defaultGstRate', 'defaultTaxRate', 'gstPercent', 'taxPercent'];
const ITEM_TAX_RATE_KEYS = ['taxRate', 'gstRate', 'taxPercent', 'gstPercent'];
/**
 * Stated BEFORE payment, in the sticky action bar.
 *
 * Online payment is captured before the store decides anything: the money moves, the
 * order lands in PAID_PENDING_ACCEPTANCE, and only then does a human accept or reject
 * it. So the two facts that change what the customer is agreeing to — acceptance is
 * still pending, and a refund follows if the store cannot fulfil — have to be on screen
 * at the moment they tap, not on the tracking screen they reach afterwards.
 */
const RAZORPAY_PRE_PAYMENT_CAVEAT =
  'Paying does not confirm your order. The store must still accept it, and if it cannot, a full refund is initiated.';

const MAX_NOTE_LENGTH = 200;
const SUBMISSION_LOCK_TTL_MS = 2 * 60 * 1000;
const DEFAULT_STORE_KEY = 'coffeeBondCustomerDefaultStoreId';
const STORE_CHANGE_CONFIRMATION = 'Changing store will clear your current basket so prices and availability stay correct. Continue?';
const BOND_TABLE_ITEM_CODE = 'TR_BOND_TABLE';

type StoreCoordinate = {
  latitude: number;
  longitude: number;
};

function toNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function pickTaxRate(data: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const rate = toNumber(data[key]);
    if (rate > 0) return rate;
  }
  return 0;
}

function normalizeStoreOverrides(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.entries(value as Record<string, unknown>).reduce<Record<string, number>>((acc, [key, rawRate]) => {
    const rate = toNumber(rawRate);
    if (rate > 0) acc[key] = rate;
    return acc;
  }, {});
}

function storeTaxRate(store: Store | null, gstConfig: GstConfig): number {
  if (!store) return gstConfig.defaultRate;
  const override = gstConfig.storeOverrides[store.id] || gstConfig.storeOverrides[store.code];
  if (override > 0) return override;
  const storeRate = pickTaxRate(store as unknown as Record<string, unknown>, STORE_TAX_RATE_KEYS);
  return storeRate > 0 ? storeRate : gstConfig.defaultRate;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function storeCoordinate(store: Store): StoreCoordinate | null {
  const record = store as Store & Record<string, unknown>;
  const nested = record.location || record.geoPoint || record.coordinates;
  const nestedRecord = nested && typeof nested === 'object' ? nested as Record<string, unknown> : {};
  const latitude = numberOrNull(record.latitude)
    ?? numberOrNull(record.lat)
    ?? numberOrNull(nestedRecord.latitude)
    ?? numberOrNull(nestedRecord.lat);
  const longitude = numberOrNull(record.longitude)
    ?? numberOrNull(record.lng)
    ?? numberOrNull(nestedRecord.longitude)
    ?? numberOrNull(nestedRecord.lng);
  if (latitude === null || longitude === null) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

function distanceKm(a: StoreCoordinate, b: StoreCoordinate): number {
  const earthRadiusKm = 6371;
  const lat1 = a.latitude * Math.PI / 180;
  const lat2 = b.latitude * Math.PI / 180;
  const deltaLat = (b.latitude - a.latitude) * Math.PI / 180;
  const deltaLon = (b.longitude - a.longitude) * Math.PI / 180;
  const sinLat = Math.sin(deltaLat / 2);
  const sinLon = Math.sin(deltaLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * earthRadiusKm * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function closestStoreToPosition(stores: Store[], position: StoreCoordinate): { store: Store; distanceKm: number } | null {
  return stores.reduce<{ store: Store; distanceKm: number } | null>((closest, store) => {
    if (store.excludeFromNearestSelection === true) return closest;
    const coordinate = storeCoordinate(store);
    if (!coordinate) return closest;
    const distance = distanceKm(position, coordinate);
    if (!closest || distance < closest.distanceKm) return { store, distanceKm: distance };
    return closest;
  }, null);
}

function defaultStoreIdFromStorage(stores: Store[]): string {
  try {
    const stored = window.localStorage.getItem(DEFAULT_STORE_KEY);
    if (stored && stores.some(store => store.id === stored)) return stored;
  } catch {
    // Storage is optional for public ordering.
  }
  return '';
}

function itemTaxRate(item: CustomerMenuItem, fallbackRate: number, store?: Store | null): number {
  const itemRate = pickTaxRate(item as unknown as Record<string, unknown>, ITEM_TAX_RATE_KEYS);
  return effectiveStoreGstRate(store, itemRate > 0 ? itemRate : fallbackRate);
}

function cartLineCatalogMarker(
  item: CustomerMenuItem,
  addOns: AddOnSelection[],
  fallbackTaxRate: number,
): string {
  return checkoutCatalogMarker([
    item.code,
    toNumber(item.salePrice),
    itemTaxRate(item, fallbackTaxRate),
    addOns
      .map(addOn => [addOn.groupId, addOn.optionId, addOn.quantity, addOn.unitPrice, addOn.taxRate])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1]))),
  ]);
}

function persistedCheckoutLines(cart: CartLine[], fallbackTaxRate: number) {
  return cart.map(line => ({
    lineId: line.id,
    productId: line.item.id || line.item.code,
    productCode: line.item.code,
    quantity: line.quantity,
    addOns: line.addOns.map(addOn => ({
      groupId: addOn.groupId,
      optionId: addOn.optionId,
      quantity: addOn.quantity,
    })),
    catalogMarker: cartLineCatalogMarker(line.item, line.addOns, fallbackTaxRate),
  }));
}

function isStoreAvailable(item: CustomerMenuItem, storeId: string): boolean {
  return Array.isArray(item.availableStoreIds) && item.availableStoreIds.includes(storeId);
}

function estimatedPrepLabel(store: Store | null): string {
  return prepWindowLabel(store?.estimatedPrepMinutes);
}

function categoryLabel(category: string): string {
  if (category === 'ALL') return 'All';
  if (category === 'Matcha & Tea') return 'Matcha';
  return category;
}

function shortDescription(item: CustomerMenuItem): string {
  if (item.description?.trim()) return item.description.trim();
  const group = customerMenuCategory(item);
  if (group === 'Coffee') return 'Freshly prepared by the Coffee Bond bar.';
  if (group === 'Cold Coffee') return 'Chilled, smooth, and made for pickup.';
  if (group === 'Matcha & Tea') return 'A calm cup for a slower moment.';
  if (group === 'Food' || group === 'Baked by Bond') return 'Made fresh for your order.';
  if (group === 'Desserts') return 'A sweet finish from Coffee Bond.';
  return 'Add it to your pickup basket.';
}

/**
 * Per-line quantity ceiling. Matches MAX_QUANTITY in functions/index.js so the
 * customization sheet can never build a line the order backend would reject.
 */
const CUSTOMER_MAX_LINE_QUANTITY = 20;

/**
 * Authoritative product description, or undefined. Nothing is generated: if the
 * catalogue has no description the sheet simply omits it.
 */
function cleanProductDescription(item: CustomerMenuItem): string | undefined {
  const record = item as CustomerMenuItem & Record<string, unknown>;
  for (const key of ['description', 'shortDescription', 'publicDescription']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function getItemImage(item: CustomerMenuItem): string | null {
  const record = item as CustomerMenuItem & Record<string, unknown>;
  for (const key of ['imageUrl', 'image', 'photoUrl', 'photo', 'thumbnailUrl', 'thumbnail']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function visualMeta(item: CustomerMenuItem, storeCode?: string): {
  label: string;
  gradient: string;
  iconColor: string;
  icon: IconComponent;
} {
  const group = customerMenuCategory(item, storeCode);
  if (group === 'Coffee') {
    return { label: 'Coffee', gradient: 'bg-[#f1dfca]', iconColor: 'text-[#6c4025]', icon: Coffee };
  }
  if (group === 'Cold Coffee') {
    return { label: 'Cold coffee', gradient: 'bg-[#dcece4]', iconColor: 'text-[#2f6b4b]', icon: CupSoda };
  }
  if (group === 'Cold Drinks') {
    return { label: 'Cold drink', gradient: 'bg-[#e5f2ec]', iconColor: 'text-[#2f6b4b]', icon: CupSoda };
  }
  if (group === 'Matcha & Tea') {
    return { label: 'Matcha', gradient: 'bg-[#e3ecd5]', iconColor: 'text-[#4d6b34]', icon: Leaf };
  }
  if (group === 'Desserts') {
    return { label: 'Dessert', gradient: 'bg-[#f3ddd3]', iconColor: 'text-[#8a4a38]', icon: CakeSlice };
  }
  if (group === 'Baked by Bond') {
    return { label: 'Baked by Bond', gradient: 'bg-[#f4e5dc]', iconColor: 'text-[#8a4a38]', icon: CakeSlice };
  }
  if (group === 'Add Ons') {
    return { label: 'Add on', gradient: 'bg-[#eee4da]', iconColor: 'text-[#705748]', icon: Sparkles };
  }
  if (group === 'Flights & Experiences') {
    return { label: 'Tasting flight', gradient: 'bg-[#dcece4]', iconColor: 'text-[#2f6b4b]', icon: CupSoda };
  }
  if (group === 'A Sweet Finish') {
    return { label: 'A sweet finish', gradient: 'bg-[#f3ddd3]', iconColor: 'text-[#8a4a38]', icon: CakeSlice };
  }
  return { label: group === 'Other' ? 'Other' : 'Food', gradient: 'bg-[#f0e0d4]', iconColor: 'text-[#7f5136]', icon: Utensils };
}

function getItemAvailability(item: CustomerMenuItem, storeId: string): ItemAvailability {
  const itemRecord = item as CustomerMenuItem & Record<string, unknown>;
  if (!storeId || !isStoreAvailable(item, storeId)) {
    return { available: false, reason: 'Not available at this store' };
  }
  if (!item.isActive || !item.isSellable || item.isAvailable === false) {
    return { available: false, reason: 'Currently unavailable' };
  }
  if (itemRecord.onlineOrderingEnabled === false || itemRecord.customerOrderingEnabled === false) {
    return { available: false, reason: 'Not available for online ordering' };
  }
  if (toNumber(item.salePrice) <= 0) {
    return { available: false, reason: 'Currently unavailable' };
  }
  if (!['BARISTA', 'KITCHEN', 'BOTH', 'NONE'].includes(item.prepStation)) {
    return { available: false, reason: 'Currently unavailable' };
  }
  const explicitReason = itemRecord.customerUnavailableReason;
  if (typeof explicitReason === 'string' && explicitReason.trim()) {
    return { available: false, reason: explicitReason.trim() };
  }
  return { available: true, reason: '' };
}

function dateFromFirestoreValue(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

function isSnapshotStale(snapshot: PublicAvailabilitySnapshot | null): boolean {
  const expiresAt = dateFromFirestoreValue(snapshot?.expiresAt);
  return !!expiresAt && expiresAt.getTime() < Date.now();
}

function formatMoney(value: number): string {
  return `₹${value.toFixed(2)}`;
}

/** Matches the authoritative customer checkout's paise rounding. */
function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function customerMenuPriceLabel(item: CustomerMenuItem, fallbackTaxRate: number, store?: Store | null): string {
  const salePrice = toNumber(item.salePrice);
  if (item.code !== BOND_TABLE_ITEM_CODE) return formatMoney(salePrice);
  const gst = roundMoney(salePrice * itemTaxRate(item, fallbackTaxRate, store) / 100);
  return `${formatMyUsualPrice(roundMoney(salePrice + gst))} final`;
}

/** Compact Home-hero display only. Checkout keeps its existing two-decimal formatter. */
function formatMyUsualPrice(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `₹${rounded.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function normalizeIndianPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function isValidIndianPhone(value: string): boolean {
  return /^[6-9]\d{9}$/.test(normalizeIndianPhone(value));
}

function cartSignature(
  storeId: string,
  customerPhone: string,
  orderType: OnlineOrderType,
  tableNumber: string,
  paymentProvider: PaymentProvider,
  cart: CartLine[],
): string {
  const cartParts = cart
    .map(line => `${line.item.code}:${line.quantity}:${addOnSelectionKey(line.addOns)}`)
    .sort()
    .join('|');
  return [
    storeId,
    normalizeIndianPhone(customerPhone),
    orderType,
    orderType === 'DINE_IN' ? tableNumber.trim().toUpperCase() : 'PICKUP',
    paymentProvider,
    cartParts,
  ].join('::');
}

function submissionLockKey(signature: string): string {
  return `coffeeBondOnlineOrder:${signature}`;
}

function createClientIdempotencyKey(): string {
  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function customerSubmitErrorMessage(err: unknown): string {
  const error = err as { code?: string; message?: string };
  const code = error?.code || '';
  const message = error?.message || '';
  if (code.includes('invalid-argument') || code.includes('failed-precondition') || code.includes('already-exists')) {
    return message || 'Please review your order details and try again.';
  }
  if (code.includes('unavailable') || code.includes('deadline-exceeded')) {
    return 'The store connection is busy right now. Please try again in a moment.';
  }
  return 'We could not send your order request. Please try again or call the store.';
}

export default function CustomerOrder() {
  const navigate = useNavigate();
  const routerLocation = useLocation();
  const { isOffline, requireOnline } = useConnectivity();
  const [stores, setStores] = useState<Store[]>([]);
  const [items, setItems] = useState<CustomerMenuItem[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [search, setSearch] = useState('');
  /*
   * Whether the SEARCH SURFACE is open, as opposed to whether a query exists. Focusing
   * the field opens it; only Cancel closes it, so scrolling results or tapping a card
   * cannot drop the customer back into the menu mid-search. Presentation only — the
   * filter is still the existing `visibleItems` memo and no query is added.
   */
  const [searchActive, setSearchActive] = useState(false);
  const [category, setCategory] = useState('ALL');
  const [cart, setCartState] = useState<CartLine[]>([]);
  // Synchronous references invalidate proposals even before React's next render.
  const bondCartRef = useRef<CartLine[]>([]);
  const bondEpochRef = useRef(0);
  const [bondAiOpen, setBondAiOpen] = useState(false);
  const setCart = (update: CartLine[] | ((current: CartLine[]) => CartLine[])) => {
    bondEpochRef.current += 1;
    const next = typeof update === 'function' ? update(bondCartRef.current) : update;
    bondCartRef.current = next;
    if (next.length === 0) {
      clearCustomerCheckoutDraft(window.localStorage);
      setCheckoutDraftNotice('');
    }
    setCartState(next);
  };
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderType, setOrderType] = useState<OnlineOrderType>('PICKUP');
  // Customer checkout is online-only, including restored legacy baskets.
  const paymentProvider = 'RAZORPAY' as const;
  const [verifiedCustomer, setVerifiedCustomer] = useState<CustomerProfile | null>(null);
  const [bondSummary, setBondSummary] = useState<BondSummary | null>(null);
  const [bondSummaryLoading, setBondSummaryLoading] = useState(false);
  const [tableNumber, setTableNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [gstConfig, setGstConfig] = useState<GstConfig>({ defaultRate: 0, storeOverrides: {} });
  const [publicAvailability, setPublicAvailability] = useState<PublicAvailabilitySnapshot | null>(null);
  const [pendingAddOnItem, setPendingAddOnItem] = useState<CustomerMenuItem | null>(null);
  const [editingAddOnLine, setEditingAddOnLine] = useState<CartLine | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  /*
   * Which half of the sheet is showing. This is PRESENTATION ONLY: there is still one
   * cart, one totals calculation and one submit handler. The basket answers "what am I
   * buying"; everything that asks how you are paying, who you are and what you want the
   * store to know now waits behind Continue, instead of making a one-item basket 1157 px
   * long.
   */
  const basketScrollRef = useRef<HTMLDivElement | null>(null);
  const desktopBasketRef = useRef<HTMLElement | null>(null);
  const [basketStep, setBasketStep] = useState<'BASKET' | 'CHECKOUT'>('BASKET');
  const basketOpeningStep = useRef<'BASKET' | 'CHECKOUT'>('BASKET');
  const [couponInput, setCouponInput] = useState('');
  const [couponPreview, setCouponPreview] = useState<{ context: string; totals: CouponTotals } | null>(null);
  const [couponChecking, setCouponChecking] = useState(false);
  const [couponError, setCouponError] = useState('');
  const couponRequest = useRef(0);
  /* Checkout disclosures. Presentation only: neither changes what is submitted, and
     the name field opens on its own whenever the value behind it is empty. */
  const [editIdentity, setEditIdentity] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);

  /* Manual opens start with the basket. An explicit handoff after BOND's full
     basket confirmation may open the same secure checkout; it never submits it. */
  useEffect(() => {
    if (basketOpen) {
      setBasketStep(basketOpeningStep.current);
      basketOpeningStep.current = 'BASKET';
    }
  }, [basketOpen]);

  /*
   * The Orders tab shows the same persistent bar as the menu, but the basket and the
   * search field live on THIS screen. Its Basket and Search entries therefore navigate
   * here carrying a one-shot intent in router state, which is consumed once and then
   * cleared from history so a back-navigation cannot re-trigger it.
   *
   * This is routing integration only: it opens the existing basket sheet and focuses
   * the existing search input. No cart, checkout or payment behaviour is involved.
   */
  useEffect(() => {
    const intent = routerLocation.state as { openBasket?: boolean; focusSearch?: boolean } | null;
    if (!intent?.openBasket && !intent?.focusSearch) return;
    if (intent.openBasket) setBasketOpen(true);
    if (intent.focusSearch) {
      pendingMenuEntryRef.current = 'SEARCH';
      navigate({
        pathname: routerLocation.pathname,
        search: routerLocation.search,
        hash: '#cb-full-menu',
      }, { replace: true, state: null });
      return;
    }
    navigate({ pathname: routerLocation.pathname, search: routerLocation.search }, { replace: true, state: null });
  }, [routerLocation.state, routerLocation.pathname, routerLocation.search, navigate]);
  const [storeSelectorOpen, setStoreSelectorOpen] = useState(false);

  // Each basket step starts at its heading, including after a long basket.
  useEffect(() => {
    const panel = [basketScrollRef.current, desktopBasketRef.current]
      .find(element => element && element.offsetParent !== null);
    if (!panel) return;
    panel.scrollTo({ top: 0, behavior: 'instant' });
    panel.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }, [basketStep, basketOpen]);

  // The store picker can be opened from the basket or checkout. Keep focus in
  // that top layer and return to its opener when dismissed without switching.
  const storePickerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!storeSelectorOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    const picker = storePickerRef.current;
    picker?.querySelector<HTMLButtonElement>('[aria-label="Close store selector"]')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setStoreSelectorOpen(false);
      }
      if (event.key !== 'Tab' || !picker) return;
      const controls = [...picker.querySelectorAll<HTMLElement>('button:not([disabled]), input, [tabindex="0"]')]
        .filter(element => element.offsetParent !== null);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      if (opener?.isConnected && opener.offsetParent !== null) opener.focus({ preventScroll: true });
    };
  }, [storeSelectorOpen]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null);
  const [storePreferenceMessage, setStorePreferenceMessage] = useState('');
  const [locatingStore, setLocatingStore] = useState(false);
  const [checkoutHydration, setCheckoutHydration] = useState<CheckoutHydrationState>('NOT_STARTED');
  const [loadedMenuStoreId, setLoadedMenuStoreId] = useState('');
  const [checkoutDraftNotice, setCheckoutDraftNotice] = useState('');
  const [paymentNotice, setPaymentNotice] = useState('');
  const [customerAuthRestored, setCustomerAuthRestored] = useState(false);
  const [basketAnnouncement, setBasketAnnouncement] = useState('');
  const [basketBumpKey, setBasketBumpKey] = useState(0);
  const [previewBondSummary, setPreviewBondSummary] = useState<BondSummary | null>(null);
  const [liveOrderSummary, setLiveOrderSummary] = useState<CustomerOrderSummary | null>(null);
  const [liveOrderTracking, setLiveOrderTracking] = useState<PublicOrderTracking | null>(null);
  const requestedDemoKey = explicitBondDemoKey(routerLocation.search);
  const demoRequested = Boolean(requestedDemoKey);
  const displayedBondSummary = demoRequested ? previewBondSummary : bondSummary;
  const displayedClubActive = displayedBondSummary?.enabled === true
    && displayedBondSummary.currentClubStatus === 'ACTIVE';
  // Owns focus for the existing menu search control; the shell adds no second search.
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fullMenuRef = useRef<HTMLDivElement | null>(null);
  const submittingRef = useRef(false);
  const checkoutPageActiveRef = useRef(true);
  useEffect(() => {
    checkoutPageActiveRef.current = true;
    return () => { checkoutPageActiveRef.current = false; };
  }, []);
  const userStoreChoiceRef = useRef(false);
  const triedAutoLocationRef = useRef(false);
  const initialStoreSearchRef = useRef(routerLocation.search);
  const pendingCheckoutDraftRef = useRef<CustomerCheckoutDraft | null>(null);
  const hydrationAppliedRef = useRef(false);
  const pendingMenuEntryRef = useRef<'SEARCH' | 'BAKED_BY_BOND' | null>(null);
  const pendingFullMenuScrollRef = useRef(false);
  const menuRouteActive = routerLocation.hash === '#cb-full-menu';

  /* Home and Menu share this one existing screen. Bite 3 uses the existing menu hash as
     a composition boundary: Home stays personal and compact, while Menu keeps the
     existing category/search/product tree. No menu, basket or checkout state is
     duplicated. */
  useEffect(() => {
    if (routerLocation.hash === '#cb-home') {
      pendingFullMenuScrollRef.current = false;
      setSearchActive(false);
      setSearch('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return undefined;
    }
    if (routerLocation.hash !== '#cb-full-menu') return undefined;

    const pendingEntry = pendingMenuEntryRef.current;
    pendingMenuEntryRef.current = null;
    if (pendingEntry === 'SEARCH') {
      pendingFullMenuScrollRef.current = false;
      setCategory('ALL');
      setSearch('');
      setSearchActive(true);
      const frame = window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
        searchInputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (pendingEntry === 'BAKED_BY_BOND') {
      pendingFullMenuScrollRef.current = false;
      setSearchActive(false);
      setSearch('');
      setCategory('Baked by Bond');
      const frame = window.requestAnimationFrame(() => {
        searchInputRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
      return () => window.cancelAnimationFrame(frame);
    }

    setSearchActive(false);
    setSearch('');
    setCategory('ALL');
    pendingFullMenuScrollRef.current = true;
    return undefined;
  }, [routerLocation.hash]);

  useEffect(() => {
    if (
      !menuRouteActive
      || !pendingFullMenuScrollRef.current
      || loading
      || category !== 'ALL'
      || searchActive
      || search
      || !fullMenuRef.current
    ) return undefined;
    pendingFullMenuScrollRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      fullMenuRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [menuRouteActive, loading, category, searchActive, search]);

  const alignExistingStoreQuery = (store: Store) => {
    const params = new URLSearchParams(routerLocation.search);
    if (!params.has('store')) return;
    params.set('store', store.code);
    navigate({ pathname: routerLocation.pathname, search: `?${params.toString()}` }, { replace: true, state: null });
  };

  useEffect(() => {
    if (!demoRequested) {
      setPreviewBondSummary(null);
      return undefined;
    }
    let active = true;
    void import('@bond-preview').then(module => {
      if (active) setPreviewBondSummary(module.bondDemoStateFromSearch(routerLocation.search)?.summary || null);
    });
    return () => { active = false; };
  }, [demoRequested, routerLocation.search]);

  useEffect(() => {
    if (!storePreferenceMessage) return undefined;
    const timeout = window.setTimeout(() => setStorePreferenceMessage(''), 2800);
    return () => window.clearTimeout(timeout);
  }, [storePreferenceMessage]);

  useEffect(() => {
    let active = true;
    restoreCustomerProfile().then(profile => {
      if (!active || !profile) return;
      setVerifiedCustomer(profile);
      setCustomerPhone(profile.normalisedPhone.replace('+91', ''));
      setCustomerName(current => current.trim() ? current : profile.displayName);
    }).catch(() => {
      // The OTP panel remains available when a previous customer session cannot be restored.
    }).finally(() => {
      if (active) setCustomerAuthRestored(true);
    });
    return () => {
      active = false;
    };
  }, []);

  /* Bite 4 reuses the authenticated history read already owned by My Orders. It is
     intentionally silent while auth is restoring, signed out or offline: Home reserves
     no placeholder space for an order it cannot prove exists. */
  useEffect(() => {
    if (
      !customerAuthRestored
      || !verifiedCustomer?.customerUid
      || demoRequested
      || isOffline
    ) {
      setLiveOrderSummary(null);
      return undefined;
    }

    let active = true;
    // Never carry one authenticated customer's order summary across an account change
    // while the next customer's UID-bound history request is in flight.
    setLiveOrderSummary(null);
    listMyCustomerOrders()
      .then(orders => {
        if (active) setLiveOrderSummary(selectMostRecentCurrentCustomerOrder(orders));
      })
      .catch(() => {
        // A Home enhancement must not turn a safe order-history read failure into a
        // broken ordering screen. My Orders remains the explicit retry surface.
        if (active) setLiveOrderSummary(null);
      });

    return () => { active = false; };
  }, [
    customerAuthRestored,
    verifiedCustomer?.customerUid,
    demoRequested,
    isOffline,
    confirmation?.id,
  ]);

  /* The same public tracking document used by My Orders and Track Order supplies live
     status and customer-safe line names. A terminal update removes the banner through
     the canonical status filter below; no status is mutated here. */
  useEffect(() => {
    if (!liveOrderSummary?.trackingToken) {
      setLiveOrderTracking(null);
      return undefined;
    }
    setLiveOrderTracking(null);
    return onSnapshot(
      publicTrackingDocRef(liveOrderSummary.trackingToken),
      snapshot => {
        setLiveOrderTracking(
          snapshot.exists()
            ? ({ id: snapshot.id, ...snapshot.data() } as PublicOrderTracking)
            : null,
        );
      },
      () => {
        // The authenticated history summary remains an authoritative fallback.
        setLiveOrderTracking(null);
      },
    );
  }, [liveOrderSummary?.trackingToken]);

  useEffect(() => {
    let active = true;
    if (demoRequested) {
      setBondSummary(null);
      setBondSummaryLoading(false);
      return () => { active = false; };
    }
    if (!verifiedCustomer?.customerUid || isOffline) {
      setBondSummary(null);
      setBondSummaryLoading(false);
      return () => { active = false; };
    }
    setBondSummaryLoading(true);
    getCustomerBondSummary()
      .then(summary => { if (active) setBondSummary(summary); })
      .catch(() => { if (active) setBondSummary(null); })
      .finally(() => { if (active) setBondSummaryLoading(false); });
    return () => { active = false; };
  }, [verifiedCustomer?.customerUid, isOffline, demoRequested]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [storeSnap, gstSnap] = await Promise.all([
          getDocs(query(collection(db, 'stores'), where('isActive', '==', true))),
          getDoc(doc(db, 'appSettings', 'gstConfig')),
        ]);

        if (!active) return;

        const loadedStores = storeSnap.docs.map(storeDoc => ({ id: storeDoc.id, ...storeDoc.data() } as Store))
          .sort((a, b) => a.name.localeCompare(b.name));
        const gstData = gstSnap.exists() ? gstSnap.data() as Record<string, unknown> : {};

        const savedStoreId = defaultStoreIdFromStorage(loadedStores);
        const directStore = requestedCustomerStore(loadedStores, initialStoreSearchRef.current);
        const directStoreRequested = new URLSearchParams(initialStoreSearchRef.current).has('store');
        const draftResult = readCustomerCheckoutDraft(window.localStorage);
        const draftStore = draftResult.draft
          ? loadedStores.find(store => store.id === draftResult.draft?.selectedStoreId)
          : null;
        let draftToRestore = draftResult.draft && draftStore ? draftResult.draft : null;
        let acceptedDirectStore = directStore;

        if (acceptedDirectStore && draftToRestore && draftStore?.id !== acceptedDirectStore.id) {
          const shouldSwitch = window.confirm(STORE_CHANGE_CONFIRMATION);
          if (shouldSwitch) {
            clearCustomerCheckoutDraft(window.localStorage);
            draftToRestore = null;
            setCheckoutDraftNotice('Your saved basket was cleared before switching to the store in this link.');
          } else {
            acceptedDirectStore = null;
            setStorePreferenceMessage(`Kept your basket at ${draftStore?.name || 'its original store'}.`);
          }
        }

        if (acceptedDirectStore) {
          // A valid QR/deep link is explicit customer intent. It wins over saved/default
          // preference and must not be replaced by the asynchronous nearest-store pass.
          userStoreChoiceRef.current = true;
          triedAutoLocationRef.current = true;
        }

        if (draftResult.draft && draftStore) {
          triedAutoLocationRef.current = true;
          if (draftToRestore) {
            pendingCheckoutDraftRef.current = draftToRestore;
            setCheckoutHydration('RESTORING');
          } else {
            pendingCheckoutDraftRef.current = null;
            setCheckoutHydration('RESTORED');
          }
        } else {
          if (draftResult.draft && !draftStore) {
            clearCustomerCheckoutDraft(window.localStorage);
            setCheckoutDraftNotice('Your saved basket used a store that is no longer available, so it was removed.');
          }
          pendingCheckoutDraftRef.current = null;
          setCheckoutHydration('RESTORED');
        }
        const initialStoreId = acceptedDirectStore?.id
          || (draftToRestore ? draftStore?.id : '')
          || savedStoreId
          || loadedStores[0]?.id
          || '';
        setStores(loadedStores);
        setSelectedStoreId(prev => prev || initialStoreId);
        if (acceptedDirectStore) {
          setStorePreferenceMessage(`Selected ${acceptedDirectStore.name} from your link.`);
        } else if (directStoreRequested && !directStore) {
          setStorePreferenceMessage('That store is not available for online ordering. Using another available store.');
        } else if (!draftToRestore && savedStoreId) {
          const savedStore = loadedStores.find(store => store.id === savedStoreId);
          setStorePreferenceMessage(savedStore ? `Using your default store: ${savedStore.name}.` : '');
        }
        setGstConfig({
          defaultRate: pickTaxRate(gstData, APP_TAX_RATE_KEYS),
          storeOverrides: normalizeStoreOverrides(gstData.storeOverrides),
        });
      } catch (err) {
        console.error('Failed to load customer order menu', err);
        if (active) setError('We could not load the ordering menu right now. Please try again shortly.');
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    const loadAvailability = async () => {
      if (!selectedStoreId) {
        setPublicAvailability(null);
        setLoadedMenuStoreId('');
        return;
      }

      setLoadedMenuStoreId('');
      setAvailabilityLoading(true);
      try {
        const selectedStore = stores.find(store => store.id === selectedStoreId);
        if (!selectedStore) {
          setPublicAvailability(null);
          setItems([]);
          return;
        }

        const snap = await getDoc(doc(db, 'publicMenuAvailability', selectedStore.code));
        if (!active) return;
        const snapshot = snap.exists() ? snap.data() as PublicAvailabilitySnapshot : null;
        setPublicAvailability(snapshot);
        const publicItems = Object.values(snapshot?.menuItems || {})
          .map(item => ({ ...item, bom: [], bomVersion: 0, recipeCost: 0, grossMargin: 0, cogsPercent: 0 } as CustomerMenuItem))
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || (a.displayName || a.name).localeCompare(b.displayName || b.name));
        setItems(publicItems);
        setLoadedMenuStoreId(selectedStoreId);
      } catch (err) {
        console.warn('Customer menu availability snapshot is unavailable; the store will confirm availability.', err);
        if (active) setPublicAvailability(null);
        if (active) setItems([]);
      } finally {
        if (active) setAvailabilityLoading(false);
      }
    };

    loadAvailability();
    return () => {
      active = false;
    };
  }, [selectedStoreId, stores]);

  const selectClosestStore = (options: { automatic?: boolean } = {}) => {
    if (locatingStore) return;
    if (stores.length === 0) return;
    const storesWithCoordinates = stores.filter(store => (
      store.excludeFromNearestSelection !== true && storeCoordinate(store)
    ));
    if (storesWithCoordinates.length === 0) {
      if (!options.automatic) setStorePreferenceMessage('Nearest store needs store coordinates first.');
      return;
    }
    if (!navigator.geolocation) {
      if (!options.automatic) setStorePreferenceMessage('Location is not available in this browser.');
      return;
    }

    setLocatingStore(true);
    if (!options.automatic) setStorePreferenceMessage('Finding the nearest Coffee Bond...');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocatingStore(false);
        if (options.automatic && userStoreChoiceRef.current) return;
        const closest = closestStoreToPosition(storesWithCoordinates, {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        if (!closest) {
          setStorePreferenceMessage('Nearest store could not be calculated yet.');
          return;
        }
        if (cart.length > 0 && closest.store.id !== selectedStoreId) {
          setStorePreferenceMessage(`${closest.store.name} is nearest, but your basket is already started.`);
          return;
        }
        if (closest.store.id !== selectedStoreId) {
          clearCustomerCheckoutDraft(window.localStorage);
          setCheckoutDraftNotice('');
        }
        setSelectedStoreId(closest.store.id);
        alignExistingStoreQuery(closest.store);
        setCategory('ALL');
        setSearch('');
        setError(null);
        setStoreSelectorOpen(false);
        setStorePreferenceMessage(`Nearest store selected: ${closest.store.name} (${closest.distanceKm.toFixed(1)} km away).`);
      },
      (geoError) => {
        setLocatingStore(false);
        if (!options.automatic) {
          setStorePreferenceMessage(geoError.code === geoError.PERMISSION_DENIED
            ? 'Location permission was not allowed. You can still choose a store manually.'
            : 'Could not get your location. Please choose a store manually.');
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000 },
    );
  };

  useEffect(() => {
    if (checkoutHydration !== 'RESTORED') return;
    if (stores.length === 0 || triedAutoLocationRef.current) return;
    if (defaultStoreIdFromStorage(stores)) return;
    if (!stores.some(store => store.excludeFromNearestSelection !== true && storeCoordinate(store))) return;
    triedAutoLocationRef.current = true;
    selectClosestStore({ automatic: true });
  }, [checkoutHydration, stores]);

  const selectedStore = useMemo(() => stores.find(store => store.id === selectedStoreId) || null, [stores, selectedStoreId]);
  const onlinePaymentHeld = isCustomerOnlinePaymentHeld(selectedStore);
  const tastingRoomSelected = isTastingRoomStore(selectedStore);
  const selectedStorePresentation = useMemo(() => customerStorePresentation(selectedStore), [selectedStore]);
  const selectedStoreContextLabel = selectedStorePresentation.orderContextLabel
    || (orderType === 'DINE_IN' ? 'Dine-in' : 'Pickup');
  const selectedStoreCustomerName = tastingRoomSelected
    ? selectedStorePresentation.conceptName
    : selectedStore?.name || 'Choose store';
  const homeSelectedStoreCustomerName = customerAuthRestored && !verifiedCustomer && !selectedStore
    ? 'Choose your Bond'
    : selectedStoreCustomerName;
  useEffect(() => {
    if (!selectedStore?.id) return;
    const subscriptions = [...new Set([selectedStore.id, selectedStore.legalAndGstSourceStoreId].filter(Boolean))].map(id => onSnapshot(doc(db, 'stores', id!), snapshot => {
      if (snapshot.exists()) setStores(current => current.map(store => store.id === snapshot.id ? { ...store, ...snapshot.data() } as Store : store));
    }, () => setError('Unable to refresh store GST. Check connectivity before starting a new payment.')));
    return () => subscriptions.forEach(unsubscribe => unsubscribe());
  }, [selectedStore?.id, selectedStore?.legalAndGstSourceStoreId]);
  const selectedGstStore = useMemo(() => gstSourceStore(selectedStore, stores), [selectedStore, stores]);
  const selectedStoreTaxRate = useMemo(() => storeTaxRate(selectedGstStore, gstConfig), [selectedGstStore, gstConfig]);
  const addOnGroups = useMemo(
    () => Object.values(publicAvailability?.addOnGroups || {}),
    [publicAvailability],
  );
  const selectedStoreMessage = tastingRoomSelected && !selectedStore?.onlineOrderingMessage?.trim()
    ? 'Orders are prepared after store confirmation.'
    : storeOnlineMessage(selectedStore);
  const availabilitySnapshotStale = isSnapshotStale(publicAvailability);
  const availabilityNotice = availabilitySnapshotStale
    ? 'Availability will be confirmed by the store.'
    : '';

  const storeItems = useMemo(() => {
    if (!selectedStoreId) return [];
    return items.filter(item => isStoreAvailable(item, selectedStoreId));
  }, [items, selectedStoreId]);

  const itemAvailability = useMemo(() => {
    return storeItems.reduce<Record<string, ItemAvailability>>((acc, item) => {
      const baseAvailability = getItemAvailability(item, selectedStoreId);
      const publicItem = publicAvailability?.items?.[item.code];
      const setupWarningOnly = selectedStore
        && isGoldenISetupWarningOnly(selectedStore, publicItem?.publicStatus);
      if (baseAvailability.available && publicItem?.available === false && !setupWarningOnly) {
        acc[item.code] = {
          available: false,
          reason: publicItem.publicMessage || 'Currently unavailable',
          fromSnapshot: true,
        };
      } else {
        acc[item.code] = baseAvailability;
      }
      return acc;
    }, {});
  }, [storeItems, selectedStore, selectedStoreId, publicAvailability]);

  useEffect(() => {
    const draft = pendingCheckoutDraftRef.current;
    if (
      checkoutHydration !== 'RESTORING'
      || hydrationAppliedRef.current
      || !draft
      || loadedMenuStoreId !== selectedStoreId
      || draft.selectedStoreId !== selectedStoreId
    ) {
      return;
    }

    hydrationAppliedRef.current = true;
    const restored = restoreCustomerCheckoutDraft<CustomerMenuItem, AddOnSelection>(draft, checkoutRestoreOptions());
    applyRestoredDraft(draft, restored);
  }, [
    addOnGroups,
    checkoutHydration,
    itemAvailability,
    loadedMenuStoreId,
    selectedStoreId,
    selectedStoreTaxRate,
    storeItems,
  ]);

  /**
   * One definition of the product/add-on/availability/marker rules, shared by the
   * checkout-draft hydration above and by My Usual revalidation. Forking these would
   * let the two paths disagree about what is orderable.
   */
  function checkoutRestoreOptions() {
    return {
      items: storeItems,
      itemId: (item: CustomerMenuItem) => item.id,
      itemCode: (item: CustomerMenuItem) => item.code,
      isItemAvailable: (item: CustomerMenuItem) => (
        itemAvailability[item.code] || getItemAvailability(item, selectedStoreId)
      ).available,
      restoreAddOns: (item: CustomerMenuItem, savedAddOns: PersistedCheckoutAddOn[]) => {
        const activeGroups = activeAddOnGroupsForProduct(
          item.addOnGroupIds,
          item.addOnOptionIdsByGroup,
          addOnGroups,
        );
        const activeOptions = new Map(activeGroups.map(group => [
          group.id || '',
          new Set(group.options.map(option => option.id)),
        ]));
        const validAddOns = savedAddOns.filter(addOn => activeOptions.get(addOn.groupId)?.has(addOn.optionId));
        try {
          const canonical = canonicalAddOnSelections(
            item.addOnGroupIds,
            item.addOnOptionIdsByGroup,
            addOnGroups,
            validAddOns as AddOnSelection[],
            itemTaxRate(item, selectedStoreTaxRate, selectedGstStore),
          );
          return {
            addOns: canonical,
            removedCount: savedAddOns.length - validAddOns.length,
            lineValid: true,
          };
        } catch {
          return {
            addOns: [],
            removedCount: savedAddOns.length,
            lineValid: false,
          };
        }
      },
      catalogMarker: (item: CustomerMenuItem, currentAddOns: AddOnSelection[]) =>
        cartLineCatalogMarker(item, currentAddOns, selectedStoreTaxRate),
    };
  }

  /** Restores the basket while keeping customer checkout online-only. */
  function applyRestoredDraft(
    draft: CustomerCheckoutDraft,
    restored: { lines: CartLine[]; notices: { code: string; productCode: string }[] },
  ) {
    setCart(restored.lines);
    setOrderType(draft.orderType);
    setCustomerName(draft.customerName);
    setNotes(draft.notes);
    if (draft.orderType !== 'DINE_IN') setTableNumber('');

    const removedItems = restored.notices.filter(notice => notice.code === 'ITEM_REMOVED').length;
    const removedAddOns = restored.notices.filter(notice => notice.code === 'ADD_ON_REMOVED').length;
    const changedPrices = restored.notices.filter(notice => notice.code === 'PRICE_CHANGED').length;
    const messages = [];
    if (restored.lines.length > 0) messages.push('Your basket was restored using current menu prices and availability.');
    if (removedItems > 0) messages.push(`${removedItems} unavailable item${removedItems === 1 ? ' was' : 's were'} removed.`);
    if (removedAddOns > 0) messages.push(`${removedAddOns} unavailable add-on selection${removedAddOns === 1 ? ' was' : 's were'} removed.`);
    if (changedPrices > 0) messages.push(`Current pricing changed for ${changedPrices} saved item${changedPrices === 1 ? '' : 's'}.`);
    setCheckoutDraftNotice(messages.join(' '));

    writeCustomerCheckoutDraft(window.localStorage, {
      selectedStoreId: draft.selectedStoreId,
      paymentProvider,
      orderType: draft.orderType,
      customerName: draft.customerName,
      notes: draft.notes,
      lines: persistedCheckoutLines(restored.lines, selectedStoreTaxRate),
    });
    pendingCheckoutDraftRef.current = null;
    setCheckoutHydration('RESTORED');
  }

  const categories = useMemo(() => {
    const names = new Set(storeItems.map(item => customerMenuCategory(item, selectedStore)));
    return customerCategoryOrder(selectedStore).filter(name => name === 'ALL' || names.has(name));
  }, [storeItems, selectedStore]);

  const openPastryMenu = () => {
    if (!categories.includes('Baked by Bond')) return;
    if (menuRouteActive) {
      setSearch('');
      setSearchActive(false);
      setCategory('Baked by Bond');
      window.requestAnimationFrame(() => {
        searchInputRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
      return;
    }
    pendingMenuEntryRef.current = 'BAKED_BY_BOND';
    navigate({
      pathname: routerLocation.pathname,
      search: routerLocation.search,
      hash: '#cb-full-menu',
    });
  };

  const openHomeSearch = () => {
    if (menuRouteActive) {
      setCategory('ALL');
      setSearch('');
      setSearchActive(true);
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
        searchInputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      return;
    }
    pendingMenuEntryRef.current = 'SEARCH';
    navigate({
      pathname: routerLocation.pathname,
      search: routerLocation.search,
      hash: '#cb-full-menu',
    });
  };

  // --- My Usual (profile-synced) ---------------------------------------------
  // The authenticated Coffee Bond profile is the source of truth. Nothing about a
  // usual is persisted on the device, so signing out or switching accounts leaves
  // nothing behind for the next person to see.
  const [myUsual, setMyUsual] = useState<CustomerMyUsual | null>(null);
  const [myUsualLoading, setMyUsualLoading] = useState(false);
  const [myUsualBusy, setMyUsualBusy] = useState(false);
  const [myUsualNotice, setMyUsualNotice] = useState('');
  const [myUsualDialog, setMyUsualDialog] = useState<MyUsualDialog>(null);
  /** Memory only. A save intent must never outlive the tab or reach storage. */
  const pendingMyUsualSaveRef = useRef(false);
  /**
   * The basket's "Save as My Usual" control. Focus is handed back to it explicitly
   * rather than to whatever `document.activeElement` happened to be — a pointer tap
   * does not always focus the button it activates.
   */
  const saveAsMyUsualButtonRef = useRef<HTMLButtonElement | null>(null);
  /* Target for Account's "My Usual" row: it reveals the existing home card. */
  const myUsualSectionRef = useRef<HTMLDivElement | null>(null);
  const myUsualOpenerRef = useRef<HTMLElement | null>(null);
  /** Read by the basket's Escape handler so only the topmost layer closes. */
  const myUsualDialogOpenRef = useRef(false);
  const myUsualDialogRef = useRef<HTMLDivElement | null>(null);
  /** The uid whose usual is currently on screen; guards late responses. */
  const myUsualUidRef = useRef('');
  const previousMyUsualUidRef = useRef('');
  const myUsualUid = verifiedCustomer?.customerUid || '';

  useEffect(() => {
    // A pre-release build could have left a device-local usual behind. It is not a
    // source of truth any more and must not be shown to whoever signs in next.
    purgeLegacyDeviceMyUsual(typeof window === 'undefined' ? null : window.localStorage);
  }, []);

  /**
   * Stage 4a: the mobile basket is a modal surface, so the page behind it must not
   * scroll and Escape must close it. Desktop renders the basket inline as an aside,
   * where neither applies — hence the viewport guard.
   */
  useEffect(() => {
    if (!basketOpen || typeof window === 'undefined') return undefined;
    const previousOverflow = document.body.style.overflow;
    const mobile = window.matchMedia('(max-width: 1023px)');
    // Follows the breakpoint: resizing up to the desktop layout, where the basket is
    // an inline aside rather than a modal, must release the lock again.
    const applyLock = () => {
      document.body.style.overflow = mobile.matches ? 'hidden' : previousOverflow;
    };
    applyLock();
    mobile.addEventListener('change', applyLock);
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape closes the TOPMOST layer only: while My Usual is raised above the
      // basket, its own handler owns the key and the basket must stay open.
      if (myUsualDialogOpenRef.current) return;
      if (event.key === 'Escape' && mobile.matches) setBasketOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      mobile.removeEventListener('change', applyLock);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [basketOpen]);

  /**
   * My Usual is raised FROM the basket, so it must take focus while the basket stays
   * open and inert beneath it. Focus returns to the control that opened it on close.
   *
   * The body scroll lock is deliberately NOT touched here: the basket effect above
   * already owns it, and a second lock would unlock the page when this dialog closes
   * while the basket is still open.
   */
  useEffect(() => {
    myUsualDialogOpenRef.current = Boolean(myUsualDialog);
    if (!myUsualDialog) return undefined;
    myUsualOpenerRef.current = document.activeElement as HTMLElement | null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMyUsualDialog(null);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    const focusable = myUsualDialogRef.current?.querySelector<HTMLElement>(
      'button:not([disabled]), input, [href], [tabindex]:not([tabindex="-1"])',
    );
    focusable?.focus();
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      myUsualDialogOpenRef.current = false;
      const opener = myUsualOpenerRef.current;
      myUsualOpenerRef.current = null;
      /*
       * basketPanel is rendered twice — the mobile sheet and the desktop aside — so a
       * single ref lands on whichever mounted last, which may be the `display:none`
       * copy. Focusing a hidden element silently does nothing, so prefer a VISIBLE
       * Save control, then the ref, then whatever opened the dialog.
       */
      const isVisible = (el: HTMLElement | null) => Boolean(el && el.offsetParent !== null);
      const visibleSave = [...document.querySelectorAll<HTMLButtonElement>('button[data-cb-save-usual]')]
        .find(isVisible);
      const target = visibleSave
        || (isVisible(saveAsMyUsualButtonRef.current) ? saveAsMyUsualButtonRef.current : null)
        || opener;
      if (target && document.contains(target)) target.focus();
    };
  }, [myUsualDialog]);

  useEffect(() => {
    const previousUid = previousMyUsualUidRef.current;
    previousMyUsualUidRef.current = myUsualUid;
    myUsualUidRef.current = myUsualUid;

    // Sign-out and account switching both land here. Clear the previous customer's
    // usual BEFORE the new profile is fetched, so their data is never on screen for
    // even one frame. The server copy is untouched, and the basket is left alone.
    setMyUsual(null);
    if (previousUid && previousUid !== myUsualUid) {
      setMyUsualDialog(null);
      setMyUsualNotice('');
      pendingMyUsualSaveRef.current = false;
    }

    if (!myUsualUid) {
      setMyUsualLoading(false);
      return undefined;
    }

    let active = true;
    setMyUsualLoading(true);
    getCustomerMyUsualRequest()
      .then(response => {
        // A response that arrives after the account changed belongs to nobody here.
        if (!active || myUsualUidRef.current !== myUsualUid) return;
        setMyUsual(response.myUsual);
      })
      .catch((err: unknown) => {
        if (!active || myUsualUidRef.current !== myUsualUid) return;
        setMyUsualNotice(err instanceof Error ? err.message : 'We could not reach your Coffee Bond profile. Please try again.');
      })
      .finally(() => {
        if (active && myUsualUidRef.current === myUsualUid) setMyUsualLoading(false);
      });
    return () => {
      active = false;
    };
  }, [myUsualUid]);

  /** Live product name where this store sells it, otherwise a readable saved code. */
  const productLabel = (productCode: string) => {
    const item = storeItems.find(candidate => candidate.code === productCode);
    if (item) return item.displayName || item.name;
    return productCode.replace(/[_-]+/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  };

  /** Live add-on option name where this store still offers it, otherwise its code. */
  const addOnOptionLabel = (groupId: string, optionId: string) => {
    const option = addOnGroups
      .find(group => (group.id || '') === groupId)?.options
      .find(candidate => candidate.id === optionId);
    return option?.name || optionId.replace(/[_-]+/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  };

  /**
   * Revalidates the saved usual against the CURRENT menu using the same restore engine
   * as checkout-draft hydration. Nothing here mutates the cart — it is a pure preview.
   *
   * Unlike the checkout draft, ITEM_REMOVED / ADD_ON_REMOVED are hard blockers: a usual
   * must never be silently reduced to a partial order.
   */
  const myUsualPreview = useMemo(() => {
    if (!myUsual) return null;
    if (storeItems.length === 0 || loadedMenuStoreId !== selectedStoreId) return { state: 'LOADING' as const };

    const restored = restoreCustomerCheckoutDraft<CustomerMenuItem, AddOnSelection>({
      schemaVersion: 1,
      updatedAt: 0,
      selectedStoreId,
      paymentProvider,
      orderType: myUsual.orderType,
      customerName: '',
      notes: '',
      lines: myUsual.items,
    } as CustomerCheckoutDraft, checkoutRestoreOptions());

    const removedItems = restored.notices.filter(n => n.code === 'ITEM_REMOVED');
    const removedAddOns = restored.notices.filter(n => n.code === 'ADD_ON_REMOVED');
    const priceChanged = restored.notices.some(n => n.code === 'PRICE_CHANGED');
    const blocked = removedItems.length + removedAddOns.length > 0
      || restored.lines.length !== myUsual.items.length;

    const storeName = selectedStore?.name || 'this store';

    // Name the affected products in the CURRENT store's language. A product missing
    // from this store has no live name, so its saved code is humanised rather than
    // shown raw.
    const unavailableItems = [...new Set(removedItems.map(n => productLabel(n.productCode)))];

    /**
     * The shared restore engine reports which product lost an add-on, not which
     * option. Diffing the saved options against the ones this store still offers
     * names the missing add-on without forking that engine.
     */
    const missingAddOnsFor = (productCode: string) => {
      const savedLine = myUsual.items.find(line => line.productCode === productCode);
      const item = storeItems.find(candidate => candidate.code === productCode);
      const activeOptionIds = new Set(
        item
          ? activeAddOnGroupsForProduct(item.addOnGroupIds, item.addOnOptionIdsByGroup, addOnGroups)
            .flatMap(group => group.options.map(option => option.id))
          : [],
      );
      return (savedLine?.addOns || [])
        .filter(addOn => !activeOptionIds.has(addOn.optionId))
        .map(addOn => addOnOptionLabel(addOn.groupId, addOn.optionId));
    };

    const unavailableAddOns = removedAddOns.map(notice => ({
      product: productLabel(notice.productCode),
      addOn: missingAddOnsFor(notice.productCode).join(', ') || 'a saved add-on',
    }));

    const removedItemCodes = new Set(removedItems.map(n => n.productCode));
    const removedAddOnCodes = new Set(removedAddOns.map(n => n.productCode));

    /**
     * EVERY saved line, in saved order — including the ones this store cannot
     * fulfil. A blocked line is labelled, never dropped: hiding it would imply the
     * customer's usual had been silently reduced.
     */
    const displayLines = myUsual.items.map((saved, index) => {
      const item = storeItems.find(candidate => candidate.code === saved.productCode);
      const itemUnavailable = removedItemCodes.has(saved.productCode) || !item;
      const missingAddOns = removedAddOnCodes.has(saved.productCode)
        ? missingAddOnsFor(saved.productCode)
        : [];
      return {
        key: saved.lineId || `${saved.productCode}-${index}`,
        name: productLabel(saved.productCode),
        quantity: saved.quantity,
        addOnSummary: saved.addOns.map(addOn => addOnOptionLabel(addOn.groupId, addOn.optionId)).join(' · '),
        imageUrl: item ? getItemImage(item) : null,
        isFood: item ? ![
          'Coffee', 'Cold Coffee', 'Cold Drinks', 'Matcha & Tea', 'Flights & Experiences', 'Add Ons', 'Other',
        ].includes(customerMenuCategory(item, selectedStore)) : false,
        unavailableReason: itemUnavailable
          ? `Unavailable at ${storeName}`
          : missingAddOns.length > 0
            ? `${missingAddOns.join(', ')} is unavailable at ${storeName}`
            : undefined,
      };
    });

    return {
      state: 'SAVED' as const,
      lines: restored.lines,
      displayLines,
      // Only meaningful when nothing is blocked: a partial sum must never be shown
      // as the usual's total.
      totals: totalsForLines(restored.lines),
      unavailableItems,
      unavailableAddOns,
      blocked,
      blockerMessage: blocked ? 'Your usual needs a quick update.' : undefined,
      noticeMessage: priceChanged ? 'Price updated since your usual was saved.' : undefined,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myUsual, storeItems, loadedMenuStoreId, selectedStoreId, selectedStore, itemAvailability, addOnGroups, selectedStoreTaxRate, selectedGstStore, paymentProvider]);

  /**
   * Basket entry point. A signed-out customer is sent through the EXISTING customer
   * OTP flow with the basket left exactly as it is; the save intent is held in memory
   * and still requires an explicit confirmation afterwards. No order, payment or
   * checkout session is created on this path.
   */
  const requestSaveMyUsual = () => {
    if (cart.length === 0 || !selectedStoreId) return;
    if (isOffline) {
      setMyUsualNotice('Reconnect to check current prices and availability.');
      return;
    }
    if (!verifiedCustomer) {
      pendingMyUsualSaveRef.current = true;
      setMyUsualDialog({ type: 'SIGN_IN' });
      return;
    }
    setMyUsualDialog(myUsual ? { type: 'REPLACE_USUAL' } : { type: 'SAVE_NEW' });
  };

  /** Verification completed inside the My Usual sheet — never a checkout submission. */
  const handleMyUsualVerified = (profile: CustomerProfile) => {
    const wantsSave = pendingMyUsualSaveRef.current;
    pendingMyUsualSaveRef.current = false;
    setVerifiedCustomer(profile);
    setCustomerPhone(profile.normalisedPhone.replace('+91', ''));
    if (!customerName.trim() && profile.displayName) setCustomerName(profile.displayName);
    // The basket survived verification untouched; saving it still needs a yes.
    setMyUsualDialog(wantsSave && cart.length > 0 && selectedStoreId ? { type: 'CONFIRM_PENDING_SAVE' } : null);
  };

  /**
   * The only permanent save. It writes through the secured profile callable and the UI
   * is updated from the SERVER response, never from the local basket — so a failed
   * request can never look like a success. The basket itself is never modified.
   */
  const confirmSaveMyUsual = async () => {
    if (cart.length === 0 || !selectedStoreId || myUsualBusy) return;
    if (!verifiedCustomer) {
      pendingMyUsualSaveRef.current = true;
      setMyUsualDialog({ type: 'SIGN_IN' });
      return;
    }
    if (isOffline) {
      setMyUsualNotice('Reconnect to check current prices and availability.');
      return;
    }
    const uid = verifiedCustomer.customerUid;
    setMyUsualBusy(true);
    setMyUsualNotice('');
    try {
      const response = await saveCustomerMyUsualRequest(buildMyUsualPayload({
        preferredStoreId: selectedStoreId,
        orderType,
        items: persistedCheckoutLines(cart, selectedStoreTaxRate),
      }));
      if (myUsualUidRef.current !== uid) return;
      setMyUsual(response.myUsual);
      setMyUsualNotice('Saved to your Coffee Bond profile');
      setMyUsualDialog(null);
    } catch (err: unknown) {
      // Previous state is retained and the dialog stays open for a retry.
      if (myUsualUidRef.current !== uid) return;
      setMyUsualNotice(err instanceof Error ? err.message : 'We could not save My Usual. Please try again.');
    } finally {
      if (myUsualUidRef.current === uid) setMyUsualBusy(false);
    }
  };

  /** Loads validated lines into the EXISTING cart and opens the EXISTING basket. */
  const applyMyUsualToBasket = (lines: CartLine[]) => {
    setCart(lines);
    if (myUsual) setOrderType(myUsual.orderType);
    setMyUsualDialog(null);
    setBasketOpen(true);
  };

  const startMyUsualOrder = (intent: 'ORDER' | 'EDIT') => {
    if (!myUsual || myUsualBusy) return;
    if (isOffline) {
      setMyUsualNotice('Reconnect to check current prices and availability.');
      return;
    }
    setMyUsualBusy(true);
    try {
      // The usual belongs to the customer. The store selected RIGHT NOW is
      // authoritative; where it happened to be saved is not consulted at all.
      if (!customerOrderingState.canAcceptOrders) {
        setMyUsualDialog({ type: 'STORE_CLOSED', message: customerOrderingState.message });
        return;
      }
      const preview = myUsualPreview;
      if (!preview || preview.state !== 'SAVED') return;
      if (preview.blockerMessage) {
        setMyUsualDialog({
          type: 'UNAVAILABLE',
          items: preview.unavailableItems,
          addOns: preview.unavailableAddOns,
        });
        return;
      }
      if (cart.length > 0) {
        setMyUsualDialog({ type: 'REPLACE_BASKET', lines: preview.lines, intent });
        return;
      }
      applyMyUsualToBasket(preview.lines);
    } finally {
      setMyUsualBusy(false);
    }
  };

  /**
   * Removes the usual from the profile through the secured callable. The current
   * basket is deliberately untouched, and the card only clears once the server has
   * confirmed the delete.
   */
  const deleteMyUsual = async () => {
    if (!verifiedCustomer || myUsualBusy) return;
    if (isOffline) {
      setMyUsualNotice('Reconnect to check current prices and availability.');
      return;
    }
    const uid = verifiedCustomer.customerUid;
    setMyUsualBusy(true);
    setMyUsualNotice('');
    try {
      await deleteCustomerMyUsualRequest();
      if (myUsualUidRef.current !== uid) return;
      setMyUsual(null);
      setMyUsualDialog(null);
      setMyUsualNotice('My Usual deleted from your Coffee Bond profile.');
    } catch (err: unknown) {
      if (myUsualUidRef.current !== uid) return;
      setMyUsualNotice(err instanceof Error ? err.message : 'We could not delete My Usual. Please try again.');
    } finally {
      if (myUsualUidRef.current === uid) setMyUsualBusy(false);
    }
  };

  /**
   * The menu is one continuous vertical flow grouped by category. Search collapses it
   * to a single flat result list so results stay in the same vertical direction.
   * Grouping reuses the same authoritative category derivation as the rail.
   */
  const isSearching = search.trim().length > 0;
  /* A typed query keeps the surface open even if focus was never registered, e.g. when
     a query survives a re-render. */
  const searchOpen = searchActive || isSearching;
  const menuSections = useMemo(() => {
    if (isSearching) return [];
    return categories
      .filter(name => name !== 'ALL')
      .map(name => ({
        // The category name is already the canonical identifier used by the rail,
        // the section attribute and the spy — one source of truth, no mapping table.
        id: name,
        category: name,
        items: storeItems.filter(item => customerMenuCategory(item, selectedStore) === name),
      }))
      .filter(section => section.items.length > 0);
  }, [categories, storeItems, selectedStore, isSearching]);

  const visibleItems = useMemo(() => {
    return storeItems.filter(item => {
      const matchesCategory = tastingRoomSelected
        ? category === 'ALL' || customerMenuCategory(item, selectedStore) === category
        : category === 'ALL' || customerMenuCategory(item) === category;
      /* UI-3: word-prefix matching over normalised tokens. The previous `includes()`
         over one joined string matched inside words, so "latte" returned "Mediterranean
         Mezze Platter". See frontend/lib/customerMenuSearch.ts. */
      return matchesCategory && matchesCustomerSearch(
        [item.displayName || item.name, item.code, item.description],
        search,
      );
    });
  }, [storeItems, selectedStore, tastingRoomSelected, category, search]);

  const orderableItems = useMemo(() => {
    return storeItems.filter(item => (itemAvailability[item.code] || getItemAvailability(item, selectedStoreId)).available);
  }, [storeItems, itemAvailability, selectedStoreId]);

  /**
   * The vertical rail is a FILTER, not an in-page navigator. Selecting a category only
   * updates `category`, which the existing `visibleItems` memo already filters on — so
   * there is no scroll-spy, no IntersectionObserver, no scroll calculation and no
   * second scroll container. Active state is pure React state.
   */
  const popularItems = useMemo(() => {
    return [...orderableItems]
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || (a.displayName || a.name).localeCompare(b.displayName || b.name))
      .slice(0, 6);
  }, [orderableItems]);
  const signatureItems = useMemo(
    () => selectCustomerHomeSignatures(orderableItems),
    [orderableItems],
  );
  const signatureHomeProducts = useMemo(() => signatureItems.map(item => ({
    code: item.code,
    name: item.displayName || item.name,
    imageUrl: getItemImage(item),
    isFood: !['Coffee', 'Cold Coffee', 'Cold Drinks', 'Matcha & Tea']
      .includes(customerMenuCategory(item, selectedStore)),
  })), [signatureItems, selectedStore]);

  const customerOrderingState = useMemo(() => deriveCustomerOrderingState({
    store: selectedStore,
    availabilitySnapshot: publicAvailability,
    availabilityLoading,
    orderableItemCount: orderableItems.length,
  }), [selectedStore, publicAvailability, availabilityLoading, orderableItems.length]);
  const selectedStoreOnline = customerOrderingState.canAcceptOrders;
  const storesMissingCoordinates = useMemo(() => stores.filter(store => (
    store.excludeFromNearestSelection !== true && !storeCoordinate(store)
  )), [stores]);
  const selectedStoreHasCoordinates = selectedStore ? !!storeCoordinate(selectedStore) : false;

  /**
   * Single money calculation, used by the live basket and by My Usual previews.
   * Declared as a function so it is hoisted: the My Usual preview memo runs earlier in
   * the render and would hit the temporal dead zone with a const arrow.
   */
  function totalsForLines(lines: CartLine[]) {
    const subtotal = roundMoney(lines.reduce((sum, line) => (
      sum + roundMoney(unitPriceWithAddOns(toNumber(line.item.salePrice), line.addOns) * line.quantity)
    ), 0));
    const gstTotal = roundMoney(lines.reduce((sum, line) => {
      const rate = itemTaxRate(line.item, selectedStoreTaxRate, selectedGstStore);
      const baseTax = toNumber(line.item.salePrice) * line.quantity * rate / 100;
      return sum + roundMoney(baseTax + addOnTaxForLine(line.addOns.map(addOn => ({ ...addOn, taxRate: effectiveStoreGstRate(selectedGstStore, addOn.taxRate) })), line.quantity, 0));
    }, 0));
    return {
      subtotal,
      taxableAmount: subtotal,
      gstTotal,
      grandTotal: roundMoney(subtotal + gstTotal),
    };
  }

  const undiscountedTotals = useMemo(
    () => ({ ...totalsForLines(cart), discount: 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cart, selectedStoreTaxRate, selectedGstStore],
  );

  const couponContext = JSON.stringify({ store: selectedStoreId, uid: verifiedCustomer?.customerUid || '', cart, selectedStoreTaxRate, gstTreatment: storeGstTreatment(selectedGstStore) });
  const currentCouponContext = useRef(couponContext);
  currentCouponContext.current = couponContext;
  const activeCoupon = couponPreview?.context === couponContext ? couponPreview.totals : null;
  const totals = activeCoupon || undiscountedTotals;
  const couponNeedsApply = !!couponInput.trim() && !activeCoupon;
  useEffect(() => {
    couponRequest.current++;
    setCouponChecking(false);
    if (!cart.length) { setCouponInput(''); setCouponPreview(null); setCouponError(''); }
  }, [couponContext]);
  const removeCoupon = () => { couponRequest.current++; setCouponInput(''); setCouponPreview(null); setCouponChecking(false); setCouponError(''); };
  const applyCoupon = async () => {
    if (!selectedStore || !cart.length || saving || couponChecking) return;
    if (!verifiedCustomer) { setCouponError('Verify your phone at checkout, then apply your coupon.'); setBasketStep('CHECKOUT'); return; }
    const context = couponContext;
    const requestId = ++couponRequest.current;
    setCouponChecking(true); setCouponError(''); setCouponPreview(null);
    try {
      const response = (await validateCustomerCoupon({ expectedGstRevision: storeGstTreatment(selectedGstStore).revision, storeId: selectedStore.id, storeCode: selectedStore.code, couponCode: couponInput, items: cart.map(line => ({ itemCode: line.item.code, quantity: line.quantity, addOns: line.addOns.map(addOn => ({ groupId: addOn.groupId, optionId: addOn.optionId, quantity: addOn.quantity })) })) })).data;
      if (requestId !== couponRequest.current || context !== currentCouponContext.current) return;
      setCouponPreview({ context, totals: response }); setCouponInput(response.couponCode);
    } catch (error) {
      if (requestId === couponRequest.current && context === currentCouponContext.current) setCouponError(error instanceof Error ? error.message : 'Could not check this coupon. Please try again.');
    } finally { if (requestId === couponRequest.current) setCouponChecking(false); }
  };

  const checkoutDraftInput = useMemo<CustomerCheckoutDraftInput>(() => ({
    selectedStoreId,
    paymentProvider,
    orderType,
    customerName,
    notes,
    lines: persistedCheckoutLines(cart, selectedStoreTaxRate),
  }), [
    cart,
    customerName,
    notes,
    orderType,
    paymentProvider,
    selectedStoreId,
    selectedStoreTaxRate,
  ]);

  useEffect(() => {
    if (
      checkoutHydration !== 'RESTORED'
      || !selectedStoreId
      || cart.length === 0
      || confirmation
    ) {
      return undefined;
    }
    const timeout = window.setTimeout(() => {
      writeCustomerCheckoutDraft(window.localStorage, checkoutDraftInput);
    }, 200);
    return () => window.clearTimeout(timeout);
  }, [cart.length, checkoutDraftInput, checkoutHydration, confirmation, selectedStoreId]);

  const effectiveLiveOrderStatus = liveOrderTracking?.publicStatus ?? liveOrderSummary?.status;
  const homeLiveOrder = liveOrderSummary
    && effectiveLiveOrderStatus
    && isLiveCustomerOrderStatus(effectiveLiveOrderStatus)
    ? {
      status: effectiveLiveOrderStatus,
      statusLabel: customerHomeLiveOrderStatus(effectiveLiveOrderStatus),
      statusMessage: liveOrderTracking?.customerStatusMessage?.trim()
        || publicStatusMessage(effectiveLiveOrderStatus),
      itemSummary: compactCustomerOrderItemSummary(liveOrderTracking?.items || []),
      orderReference: liveOrderTracking?.publicOrderNumber?.trim()
        ? `#${liveOrderTracking.publicOrderNumber.trim().replace(/^#/, '')}`
        : liveOrderSummary.publicOrderReference || null,
      trackPath: customerStatusPath(liveOrderSummary.trackingToken),
    }
    : null;

  const [, setBondStorageRevision] = useState(0);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith('coffeeBondOnlineOrder:')) setBondStorageRevision(value => value + 1);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const bondCheckoutLocked = () => {
    if (!selectedStore || !bondCartRef.current.length) return false;
    const signature = cartSignature(selectedStore.id, normalizeIndianPhone(customerPhone), orderType,
      tableNumber.trim().replace(/\s+/g, ' '), paymentProvider, bondCartRef.current)
      + (activeCoupon ? `:coupon:${activeCoupon.couponCode}` : '');
    return bondAiHasCheckoutLock(window.localStorage, submissionLockKey(signature), SUBMISSION_LOCK_TTL_MS);
  };
  const bondStateRef = useRef({uid: '', store: null as Store | null, menu: publicAvailability, locked: false});
  bondStateRef.current = {uid: verifiedCustomer?.customerUid || '', store: selectedStore || null,
    menu: publicAvailability, locked: saving || basketStep === 'CHECKOUT' || Boolean(confirmation) || bondCheckoutLocked()};
  useEffect(() => {
    setBondAiOpen(false); bondEpochRef.current += 1;
  }, [selectedStoreId, selectedStoreTaxRate, verifiedCustomer?.customerUid, routerLocation.pathname, routerLocation.search, routerLocation.hash]);
  const closeBondAi = () => { bondEpochRef.current += 1; setBondAiOpen(false); };
  const bondUnavailableReason = isOffline ? 'Reconnect to use BOND.'
    : saving || submittingRef.current || basketStep === 'CHECKOUT' || confirmation || bondCheckoutLocked() ? 'Finish or close checkout before using BOND.'
    : !selectedStore ? 'Choose a store first.'
    : checkoutHydration !== 'RESTORED' || availabilityLoading || loadedMenuStoreId !== selectedStoreId || !publicAvailability
      ? 'BOND is waiting for the live menu and saved basket.'
      : !customerOrderingState.canAcceptOrders ? customerOrderingState.message : '';
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  const handleStoreChange = (nextStoreId: string) => {
    if (nextStoreId === selectedStoreId) return;
    if (cart.length > 0) {
      const shouldSwitch = window.confirm(STORE_CHANGE_CONFIRMATION);
      if (!shouldSwitch) return;
    }
    userStoreChoiceRef.current = true;
    clearCustomerCheckoutDraft(window.localStorage);
    setCheckoutDraftNotice('');
    setSelectedStoreId(nextStoreId);
    setCart([]);
    setPendingAddOnItem(null);
    setEditingAddOnLine(null);
    setCategory('ALL');
    setSearch('');
    setBasketOpen(false);
    setError(null);
    setStoreSelectorOpen(false);
    const store = stores.find(item => item.id === nextStoreId);
    if (store) alignExistingStoreQuery(store);
    setStorePreferenceMessage(store ? `Selected ${store.name}.` : '');
  };

  const saveSelectedStoreAsDefault = () => {
    if (!selectedStore) return;
    try {
      window.localStorage.setItem(DEFAULT_STORE_KEY, selectedStore.id);
      setStorePreferenceMessage(`${selectedStore.name} saved as your default store.`);
    } catch {
      setStorePreferenceMessage('Could not save the default store on this device.');
    }
  };

  const handleOrderTypeChange = (nextType: OnlineOrderType) => {
    setOrderType(nextType);
    if (nextType !== 'DINE_IN') setTableNumber('');
  };

  const setLineQuantity = (lineId: string, quantity: number) => {
    setCart(current => {
      const next = withCustomerCartLineQuantity(current, lineId, quantity);
      if (current.length > 0 && next.length === 0) {
        clearCustomerCheckoutDraft(window.localStorage);
        setCheckoutDraftNotice('');
      }
      return next;
    });
  };

  const commitCartItem = (
    item: CustomerMenuItem,
    requestedAddOns: AddOnSelection[],
    editingLineId?: string,
    // Stage 3 added a quantity control to the customization sheet. Defaults to 1 so
    // every pre-existing caller — including the direct-add path — is unchanged.
    requestedQuantity = 1,
  ) => {
    const addQuantity = Math.min(
      CUSTOMER_MAX_LINE_QUANTITY,
      Math.max(1, Math.floor(toNumber(requestedQuantity)) || 1),
    );
    const availability = itemAvailability[item.code] || getItemAvailability(item, selectedStoreId);
    if (!availability.available) {
      setError(`${item.displayName || item.name} is currently unavailable: ${availability.reason}.`);
      return;
    }

    let canonicalAddOns: AddOnSelection[];
    try {
      canonicalAddOns = canonicalAddOnSelections(
        item.addOnGroupIds,
        item.addOnOptionIdsByGroup,
        addOnGroups,
        requestedAddOns,
        itemTaxRate(item, selectedStoreTaxRate, selectedGstStore),
      );
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : 'Selected add-ons are unavailable.');
      return;
    }

    setCart(prev => withCommittedCustomerCartItem(prev, {
      item, addOns: canonicalAddOns, quantity: addQuantity, editingLineId,
      createLineId: createClientIdempotencyKey, maxLineQuantity: CUSTOMER_MAX_LINE_QUANTITY,
    }));
    setBasketAnnouncement(editingLineId
      ? `${item.displayName || item.name} customizations updated.`
      : `${item.displayName || item.name} added to basket.`);
    setBasketBumpKey(current => current + 1);
  };

  const addItem = (item: CustomerMenuItem) => {
    const groups = activeAddOnGroupsForProduct(
      item.addOnGroupIds,
      item.addOnOptionIdsByGroup,
      addOnGroups,
    );
    if (groups.length > 0) {
      setEditingAddOnLine(null);
      setPendingAddOnItem(item);
      return;
    }
    commitCartItem(item, []);
  };

  const editLineAddOns = (line: CartLine) => {
    const groups = activeAddOnGroupsForProduct(
      line.item.addOnGroupIds,
      line.item.addOnOptionIdsByGroup,
      addOnGroups,
    );
    if (groups.length === 0) return;
    setEditingAddOnLine(line);
    setPendingAddOnItem(line.item);
  };

  const submitOrder = async () => {
    if (saving || submittingRef.current) return;
    if (!selectedStore) return setError('Please select a store.');
    if (!customerOrderingState.canAcceptOrders) return setError(customerOrderingState.message);
    if (paymentProvider === 'RAZORPAY' && onlinePaymentHeld) return setError(ONLINE_PAYMENT_UNAVAILABLE_MESSAGE);
    if (cart.length === 0) return setError('Please add at least one item.');
    if (couponChecking || couponNeedsApply) return setError('Apply or remove your coupon before placing the order.');
    const cleanCustomerName = customerName.trim().replace(/\s+/g, ' ');
    const cleanPhone = normalizeIndianPhone(customerPhone);
    const cleanTableNumber = tableNumber.trim().replace(/\s+/g, ' ');
    const cleanNotes = notes.trim().slice(0, MAX_NOTE_LENGTH);
    if (!verifiedCustomer) {
      return setError('Verify your mobile number before placing your order.');
    }
    if (!cleanCustomerName) return setError('Please enter your name.');
    if (!isValidIndianPhone(customerPhone)) return setError('Please enter a valid 10-digit Indian mobile number.');
    if (orderType === 'DINE_IN' && !cleanTableNumber) return setError('Please enter your table number for dine in.');

    const blockedLine = cart.find(line => {
      const currentItem = storeItems.find(item => item.code === line.item.code);
      if (!currentItem) return true;
      return !(itemAvailability[line.item.code] || getItemAvailability(currentItem, selectedStore.id)).available;
    });
    if (blockedLine) {
      const currentItem = storeItems.find(item => item.code === blockedLine.item.code);
      const availability = currentItem
        ? itemAvailability[blockedLine.item.code] || getItemAvailability(currentItem, selectedStore.id)
        : { available: false, reason: 'Currently unavailable', fromSnapshot: true };
      return setError(availability.fromSnapshot
        ? 'Some items are currently unavailable. Please remove them from your basket.'
        : `${blockedLine.item.displayName || blockedLine.item.name} is currently unavailable: ${availability.reason}.`);
    }

    if (!requireOnline()) {
      setError(OFFLINE_ACTION_MESSAGE);
      return;
    }

    const signature = cartSignature(selectedStore.id, cleanPhone, orderType, cleanTableNumber, paymentProvider, cart) + (activeCoupon ? `:coupon:${activeCoupon.couponCode}` : '');
    const lockKey = submissionLockKey(signature);
    let clientIdempotencyKey = createClientIdempotencyKey();
    try {
      const rawLock = window.localStorage.getItem(lockKey);
      if (rawLock) {
        const lock = JSON.parse(rawLock) as SubmissionLock;
        if (lock.createdAt && Date.now() - lock.createdAt < SUBMISSION_LOCK_TTL_MS) {
          if (lock.trackingToken) {
            setError('This order was just submitted. Please use the tracking link instead of sending it again.');
            return;
          }
          if (lock.clientIdempotencyKey) {
            clientIdempotencyKey = lock.clientIdempotencyKey;
          }
        }
      }
      window.localStorage.setItem(lockKey, JSON.stringify({ createdAt: Date.now(), status: 'SENDING', clientIdempotencyKey }));
    } catch {
      // localStorage can be unavailable in private modes; the in-memory guard still prevents double taps.
    }

    submittingRef.current = true;
    const endCriticalOperation = beginCriticalOperation();
    setSaving(true);
    setError(null);
    setPaymentNotice('');
    try {
      if (paymentProvider === 'RAZORPAY') {
        const checkoutResult = (await createCustomerCheckoutSession({
          expectedGstRevision: storeGstTreatment(selectedGstStore).revision,
          ...(activeCoupon ? { couponCode: activeCoupon.couponCode } : {}),
          storeId: selectedStore.id,
          storeCode: selectedStore.code,
          customerName: cleanCustomerName,
          orderType,
          ...(orderType === 'DINE_IN' ? { tableNumber: cleanTableNumber } : { tableNumber: null }),
          notes: cleanNotes,
          items: cart.map(line => ({
            itemCode: line.item.code,
            parentProductId: line.item.id,
            quantity: line.quantity,
            addOns: line.addOns.map(addOn => ({
              groupId: addOn.groupId,
              optionId: addOn.optionId,
              quantity: addOn.quantity,
            })),
          })),
          clientIdempotencyKey,
        })).data;
        if (checkoutResult.totals) setCouponPreview({ context: couponContext, totals: checkoutResult.totals });
        if (checkoutResult.alreadyPaid && checkoutResult.trackingToken) {
          const trackingPath = normalizeTrackingPath(checkoutResult.trackingPath, checkoutResult.trackingToken);
          rememberCustomerOrder(checkoutResult.trackingToken);
          clearCustomerCheckoutDraft(window.localStorage);
          setCart([]);
          navigate(trackingPath);
          return;
        }
        validateRazorpayOrderResponse(checkoutResult);
        if (!checkoutResult.sessionId) throw new Error('Secure checkout session was not returned.');
        // Leaving checkout suppresses only a new window; paid results still complete.
        if (!checkoutPageActiveRef.current) return;
        await loadRazorpayCheckout();
        if (!checkoutPageActiveRef.current) return;
        const RazorpayCheckout = window.Razorpay;
        if (!RazorpayCheckout) throw new Error('Online payment could not load. Please retry.');
        const verifiedOrder = await new Promise<Awaited<ReturnType<typeof verifyCustomerRazorpayPayment>>['data']>((resolve, reject) => {
          let settled = false;
          const finish = (callback: () => void) => {
            if (settled) return;
            settled = true;
            callback();
          };
          const checkout = new RazorpayCheckout({
            key: checkoutResult.keyId,
            order_id: checkoutResult.razorpayOrderId,
            amount: checkoutResult.amount,
            currency: checkoutResult.currency,
            name: 'Coffee Bond',
            description: `Coffee Bond · ${selectedStore.name}`,
            customer_id: checkoutResult.customerId,
            remember_customer: checkoutResult.rememberCustomer,
            prefill: checkoutResult.prefill,
            readonly: checkoutResult.readonly,
            ...(checkoutResult.magicCheckoutEnabled ? {
              one_click_checkout: checkoutResult.oneClickCheckout,
              line_items: checkoutResult.lineItems,
            } : {}),
            config: {
              display: {
                blocks: {
                  preferred: {
                    name: 'Pay securely',
                    instruments: [
                      { method: 'upi' },
                      { method: 'card' },
                      { method: 'netbanking' },
                    ],
                  },
                },
                sequence: ['block.preferred'],
                preferences: { show_default_blocks: true },
              },
            },
            theme: { color: '#3b261d' },
            handler: (providerResult) => {
              verifyCustomerRazorpayPayment({
                sessionId: checkoutResult.sessionId!,
                ...providerResult,
              }).then(result => finish(() => resolve(result.data)))
                .catch(() => finish(() => reject(new Error(
                  'Payment confirmation is delayed. Your paid order will be recovered automatically.',
                ))));
            },
            modal: {
              ondismiss: () => finish(() => reject(new Error(
                'Payment cancelled. No order was placed. Your cart has been saved.',
              ))),
            },
          });
          checkout.on('payment.failed', () => finish(() => reject(new Error(
            'Payment was not completed. No order was placed. You can try again.',
          ))));
          checkout.open();
        });
        const trackingPath = normalizeTrackingPath(verifiedOrder.trackingPath, verifiedOrder.trackingToken);
        rememberCustomerOrder(verifiedOrder.trackingToken);
        clearCustomerCheckoutDraft(window.localStorage);
        setCart([]);
        setNotes('');
        setTableNumber('');
        setBasketOpen(false);
        navigate(trackingPath);
        return;
      }

    } catch (err) {
      if (import.meta.env.DEV) console.error('Failed to submit online order', err);
      const message = err instanceof Error ? err.message : '';
      if (
        message === 'Payment cancelled. No order was placed. Your cart has been saved.'
        || message === 'Payment was not completed. No order was placed. You can try again.'
      ) {
        setPaymentNotice(message);
        setError(null);
      } else {
        setError(customerSubmitErrorMessage(err));
      }
    } finally {
      submittingRef.current = false;
      setSaving(false);
      endCriticalOperation();
    }
  };

  const copyTrackingLink = async (trackingToken: string) => {
    const trackingUrl = customerTrackingUrl(trackingToken);
    try {
      await navigator.clipboard.writeText(trackingUrl);
      setCopyMessage('Tracking link copied.');
    } catch {
      setCopyMessage(trackingUrl);
    }
  };

  const renderMenuCard = (item: CustomerMenuItem, index = 0, variant: 'menu' | 'featured' = 'menu') => {
    // Every value below comes from the existing helpers. The card is presentation
    // only: no pricing, availability, add-on or cart logic moved into it.
    const itemLines = cart.filter(line => line.item.code === item.code);
    const qty = itemLines.reduce((sum, line) => sum + line.quantity, 0);
    const firstLine = itemLines[0];
    const availability = itemAvailability[item.code] || getItemAvailability(item, selectedStoreId);
    const canOrder = customerOrderingState.canAcceptOrders && availability.available;
    const meta = visualMeta(item, selectedStore?.code);
    const opensCustomization = activeAddOnGroupsForProduct(
      item.addOnGroupIds,
      item.addOnOptionIdsByGroup,
      addOnGroups,
    ).length > 0;

    return (
      <CustomerProductCard
        key={`menu-${item.code}`}
        name={item.displayName || item.name}
        description={item.code === BOND_TABLE_ITEM_CODE ? cleanProductDescription(item) : undefined}
        priceLabel={customerMenuPriceLabel(item, selectedStoreTaxRate, selectedGstStore)}
        imageUrl={getItemImage(item)}
        fallbackIcon={meta.icon}
        dietary={trustedDietaryClassification(item as unknown as Record<string, unknown>)}
        quantity={qty}
        canOrder={canOrder}
        unavailableReason={availability.reason}
        priority={variant === 'featured' ? index < 3 : index < 2}
        variant={variant}
        opensCustomization={opensCustomization}
        onAdd={() => addItem(item)}
        onIncrement={() => addItem(item)}
        onDecrement={() => firstLine && setLineQuantity(firstLine.id, firstLine.quantity - 1)}
      />
    );
  };

  /**
   * The checkout action's label, disabled state and the reason for it — derived
   * ENTIRELY from state that already existed. These are the same conditions the
   * previous button used; naming them lets the reason be announced instead of
   * leaving a dead button unexplained. No new lifecycle status is introduced.
   */
  const checkoutAction = (() => {
    const payLabel = paymentProvider === 'RAZORPAY'
      ? `Pay online \u00b7 ${formatMoney(totals.grandTotal)}`
      : `${selectedStorePresentation.orderActionLabel} \u00b7 ${formatMoney(totals.grandTotal)}`;
    if (saving) {
      return {
        label: paymentProvider === 'RAZORPAY' ? 'Creating secure checkout...' : 'Sending request...',
        disabled: true,
        reason: '',
      };
    }
    if (couponChecking || couponNeedsApply) return { label: payLabel, disabled: true, reason: couponChecking ? 'Checking coupon…' : 'Apply or remove your coupon before placing the order.' };
    if (loading) return { label: payLabel, disabled: true, reason: 'Loading the current menu.' };
    if (cart.length === 0) return { label: payLabel, disabled: true, reason: 'Your basket is empty.' };
    if (isOffline) return { label: payLabel, disabled: true, reason: OFFLINE_ACTION_MESSAGE };
    if (!selectedStoreOnline) {
      return { label: payLabel, disabled: true, reason: customerOrderingState.message };
    }
    if (paymentProvider === 'RAZORPAY' && onlinePaymentHeld) {
      return { label: payLabel, disabled: true, reason: ONLINE_PAYMENT_UNAVAILABLE_MESSAGE };
    }
    if (!verifiedCustomer) {
      return { label: 'Verify phone', disabled: true, reason: 'Verify your mobile number to place your order.' };
    }
    return { label: payLabel, disabled: false, reason: '' };
  })();

  const couponSection = <CustomerCouponSection value={couponInput} appliedCode={activeCoupon?.couponCode || null} checking={couponChecking} disabled={saving || isOffline} error={couponError || (couponPreview && !activeCoupon ? 'Your basket or account changed. Apply the coupon again.' : '')} onChange={value => { couponRequest.current++; setCouponInput(value); setCouponPreview(null); setCouponError(''); setCouponChecking(false); }} onApply={applyCoupon} onRemove={removeCoupon} />;

  const basketPanel = (
    <div className="flex h-full min-h-0 flex-col">
      {/* Title and one close action. On the checkout step the same header carries the
          way back, so the customer is never stranded in the form. */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          {basketStep === 'CHECKOUT' && cart.length > 0 && (
            <button
              type="button"
              onClick={() => setBasketStep('BASKET')}
              className="cb-customer-icon-button -ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              aria-label="Back to basket"
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
          )}
          <h2 id="cb-basket-heading" tabIndex={-1} className="cb-customer-title truncate text-xl font-black">
            {basketStep === 'CHECKOUT' && cart.length > 0 ? 'Checkout' : 'Your basket'}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setBasketOpen(false)}
          className="cb-customer-icon-button flex h-11 w-11 shrink-0 items-center justify-center rounded-full lg:hidden"
          aria-label="Close basket"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {cart.length === 0 ? (
        <CustomerBasketEmptyState
          onBrowseMenu={() => {
            setBasketOpen(false);
            setCategory('ALL');
            setSearch('');
            setSearchActive(false);
            if (!menuRouteActive) {
              navigate({ pathname: routerLocation.pathname, search: routerLocation.search, hash: '#cb-full-menu' });
            } else {
              searchInputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }
          }}
        />
      ) : basketStep === 'BASKET' ? (
        /* STEP 1 — what am I buying. Nothing here asks a question about payment or
           identity; those live behind Continue on the existing checkout step. */
        <>
          {/* Pickup context, from the parent's existing store state. */}
          <CustomerPickupSummary
            contextLabel={selectedStoreContextLabel}
            storeName={selectedStoreCustomerName}
            statusLabel={customerOrderingState.statusLabel}
            tone={customerOrderingState.tone}
            prepLabel={prepWindowLabel(selectedStore?.estimatedPrepMinutes)}
            onChangeStore={() => setStoreSelectorOpen(true)}
          />

          <ul>
            {cart.map(line => {
              const unitPrice = unitPriceWithAddOns(toNumber(line.item.salePrice), line.addOns);
              return (
                <CustomerBasketItemCard
                  key={line.id}
                  productName={line.item.displayName || line.item.name}
                  lineTotalLabel={formatMoney(unitPrice * line.quantity)}
                  quantity={line.quantity}
                  maxQuantity={CUSTOMER_MAX_LINE_QUANTITY}
                  imageUrl={getItemImage(line.item)}
                  fallbackIcon={visualMeta(line.item, selectedStore?.code).icon}
                  dietaryClassification={trustedDietaryClassification(line.item as unknown as Record<string, unknown>)}
                  addOns={line.addOns.map(addOn => ({
                    key: `${addOn.groupId}-${addOn.optionId}`,
                    name: addOn.optionName,
                    quantity: addOn.quantity,
                    priceLabel: formatMoney(addOn.totalPrice),
                  }))}
                  canEdit={activeAddOnGroupsForProduct(
                    line.item.addOnGroupIds,
                    line.item.addOnOptionIdsByGroup,
                    addOnGroups,
                  ).length > 0}
                  onQuantityChange={next => setLineQuantity(line.id, next)}
                  onEdit={() => editLineAddOns(line)}
                  onRemove={() => setLineQuantity(line.id, 0)}
                />
              );
            })}
          </ul>

          {/* Save as My Usual: secondary by construction. One row, below the items, in
              the same flat language as the rest of the sheet. Hidden while a submission
              or payment is in flight so it can never race checkout. The handler and its
              sign-in branch are unchanged. */}
          {cart.length > 0 && selectedStoreId && !saving && !submittingRef.current && (
            <button
              ref={saveAsMyUsualButtonRef}
              type="button"
              data-cb-save-usual="true"
              onClick={requestSaveMyUsual}
              data-requires-online="true"
              disabled={myUsualBusy || isOffline}
              className="cb-customer-menu-row disabled:opacity-55"
            >
              <Coffee size={19} className="cb-customer-row-icon" aria-hidden="true" />
              <span className="cb-customer-menu-row-title min-w-0 flex-1 truncate">
                {verifiedCustomer ? 'Save as My Usual' : 'Sign in to save as My Usual'}
              </span>
              <ChevronRight size={18} className="cb-customer-row-chevron" aria-hidden="true" />
            </button>
          )}

          {/* Presentation only. Every amount is the parent's authoritative `totals`,
              unchanged: no fee, charge or tax is added here. */}
          {couponSection}
          <CustomerCheckoutTotalsPanel
            discountLabel={totals.discount > 0 ? `−${formatMoney(totals.discount)}` : null}
            subtotalLabel={formatMoney(totals.subtotal)}
            gstLabel={storeGstTreatment(selectedGstStore).mode === 'NO_GST' ? undefined : formatMoney(totals.gstTotal)}
            payableLabel={formatMoney(totals.grandTotal)}
          />

          {/* BOND earn ESTIMATE — never authoritative. The server posts the immutable
              POINT_EARN event after an eligible order completes; this is a forecast and
              says so. Stage 5 removed `taxableAmountLabel` from the totals panel as a
              literal duplicate of subtotal, so BOND's own copy of that panel is dropped
              here and only the estimate is grafted on. */}
          {displayedBondSummary?.enabled && displayedBondSummary.earnEnabled && (demoRequested || verifiedCustomer) && (
            <div className="mt-3 rounded-2xl border border-[#e4d7c8] bg-[#fffaf4] px-4 py-3 text-sm text-[#5c4033]">
              <p className="font-black">You’ll earn approximately {demoRequested ? 18 : estimateBondPoints(totals.taxableAmount)} BOND Points.</p>
              <p className="mt-1 text-xs font-semibold leading-relaxed text-neutral-500">
                {demoRequested
                  ? 'Visual preview only. No points are issued from this example.'
                  : 'Final points are confirmed by the server only after an eligible customer order completes and payment is settled.'}
              </p>
            </div>
          )}

          {/* The one action on this step. It moves the sheet to the existing checkout
              step and does nothing else: no order, session or payment is created. */}
          <div className="cb-customer-action-bar sticky bottom-0 z-10 -mx-4 mt-4 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-5 sm:px-5">
            <button
              type="button"
              onClick={() => setBasketStep('CHECKOUT')}
              className="cb-customer-accent-button inline-flex min-h-13 w-full items-center justify-center rounded-2xl px-4 py-4 text-sm font-black"
            >
              Continue · {formatMoney(totals.grandTotal)}
            </button>
          </div>
        </>
      ) : (
        /* STEP 2: the existing checkout, unchanged. Reached only from Continue, and
           still running the same single submit handler. */
        <>
          {/* WHERE. One row, and the only place the store appears on this step. */}
          <CustomerPickupSummary
            contextLabel={selectedStoreContextLabel}
            storeName={selectedStoreCustomerName}
            statusLabel={customerOrderingState.statusLabel}
            tone={customerOrderingState.tone}
            prepLabel={prepWindowLabel(selectedStore?.estimatedPrepMinutes)}
            onChangeStore={() => setStoreSelectorOpen(true)}
          />

          {/* WHO. A verified customer's name and mobile are already authoritative, so
              this states them instead of asking again. The name stays editable behind a
              compact action — and opens by itself if the profile carried no name, so a
              required field can never be hidden and empty. */}
          {verifiedCustomer ? (
            <>
              <div className="cb-customer-menu-row">
                <BadgeCheck size={19} className="cb-customer-row-icon" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="cb-customer-menu-row-title block truncate">
                    {customerName.trim() || verifiedCustomer.displayName || 'Your account'}
                  </span>
                  <span className="cb-customer-identity-verified">
                    Verified · {maskedPhone(verifiedCustomer.normalisedPhone)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setEditIdentity(current => !current)}
                  aria-expanded={editIdentity}
                  className="cb-customer-inline-action inline-flex h-11 shrink-0 items-center px-3.5"
                >
                  {editIdentity ? 'Done' : 'Edit'}
                </button>
              </div>
              {(editIdentity || !customerName.trim()) && (
                <label className="mt-3 block">
                  <span className="cb-customer-field-label">Name for the order</span>
                  <input
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                    className="cb-customer-field mt-2"
                  />
                </label>
              )}
            </>
          ) : !customerAuthRestored ? (
            <p className="cb-customer-checkout-notice tone-info mt-3 px-3 py-2.5 text-[12.5px] font-bold">
              Restoring your verified mobile session...
            </p>
          ) : (
            /* The existing OTP surface, unchanged. No second OTP UI exists. */
            <div className="mt-3">
              <CustomerOtpPanel
                mobile={customerPhone}
                verifiedPhone={verifiedCustomer?.normalisedPhone || null}
                onMobileChange={(mobile) => {
                  setCustomerPhone(mobile);
                  setVerifiedCustomer(null);
                }}
                onVerified={(profile) => {
                  setVerifiedCustomer(profile);
                  setCustomerPhone(profile.normalisedPhone.replace('+91', ''));
                  if (!customerName.trim() && profile.displayName) setCustomerName(profile.displayName);
                  if (profile.defaultOrderType) handleOrderTypeChange(profile.defaultOrderType);
                  setError(null);
                }}
              />
            </div>

          )}

          {/* HOW. Presentation only: choosing a method sets exactly the same state as
              before, and creates no order, session or payment. */}
          <CustomerPaymentSelector
            value={paymentProvider}
            disabled={saving}
            onlinePaymentUnavailable={onlinePaymentHeld}
          />

          {/* ANYTHING ELSE. Order type is two chips rather than a full-width select,
              and the note is an offer until it is wanted. */}
          {verifiedCustomer && (
            <div className="mt-4">
              <p className="cb-customer-eyebrow">Order</p>
              <div className="cb-customer-choice-row mt-2" role="radiogroup" aria-label="Order type">
                {(['PICKUP', 'DINE_IN'] as OnlineOrderType[]).map(type => (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={orderType === type}
                    onClick={() => handleOrderTypeChange(type)}
                    className={`cb-customer-choice ${orderType === type ? 'is-on' : ''}`}
                  >
                    {type === 'PICKUP' ? 'Takeaway' : 'Dine in'}
                  </button>
                ))}
              </div>

              {orderType === 'DINE_IN' && (
                <label className="mt-2.5 block">
                  <span className="cb-customer-field-label">Table number</span>
                  <input
                    value={tableNumber}
                    onChange={(event) => setTableNumber(event.target.value.slice(0, 20))}
                    placeholder="Table number"
                    className="cb-customer-field mt-2"
                  />
                </label>
              )}

              {noteOpen || notes.trim() ? (
                <div className="mt-2.5">
                  <textarea
                    value={notes}
                    onChange={(event) => setNotes(event.target.value.slice(0, MAX_NOTE_LENGTH))}
                    placeholder={orderType === 'DINE_IN' ? 'Add a note for the store' : 'Pickup note for the store'}
                    rows={2}
                    maxLength={MAX_NOTE_LENGTH}
                    autoFocus={noteOpen}
                    className="cb-customer-textarea"
                  />
                  <p className="cb-customer-muted mt-1 text-right text-[11px] font-bold">{notes.length}/{MAX_NOTE_LENGTH}</p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setNoteOpen(true)}
                  className="cb-customer-menu-row"
                >
                  <Pencil size={17} className="cb-customer-row-icon" aria-hidden="true" />
                  <span className="cb-customer-menu-row-title min-w-0 flex-1 truncate">Add a note (optional)</span>
                  <ChevronRight size={18} className="cb-customer-row-chevron" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* WHAT AM I PAYING. The same authoritative totals as the basket step. */}
          {couponSection}
          <CustomerCheckoutTotalsPanel
            discountLabel={totals.discount > 0 ? `−${formatMoney(totals.discount)}` : null}
            subtotalLabel={formatMoney(totals.subtotal)}
            gstLabel={storeGstTreatment(selectedGstStore).mode === 'NO_GST' ? undefined : formatMoney(totals.gstTotal)}
            payableLabel={formatMoney(totals.grandTotal)}
          />

          {/* Existing state sources only \u2014 no lifecycle status is invented here. */}
          {isOffline && (
            <CustomerCheckoutNotice tone="offline" message={OFFLINE_ACTION_MESSAGE} />
          )}
          {!isOffline && !selectedStoreOnline && (
            <CustomerCheckoutNotice tone="warning" message={customerOrderingState.message} />
          )}
          {paymentNotice && <CustomerCheckoutNotice tone="warning" message={paymentNotice} />}
          {error && <CustomerCheckoutNotice tone="error" message={error} />}

          {/* One action, the existing handler, the existing readiness conditions. */}
          <CustomerCheckoutActionBar
            label={checkoutAction.label}
            disabled={checkoutAction.disabled}
            disabledReason={checkoutAction.reason}
            busy={saving}
            footnote={paymentProvider === 'RAZORPAY'
              ? 'Your cart clears only after payment is verified and the order is created.'
              : 'The store will confirm your order shortly.'}
            notice={paymentProvider === 'RAZORPAY' ? RAZORPAY_PRE_PAYMENT_CAVEAT : undefined}
            onSubmit={submitOrder}
          />
        </>
      )}
    </div>
  );

  if (confirmation) {
    return (
      <div className="min-h-[100dvh] bg-[#f8efe6] px-4 py-5 font-sans text-neutral-900">
        <div className="mx-auto max-w-md">
          <div className="-mx-4 -mt-5 mb-4">
            <CustomerHeader
              title="Order ahead"
              profile={verifiedCustomer}
              authRestored={customerAuthRestored}
              onProfileUpdated={(profile) => {
                setVerifiedCustomer(profile);
                setCustomerName(profile.displayName);
                handleOrderTypeChange(profile.defaultOrderType);
              }}
              onSignedOut={() => {
                setVerifiedCustomer(null);
                setCustomerPhone('');
              }}
            />
          </div>

          <div className="rounded-3xl bg-white p-5 text-center shadow-sm ring-1 ring-[#eadfd2]">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <CheckCircle2 size={34} />
            </div>
            <h2 className="text-2xl font-black text-[#2d2019]">Order request sent</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">Thank you. The store will review and confirm your order shortly.</p>

            <div className="mt-5 space-y-3 rounded-2xl bg-[#fbf5ee] p-4 text-left">
              <div>
                <p className="text-xs font-bold text-neutral-500">Reference</p>
                <p className="mt-1 break-all font-black text-[#2d2019]">{confirmation.publicOrderReference}</p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-white p-3">
                  <p className="text-xs font-bold text-neutral-500">Store</p>
                  <p className="mt-1 font-black text-[#2d2019]">{confirmation.storeName}</p>
                </div>
                <div className="rounded-xl bg-white p-3">
                  <p className="text-xs font-bold text-neutral-500">Prep time</p>
                  <p className="mt-1 font-black text-[#2d2019]">{prepWindowLabel(confirmation.estimatedPrepMinutes)}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-white p-3">
                  <p className="text-xs font-bold text-neutral-500">Customer</p>
                  <p className="mt-1 font-black text-[#2d2019]">{confirmation.customerName}</p>
                </div>
                <div className="rounded-xl bg-white p-3">
                  <p className="text-xs font-bold text-neutral-500">Order type</p>
                  <p className="mt-1 font-black text-[#2d2019]">
                    {confirmation.orderType === 'DINE_IN' ? `Dine in${confirmation.tableNumber ? ` · ${confirmation.tableNumber}` : ''}` : 'Takeaway'}
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-white p-3">
                <p className="mb-2 text-xs font-bold text-neutral-500">Items</p>
                <div className="space-y-2">
                  {confirmation.items.map((item, index) => (
                    <div key={`${confirmation.id}-${index}-${item.itemName}`} className="flex justify-between gap-3 text-sm">
                      <div>
                        <span className="font-bold text-neutral-700">{item.quantity} x {item.itemName}</span>
                        {(item.addOns || []).map(addOn => (
                          <p key={`${addOn.groupName}-${addOn.optionName}`} className="pl-2 text-xs font-semibold text-neutral-500">
                            + {addOn.optionName}{addOn.quantity > 1 ? ` × ${addOn.quantity}` : ''}
                          </p>
                        ))}
                      </div>
                      <span className="font-black text-[#2d2019]">{formatMoney(item.lineTotal)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl bg-white p-3 text-sm">
                <div className="flex justify-between"><span className="font-bold text-neutral-600">Subtotal</span><span className="font-black text-[#2d2019]">{formatMoney(confirmation.subtotal)}</span></div>
                {!!confirmation.discount && <div className="mt-2 flex justify-between"><span className="font-bold text-neutral-600">Discount</span><span className="font-black text-[#2d2019]">−{formatMoney(confirmation.discount)}</span></div>}
                {confirmation.gstTreatmentSnapshot?.mode !== 'NO_GST' && <div className="mt-2 flex justify-between"><span className="font-bold text-neutral-600">GST</span><span className="font-black text-[#2d2019]">{formatMoney(confirmation.gstTotal)}</span></div>}
                <div className="mt-3 border-t border-[#ead8c7] pt-3 text-base font-black text-[#2d2019]">
                  <div className="flex justify-between"><span>Total</span><span>{formatMoney(confirmation.total)}</span></div>
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900">
                {confirmation.paymentProvider === 'RAZORPAY'
                  ? 'Payment: The store will review your order first. Pay Online appears on tracking after acceptance.'
                  : 'Payment: Pay at counter after the store accepts your request.'}
              </div>
            </div>

            <div className="mt-5 grid gap-3">
              <Link to={customerStatusPath(confirmation.id)} className="rounded-2xl bg-[#3b261d] px-4 py-4 text-sm font-black text-white">
                Track your order
              </Link>
              <button onClick={() => copyTrackingLink(confirmation.id)} className="inline-flex items-center justify-center gap-2 rounded-2xl border border-[#e4d7c8] bg-white px-4 py-4 text-sm font-black text-[#5c4033]">
                <Copy size={16} />
                Copy tracking link
              </button>
              <button
                onClick={() => {
                  setConfirmation(null);
                  setCopyMessage('');
                }}
                className="rounded-2xl bg-[#fbf5ee] px-4 py-4 text-sm font-black text-[#5c4033]"
              >
                Start another order
              </button>
            </div>

            {copyMessage && <p className="mt-3 break-all rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">{copyMessage}</p>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      id="cb-home"
      className={`cb-app cb-customer-page-bottom min-h-[100dvh] min-w-0 overflow-x-hidden bg-[#fbf7f1] font-sans text-[#271a16]${itemCount > 0 ? ' has-basket-bar' : ''}`}
    >
      <CustomerHeader
        sticky
        homeShell
        title="Order ahead"
        profile={verifiedCustomer}
        authRestored={customerAuthRestored}
        pointsBalance={displayedBondSummary?.enabled ? Number(displayedBondSummary.pointsBalance || 0) : null}
        clubActive={displayedClubActive}
        pointsLoading={Boolean(verifiedCustomer && (bondSummaryLoading || (demoRequested && !displayedBondSummary)))}
        onProfileUpdated={(profile) => {
          setVerifiedCustomer(profile);
          setCustomerName(profile.displayName);
          handleOrderTypeChange(profile.defaultOrderType);
        }}
        onSignedOut={() => {
          setVerifiedCustomer(null);
          setCustomerPhone('');
          setBondSummary(null);
        }}
        onJoin={() => {
          pendingMyUsualSaveRef.current = false;
          setMyUsualDialog({ type: 'SIGN_IN', source: 'JOIN' });
        }}
        /* Account's "My Usual" row reveals the existing home card — Stage 2 is not
           re-implemented or duplicated inside the account panel. */
        onOpenMyUsual={() => {
          myUsualSectionRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          myUsualSectionRef.current?.focus();
        }}
        rightSlot={(
          /* Mobile uses the four-tab shell plus the contextual basket bar. Desktop
             keeps one Orders link and the existing basket opener. */
          <>
            <Link
              to={CUSTOMER_MY_ORDERS_PATH}
              className="hidden h-11 items-center rounded-2xl px-3 text-xs font-black text-[#3b241c] focus:outline-none focus:ring-2 focus:ring-[#8b5e42]/40 lg:inline-flex"
            >
              Orders
            </Link>
            <button
              onClick={() => setBasketOpen(true)}
              className="relative hidden h-11 min-w-11 items-center justify-center rounded-2xl bg-[#3b241c] px-3 text-xs font-black text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-[#8b5e42]/40 lg:inline-flex"
              aria-label={`Open basket with ${itemCount} item${itemCount === 1 ? '' : 's'}`}
              aria-haspopup="dialog"
            >
              <ShoppingBag size={15} />
              {itemCount > 0 && (
                <span key={basketBumpKey} className="absolute -right-1 -top-1 flex h-5 min-w-5 animate-[basket-bump_180ms_ease-out] items-center justify-center rounded-full bg-[#07855b] px-1 text-[10px] text-white motion-reduce:animate-none">
                  {itemCount}
                </span>
              )}
            </button>
          </>
        )}
      />

      <main className="cb-customer-home-main mx-auto grid w-full min-w-0 px-4 pb-4 lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6 lg:px-6">
        <section className="cb-customer-home-flow min-w-0">
          {/* The compact reference composition stands down as one unit while search is
              active. Its state remains mounted in React and returns unchanged. */}
          {!searchOpen && (
            <div className="cb-customer-home-overview">
              {tastingRoomSelected && (
                <section
                  aria-label="Tasting Room ordering context"
                  data-customer-store-experience="TASTING_ROOM_29"
                  className="rounded-[24px] border border-[#decdb9] bg-[#fffaf4] px-5 py-5 text-center shadow-sm"
                >
                  <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#8b5e42]">
                    {selectedStorePresentation.conceptName}
                  </p>
                  <p className="mt-2 text-sm font-black text-[#3b241c]">{selectedStorePresentation.locationLabel}</p>
                  <p className="mt-1 font-serif text-lg italic text-[#6f4b39]">{selectedStorePresentation.tagline}</p>
                </section>
              )}
              <CustomerStoreCard
                contextLabel={selectedStoreContextLabel}
                storeName={homeSelectedStoreCustomerName}
                statusLabel={customerOrderingState.statusLabel}
                tone={customerOrderingState.tone}
                onOpenSelector={() => setStoreSelectorOpen(true)}
              />

              <CustomerBondAiCard authRestored={customerAuthRestored} signedIn={Boolean(verifiedCustomer)}
                storeName={homeSelectedStoreCustomerName} unavailableReason={bondUnavailableReason}
                onOpen={() => { if (!bondUnavailableReason && !submittingRef.current) { setBasketOpen(false); setBondAiOpen(true); } }}
                onSignIn={() => { pendingMyUsualSaveRef.current = false; setMyUsualDialog({type: 'SIGN_IN', source: 'JOIN'}); }} />

              {homeLiveOrder && (
                <CustomerLiveOrderBanner
                  status={homeLiveOrder.status}
                  statusLabel={homeLiveOrder.statusLabel}
                  statusMessage={homeLiveOrder.statusMessage}
                  itemSummary={homeLiveOrder.itemSummary}
                  orderReference={homeLiveOrder.orderReference}
                  trackPath={homeLiveOrder.trackPath}
                />
              )}

              <div ref={myUsualSectionRef} tabIndex={-1}>
                {customerAuthRestored && !verifiedCustomer ? (
                  <CustomerSignedOutStartCard
                    products={signatureHomeProducts}
                    storeSelected={Boolean(selectedStore)}
                    loading={Boolean(selectedStore && (loading || availabilityLoading || loadedMenuStoreId !== selectedStoreId))}
                    canOrder={!isOffline && customerOrderingState.canAcceptOrders}
                    unavailableMessage={isOffline
                      ? 'Reconnect to start an order.'
                      : customerOrderingState.canAcceptOrders ? undefined : customerOrderingState.message}
                    onStart={(productCode) => {
                      const item = signatureItems.find(candidate => candidate.code === productCode);
                      if (item) addItem(item);
                    }}
                    onBrowseMenu={() => {
                      navigate({
                        pathname: routerLocation.pathname,
                        search: routerLocation.search,
                        hash: '#cb-full-menu',
                      });
                    }}
                  />
                ) : (
                  <CustomerMyUsualCard
                    state={
                      !customerAuthRestored
                        ? 'LOADING'
                        : myUsualLoading
                          ? 'LOADING'
                          : !myUsual
                            ? 'EMPTY'
                            : myUsualPreview?.state === 'SAVED' ? 'SAVED' : 'LOADING'
                    }
                    lines={myUsualPreview?.state === 'SAVED' ? myUsualPreview.displayLines : []}
                    totalLabel={
                      myUsualPreview?.state === 'SAVED' && !myUsualPreview.blocked
                        ? formatMyUsualPrice(myUsualPreview.totals.subtotal)
                        : null
                    }
                    blockerMessage={
                      isOffline
                        ? 'Reconnect to check current prices and availability.'
                        : myUsualPreview?.state === 'SAVED' ? myUsualPreview.blockerMessage : undefined
                    }
                    noticeMessage={myUsualPreview?.state === 'SAVED' ? myUsualPreview.noticeMessage : undefined}
                    busy={myUsualBusy}
                    offline={isOffline}
                    onCreate={() => {
                      navigate({
                        pathname: routerLocation.pathname,
                        search: routerLocation.search,
                        hash: '#cb-full-menu',
                      });
                    }}
                    onOrder={() => startMyUsualOrder('ORDER')}
                    onEdit={() => startMyUsualOrder('EDIT')}
                    onDelete={() => setMyUsualDialog({ type: 'DELETE' })}
                    onAddPastry={categories.includes('Baked by Bond') ? openPastryMenu : undefined}
                    orderActionLabel={myUsual?.orderType === 'DINE_IN' ? 'Place dine-in' : 'Place pickup'}
                  />
                )}
              </div>

              <nav className="cb-customer-something-else" aria-label="More ways to order">
                <Link
                  to={{
                    pathname: routerLocation.pathname,
                    search: routerLocation.search,
                    hash: '#cb-full-menu',
                  }}
                  className="cb-customer-something-else-menu"
                >
                  <span className="cb-customer-something-else-title">
                    Something else <ChevronRight size={15} aria-hidden="true" />
                  </span>
                  <span className="cb-customer-something-else-label">Menu</span>
                </Link>
                <span className="cb-customer-something-else-dot" aria-hidden="true">·</span>
                <button type="button" onClick={openHomeSearch} className="cb-customer-something-else-action">
                  Search
                </button>
                {verifiedCustomer && (
                  <>
                    <span className="cb-customer-something-else-dot" aria-hidden="true">·</span>
                    <Link to={CUSTOMER_MY_ORDERS_PATH} className="cb-customer-something-else-action">
                      Recent orders
                    </Link>
                  </>
                )}
              </nav>

              <CustomerBondSummaryCard
                summary={displayedBondSummary}
                demoStateKey={requestedDemoKey}
                state={
                  !customerAuthRestored
                    ? 'LOADING'
                    : !verifiedCustomer && !demoRequested
                      ? 'SIGNED_OUT'
                      : bondSummaryLoading || (demoRequested && !displayedBondSummary)
                        ? 'LOADING'
                        : displayedBondSummary?.enabled
                          ? 'READY'
                          : displayedBondSummary ? 'HIDDEN' : 'UNAVAILABLE'
                }
              />
            </div>
          )}

          {!searchOpen && myUsualNotice && (
            <p role="status" aria-live="polite" className="cb-customer-usual-note px-3 py-2 text-sm font-bold">
              {myUsualNotice}
            </p>
          )}

          {(!customerAuthRestored || verifiedCustomer || selectedStore)
            && !customerOrderingState.canAcceptOrders
            && !availabilityLoading && (
            <div className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-bold leading-relaxed text-red-800">
              {customerOrderingState.message}
            </div>
          )}
          {/* The store-not-accepting warning above stays in every state — it is a safety
              message. These two are informational and stand down while searching. */}
          {!searchOpen && (availabilityLoading ? (
            <div className="rounded-2xl bg-[#f5ede5] px-4 py-3 text-sm font-bold text-[#71645d]">
              Checking menu availability...
            </div>
          ) : availabilityNotice ? (
            <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800">
              {availabilityNotice}
            </div>
          ) : null)}
          {!searchOpen && checkoutDraftNotice && (
            <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold leading-relaxed text-amber-900">
              {checkoutDraftNotice}
            </div>
          )}

          {menuRouteActive && (
            <div className={searchOpen ? 'cb-customer-search-row' : ''}>
              <label className="cb-customer-home-search flex h-12 min-w-0 flex-1 items-center gap-3 px-4 focus-within:ring-2 focus-within:ring-[#8b5e42]/35">
                <Search size={18} className="shrink-0 text-[#8b5e42]" />
                <input
                  ref={searchInputRef}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onFocus={() => setSearchActive(true)}
                  /* h-full so the input itself is the full 48px target, not a 22px strip
                     inside it — tapping near the edge of the field must still focus it. */
                  className="h-full w-full min-w-0 bg-transparent text-[15px] font-semibold outline-none placeholder:text-[#9a8d86]"
                  placeholder={searchOpen
                    ? `${selectedStorePresentation.searchPromptTitle}...`
                    : selectedStorePresentation.searchPlaceholder}
                  aria-label="Search the menu"
                  enterKeyHint="search"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => { setSearch(''); searchInputRef.current?.focus(); }}
                    aria-label="Clear search"
                    className="cb-customer-search-clear -mr-2 flex h-11 w-11 shrink-0 items-center justify-center"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </label>
              {searchOpen && (
                <button
                  type="button"
                  /* Leaves search and hands the menu back exactly as it was. Category is
                     deliberately untouched — that is existing menu state, not search
                     state. */
                  onClick={() => {
                    setSearch('');
                    setSearchActive(false);
                    searchInputRef.current?.blur();
                  }}
                  aria-label="Cancel search"
                  className="cb-customer-search-cancel flex min-h-11 shrink-0 items-center px-2"
                >
                  Cancel
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="flex gap-3 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-800">
              <AlertCircle size={18} className="shrink-0" />
              {error}
            </div>
          )}

          {menuRouteActive && (
          <div className="cb-customer-menu-content min-w-0">
            {!searchOpen && (
              <CustomerCategoryRail
                categories={categories}
                selected={category}
                onSelectCategory={setCategory}
                labelFor={categoryLabel}
              />
            )}

            <div className="min-w-0 flex-1">
              {loading ? (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                  {[1, 2, 3, 4].map(key => <div key={key} className="cb-customer-skeleton aspect-[4/5] animate-pulse rounded-[20px] motion-reduce:animate-none" />)}
                </div>
              ) : searchOpen ? (
                /* The search surface: the matches and a count, or one quiet line. The
                   results are the SAME cards the menu renders, from the same filtered
                   list — search adds no query and no second index. */
                <section aria-label="Search results">
                  {!isSearching ? (
                    <div className="cb-customer-search-void">
                      <p className="cb-customer-standfirst">
                        {selectedStorePresentation.searchPromptTitle || 'Search Coffee Bond'}
                      </p>
                      <p className="cb-customer-lede mt-2">
                        {selectedStorePresentation.searchPromptDescription || 'Coffee, food, smoothies and more.'}
                      </p>
                    </div>
                  ) : visibleItems.length === 0 ? (
                    <div className="cb-customer-search-void">
                      <p className="cb-customer-standfirst">No matches found</p>
                      <p className="cb-customer-lede mt-2">Try another search.</p>
                    </div>
                  ) : (
                    <>
                      <p className="cb-customer-eyebrow mb-3" role="status" aria-live="polite">
                        {visibleItems.length} result{visibleItems.length === 1 ? '' : 's'}
                      </p>
                      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                        {visibleItems.map((item, index) => renderMenuCard(item, index))}
                      </div>
                    </>
                  )}
                </section>
              ) : category === 'ALL' ? (
                /* The compact rail is a curated view of the same live products and
                   callbacks. The complete menu continues below it. */
                <>
                  {popularItems.length > 0 && (
                    <section className="cb-customer-featured-section" aria-labelledby="cb-featured-heading">
                      <div className="cb-customer-featured-heading">
                        <h2 id="cb-featured-heading">
                          {selectedStorePresentation.featuredLabel || 'Coffee Bond favourites'}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setCategory('ALL');
                            fullMenuRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                          }}
                        >
                          See all <ChevronRight size={17} aria-hidden="true" />
                        </button>
                      </div>
                      <HorizontalScroller
                        ariaLabel={selectedStorePresentation.featuredLabel}
                        className="cb-customer-featured-rail"
                        contentClassName="cb-customer-featured-track"
                        itemGapClassName="gap-2.5"
                      >
                        {popularItems.map((item, index) => renderMenuCard(item, index, 'featured'))}
                      </HorizontalScroller>
                    </section>
                  )}

                  <div ref={fullMenuRef} id="cb-full-menu" className="cb-customer-full-menu space-y-6">
                    <h2 className="cb-customer-full-menu-heading">{selectedStorePresentation.fullMenuLabel}</h2>
                    {menuSections.map(section => (
                      <section key={section.id} data-customer-category={section.id}>
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <h3 className="cb-customer-menu-section-title">{categoryLabel(section.category)}</h3>
                          <p className="text-xs font-bold text-[#71645d]">{section.items.length} items</p>
                        </div>
                        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                          {section.items.map((item, index) => renderMenuCard(item, index))}
                        </div>
                      </section>
                    ))}
                  </div>
                </>
              ) : (
                /* A specific category: one compact vertical grid of just that category. */
                <section data-customer-category={category}>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 className="text-lg font-black text-[#271a16]">{categoryLabel(category)}</h2>
                    <p className="text-xs font-bold text-[#71645d]">{visibleItems.length} items</p>
                  </div>
                  {visibleItems.length === 0 ? (
                    <div className="rounded-3xl bg-white p-5 text-center ring-1 ring-[#e7ddd3]">
                      <p className="font-black text-[#271a16]">Nothing here right now</p>
                      <p className="text-sm text-[#71645d]">Try another category.</p>
                      <button
                        type="button"
                        onClick={() => setCategory('ALL')}
                        className="mt-3 min-h-11 rounded-2xl bg-[#f5ede5] px-4 text-sm font-black text-[#3b241c] focus:outline-none focus:ring-2 focus:ring-[#8b5e42]/40"
                      >
                        Show full menu
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                      {visibleItems.map((item, index) => renderMenuCard(item, index))}
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
          )}
        </section>

        <aside ref={desktopBasketRef} className="hidden h-fit max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-3xl bg-white p-5 shadow-sm ring-1 ring-[#e7ddd3] lg:sticky lg:top-24 lg:block">
          {basketPanel}
        </aside>
      </main>

      <CustomerBasketBar
        itemCount={itemCount}
        totalLabel={formatMoney(totals.grandTotal)}
        onOpenBasket={() => setBasketOpen(true)}
      />
      <CustomerBottomNav />

      <p className="sr-only" role="status" aria-live="polite">{basketAnnouncement}</p>

      {/* My Usual confirmations. Every consequence is stated before it happens, and
          none of these actions submits an order, OTP or payment. */}
      {myUsualDialog && (
        <div
          className="cb-customer-sheet-scrim cb-customer-layer-modal fixed inset-0 flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={myUsualDialog.type === 'SIGN_IN' && myUsualDialog.source === 'JOIN' ? 'Join Coffee Bond' : 'My Usual'}
        >
          <button type="button" className="absolute inset-0 h-full w-full" aria-label="Dismiss" onClick={() => setMyUsualDialog(null)} />
          <div ref={myUsualDialogRef} className="cb-customer-sheet relative w-full max-w-md p-5">
            {myUsualDialog.type === 'SIGN_IN' && (
              <>
                <h2 className="cb-customer-title text-lg font-black">
                  {myUsualDialog.source === 'JOIN' ? 'Join Coffee Bond' : 'Sign in to save My Usual'}
                </h2>
                <p className="cb-customer-muted mt-1 text-sm font-bold">
                  {myUsualDialog.source === 'JOIN'
                    ? 'Verify your mobile number using the same secure sign-in as checkout. Nothing is ordered or paid for here.'
                    : 'My Usual lives in your Coffee Bond profile so it follows you across devices. Your basket is kept exactly as it is, and nothing is ordered or paid for here.'}
                </p>
                {/* The existing customer OTP panel — there is no second OTP path. */}
                <div className="mt-4">
                  <CustomerOtpPanel
                    mobile={customerPhone}
                    verifiedPhone={verifiedCustomer?.normalisedPhone || null}
                    onMobileChange={(mobile) => {
                      setCustomerPhone(mobile);
                      setVerifiedCustomer(null);
                    }}
                    onVerified={handleMyUsualVerified}
                  />
                </div>
              </>
            )}
            {myUsualDialog.type === 'CONFIRM_PENDING_SAVE' && (
              <>
                <h2 className="cb-customer-title text-lg font-black">Save this basket as My Usual?</h2>
                <p className="cb-customer-muted mt-1 text-sm font-bold">
                  {itemCount} item{itemCount === 1 ? '' : 's'} from {selectedStore?.name || 'this store'} will be saved to your Coffee Bond profile. Nothing is ordered.
                </p>
                <button
                  type="button"
                  onClick={confirmSaveMyUsual}
                  data-requires-online="true"
                  disabled={myUsualBusy || isOffline}
                  className="cb-customer-accent-button mt-4 min-h-11 w-full rounded-2xl text-sm font-black"
                >
                  {myUsualBusy ? 'Saving...' : 'Save My Usual'}
                </button>
              </>
            )}
            {myUsualDialog.type === 'SAVE_NEW' && (
              <>
                <h2 className="cb-customer-title text-lg font-black">Save as My Usual?</h2>
                <p className="cb-customer-muted mt-1 text-sm font-bold">
                  {itemCount} item{itemCount === 1 ? '' : 's'} from {selectedStore?.name || 'this store'} will be saved to your Coffee Bond profile.
                </p>
                <button
                  type="button"
                  onClick={confirmSaveMyUsual}
                  data-requires-online="true"
                  disabled={myUsualBusy || isOffline}
                  className="cb-customer-accent-button mt-4 min-h-11 w-full rounded-2xl text-sm font-black"
                >
                  {myUsualBusy ? 'Saving...' : 'Save My Usual'}
                </button>
              </>
            )}
            {myUsualDialog.type === 'REPLACE_USUAL' && (
              <>
                <h2 className="cb-customer-title text-lg font-black">Replace your current My Usual with this basket?</h2>
                <p className="cb-customer-muted mt-1 text-sm font-bold">Your previously saved usual will be overwritten in your Coffee Bond profile.</p>
                <button
                  type="button"
                  onClick={confirmSaveMyUsual}
                  data-requires-online="true"
                  disabled={myUsualBusy || isOffline}
                  className="cb-customer-accent-button mt-4 min-h-11 w-full rounded-2xl text-sm font-black"
                >
                  {myUsualBusy ? 'Saving...' : 'Replace My Usual'}
                </button>
              </>
            )}
            {myUsualDialog.type === 'REPLACE_BASKET' && (
              <>
                <h2 className="cb-customer-title text-lg font-black">Replace your current basket with My Usual?</h2>
                <p className="cb-customer-muted mt-1 text-sm font-bold">Your current basket items will be removed. Nothing is ordered yet.</p>
                <button
                  type="button"
                  onClick={() => applyMyUsualToBasket(myUsualDialog.lines)}
                  className="cb-customer-accent-button mt-4 min-h-11 w-full rounded-2xl text-sm font-black"
                >
                  Replace basket
                </button>
              </>
            )}
            {myUsualDialog.type === 'STORE_CLOSED' && (
              <>
                <h2 className="cb-customer-title text-lg font-black">
                  {selectedStore?.name || 'This store'} is not accepting orders right now.
                </h2>
                <p className="cb-customer-muted mt-1 text-sm font-bold">{myUsualDialog.message}</p>
                {/* Never reaches for the store the usual was saved from — the customer
                    picks, using the existing store selector. */}
                <button
                  type="button"
                  onClick={() => { setMyUsualDialog(null); setStoreSelectorOpen(true); }}
                  className="cb-customer-accent-button mt-4 min-h-11 w-full rounded-2xl text-sm font-black"
                >
                  Choose another store
                </button>
              </>
            )}
            {myUsualDialog.type === 'UNAVAILABLE' && (
              <>
                <h2 className="cb-customer-title text-lg font-black">Your usual needs a quick update</h2>
                <p className="cb-customer-muted mt-1 text-sm font-bold">
                  Some items are not available at {selectedStore?.name || 'this store'}.
                </p>
                {/* Every affected line is named. Nothing is silently dropped and a
                    partial usual is never ordered. */}
                <ul className="cb-customer-usual-blocker mt-3 space-y-1 px-3 py-2 text-[12px] font-bold">
                  {myUsualDialog.items.map(item => (
                    <li key={item}>{item} — not available here</li>
                  ))}
                  {myUsualDialog.addOns.map(entry => (
                    <li key={`${entry.product}-${entry.addOn}`}>{entry.product} — {entry.addOn} is not available here</li>
                  ))}
                </ul>
                {/* Choosing a store that can fulfil the usual keeps it intact, so it
                    leads. Editing changes the saved profile and follows. */}
                <button
                  type="button"
                  onClick={() => { setMyUsualDialog(null); setStoreSelectorOpen(true); }}
                  className="cb-customer-accent-button mt-4 min-h-11 w-full rounded-2xl text-sm font-black"
                >
                  Choose another store
                </button>
                <button
                  type="button"
                  onClick={() => { setMyUsualDialog(null); setBasketOpen(true); }}
                  className="mt-2 min-h-11 w-full rounded-2xl bg-[#f5ede5] text-sm font-black text-[#3b241c]"
                >
                  Edit My Usual
                </button>
              </>
            )}
            {myUsualDialog.type === 'DELETE' && (
              <>
                <h2 className="cb-customer-title text-lg font-black">Delete My Usual?</h2>
                <p className="cb-customer-muted mt-1 text-sm font-bold">
                  This removes the saved bundle from your Coffee Bond profile on every device. Your basket and past orders are not affected.
                </p>
                <button
                  type="button"
                  onClick={deleteMyUsual}
                  data-requires-online="true"
                  disabled={myUsualBusy || isOffline}
                  className="cb-customer-icon-button-danger mt-4 min-h-11 w-full rounded-2xl text-sm font-black"
                >
                  {myUsualBusy ? 'Deleting...' : 'Delete My Usual'}
                </button>
              </>
            )}
            {/* A failed save or delete is reported here, with the sheet still open so
                the customer can retry. Nothing claims success it did not get. */}
            {myUsualNotice && (
              <p role="status" aria-live="polite" className="cb-customer-usual-note mt-3 px-3 py-2 text-[12px] font-bold">
                {myUsualNotice}
              </p>
            )}
            <button
              type="button"
              onClick={() => setMyUsualDialog(null)}
              className="mt-2 min-h-11 w-full rounded-2xl bg-white text-sm font-black text-[#3b241c]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Stage 3 customer customization. The staff POS keeps using the shared
          components/add-ons/AddOnSelector; only this customer surface was redesigned.
          Every rule and price below still comes from the same authoritative helpers. */}
      {bondAiOpen && (
        <BondAiBoundary onClose={closeBondAi}><Suspense fallback={<div role="status" className="fixed bottom-4 left-4 z-50 rounded-xl bg-white p-4">Opening BOND… <button type="button" onClick={closeBondAi}>Continue with menu</button></div>}>
          <CustomerBondAiController
            state={() => ({...bondStateRef.current, epoch: bondEpochRef.current, lines: bondCartRef.current,
              locked: bondStateRef.current.locked || submittingRef.current || !checkoutPageActiveRef.current || bondCheckoutLocked()})}
            applyOptions={{items: storeItems, addOnGroups,
              isAvailable: item => (itemAvailability[item.code] || getItemAvailability(item, selectedStoreId)).available
                && (!(item as CustomerMenuItem & {productType?: string}).productType
                  || ['NORMAL_SELLABLE', 'COMPOSITE_PARENT'].includes((item as CustomerMenuItem & {productType?: string}).productType!)),
              taxRateForItem: item => itemTaxRate(item, selectedStoreTaxRate, selectedGstStore),
              createLineId: createClientIdempotencyKey, maxLineQuantity: CUSTOMER_MAX_LINE_QUANTITY}}
            commit={lines => {
              if (submittingRef.current || bondStateRef.current.locked || !checkoutPageActiveRef.current || bondCheckoutLocked()) throw new Error('Checkout is locked. Your basket is unchanged.');
              setCart(lines); setBasketAnnouncement('BOND updated your basket. Review it before checkout.');
              setBasketBumpKey(current => current + 1);
            }}
            totalsForLines={totalsForLines} formatMoney={formatMoney}
            menuPriceLabel={item => customerMenuPriceLabel(item, selectedStoreTaxRate, selectedGstStore)}
            cartItemCount={itemCount} cartTotalLabel={formatMoney(totals.grandTotal)} unavailableReason={bondUnavailableReason}
            onClose={closeBondAi} onContinueMenu={closeBondAi}
            onCheckout={() => {
              if (submittingRef.current || bondStateRef.current.locked || !checkoutPageActiveRef.current
                || bondCheckoutLocked() || !bondCartRef.current.length) {
                throw new Error('Checkout is locked or your basket changed. Review your basket again.');
              }
              closeBondAi();
              basketOpeningStep.current = 'CHECKOUT';
              setBasketStep('CHECKOUT');
              setBasketOpen(true);
            }}
            onReview={() => { closeBondAi(); setBasketStep('BASKET'); setBasketOpen(true); }} />
        </Suspense></BondAiBoundary>
      )}

      {pendingAddOnItem && (
        <CustomerProductCustomizationSheet
          productName={pendingAddOnItem.displayName || pendingAddOnItem.name}
          description={cleanProductDescription(pendingAddOnItem)}
          categoryLabel={customerMenuCategory(pendingAddOnItem, selectedStore)}
          dietaryClassification={trustedDietaryClassification(pendingAddOnItem as unknown as Record<string, unknown>)}
          basePrice={toNumber(pendingAddOnItem.salePrice)}
          imageUrl={getItemImage(pendingAddOnItem)}
          fallbackIcon={visualMeta(pendingAddOnItem, selectedStore?.code).icon}
          taxRate={itemTaxRate(pendingAddOnItem, selectedStoreTaxRate, selectedGstStore)}
          groups={activeAddOnGroupsForProduct(
            pendingAddOnItem.addOnGroupIds,
            pendingAddOnItem.addOnOptionIdsByGroup,
            addOnGroups,
          )}
          initialSelections={editingAddOnLine?.addOns}
          initialQuantity={editingAddOnLine?.quantity || 1}
          isEditing={Boolean(editingAddOnLine)}
          maxQuantity={CUSTOMER_MAX_LINE_QUANTITY}
          formatMoney={formatMoney}
          onCancel={() => {
            setPendingAddOnItem(null);
            setEditingAddOnLine(null);
          }}
          onConfirm={(selections, quantity) => {
            commitCartItem(pendingAddOnItem, selections, editingAddOnLine?.id, quantity);
            setPendingAddOnItem(null);
            setEditingAddOnLine(null);
          }}
        />
      )}

      {/* Stage 4a mobile basket: a near-full-height surface with one vertical scroll
          region. The underlying page is scroll-locked and the bottom navigation sits
          behind the scrim, so there is only ever one basket control in reach. */}
      {basketOpen && (
        <div
          className="cb-customer-sheet-scrim cb-customer-layer-basket fixed inset-0 lg:hidden"
          // The basket stays visible but must not be reachable while a dialog is
          // raised above it. It is never unmounted, so nothing is lost.
          aria-hidden={myUsualDialog || storeSelectorOpen ? true : undefined}
          inert={myUsualDialog || storeSelectorOpen ? true : undefined}
        >
          <button aria-label="Dismiss basket" className="absolute inset-0 h-full w-full cursor-default" onClick={() => setBasketOpen(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cb-basket-heading"
            className="cb-customer-basket-sheet absolute inset-x-0 bottom-0 flex flex-col overflow-hidden"
          >
            <div className="mx-auto mt-3 mb-2 h-1.5 w-12 shrink-0 rounded-full bg-[#e0d4c7]" aria-hidden="true" />
            <div ref={basketScrollRef} className="cb-customer-basket-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5">
              {basketPanel}
            </div>
          </div>
        </div>
      )}

      {storeSelectorOpen && (
        <div className="fixed inset-0 z-[90] bg-black/35">
          <button aria-label="Dismiss store selector" className="absolute inset-0 h-full w-full cursor-default" onClick={() => setStoreSelectorOpen(false)} />
          <section ref={storePickerRef} role="dialog" aria-modal="true" aria-label="Choose a store" className="absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto rounded-t-[28px] bg-[#fbf7f1] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl lg:left-1/2 lg:right-auto lg:w-[430px] lg:-translate-x-1/2">
            <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-[#d9cec3]" />
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.14em] text-[#8b5e42]">{selectedStorePresentation.selectorEyebrow}</p>
                <h2 className="mt-1 text-2xl font-black text-[#271a16]">{selectedStoreCustomerName}</h2>
                <p className="mt-1 text-sm font-semibold text-[#71645d]">
                  {customerOrderingState.canAcceptOrders ? selectedStoreMessage : customerOrderingState.message}
                </p>
              </div>
              <button onClick={() => setStoreSelectorOpen(false)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-[#3b241c] ring-1 ring-[#e7ddd3]" aria-label="Close store selector">
                <X size={18} />
              </button>
            </div>

            <div className="grid gap-3">
              <div className="rounded-3xl bg-white p-4 ring-1 ring-[#e7ddd3]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#71645d]">Current store</p>
                    <p className="mt-1 font-black text-[#271a16]">{selectedStoreCustomerName || 'Not selected'}</p>
                    {tastingRoomSelected && selectedStorePresentation.selectorDescription && (
                      <p className="mt-1 text-xs font-bold text-[#71645d]">{selectedStorePresentation.selectorDescription}</p>
                    )}
                  </div>
                  <span className={`rounded-full px-3 py-1.5 text-xs font-black ${
                    customerOrderingState.tone === 'green'
                      ? 'bg-emerald-50 text-[#07855b]'
                      : customerOrderingState.tone === 'amber'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-red-50 text-red-700'
                  }`}>
                    {customerOrderingState.statusLabel}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => selectClosestStore()}
                    disabled={locatingStore || stores.length === 0}
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#3b241c] px-3 text-sm font-black text-white disabled:opacity-60"
                  >
                    <Navigation size={16} />
                    {locatingStore ? 'Finding nearest...' : 'Nearest store'}
                  </button>
                  <button
                    type="button"
                    onClick={saveSelectedStoreAsDefault}
                    disabled={!selectedStore}
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#f5ede5] px-3 text-sm font-black text-[#3b241c] disabled:opacity-60"
                  >
                    <Star size={16} />
                    Save default
                  </button>
                </div>
                {!selectedStoreHasCoordinates && selectedStore && selectedStore.excludeFromNearestSelection !== true && (
                  <p className="mt-3 rounded-2xl bg-amber-50 px-3 py-2 text-xs font-bold leading-relaxed text-amber-800">
                    This store needs coordinates before it can be used by the nearest-store shortcut.
                  </p>
                )}
                {storePreferenceMessage && (
                  <p className="mt-3 rounded-2xl bg-[#f5ede5] px-3 py-2 text-xs font-bold leading-relaxed text-[#71645d]">
                    {storePreferenceMessage}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                {stores.map(store => {
                  const state = deriveCustomerOrderingState({
                    store,
                    availabilitySnapshot: store.id === selectedStoreId ? publicAvailability : null,
                    availabilityLoading: store.id === selectedStoreId ? availabilityLoading : false,
                    orderableItemCount: store.id === selectedStoreId ? orderableItems.length : 1,
                    availabilityChecked: store.id === selectedStoreId,
                  });
                  const isSelected = store.id === selectedStoreId;
                  const hasCoordinates = !!storeCoordinate(store);
                  const storeIsTastingRoom = isTastingRoomStore(store);
                  const storePresentation = customerStorePresentation(store);
                  return (
                    <button
                      key={store.id}
                      type="button"
                      onClick={() => handleStoreChange(store.id)}
                      className={`flex min-h-[72px] w-full items-center justify-between gap-3 rounded-3xl p-4 text-left ring-1 transition focus:outline-none focus:ring-2 focus:ring-[#8b5e42]/40 ${
                        isSelected
                          ? 'bg-[#3b241c] text-white ring-[#3b241c]'
                          : state.canAcceptOrders
                            ? 'bg-white text-[#271a16] ring-[#e7ddd3]'
                            : 'bg-neutral-100 text-neutral-500 ring-neutral-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-base font-black">
                          {storeIsTastingRoom ? storePresentation.conceptName : store.name}
                        </p>
                        {storeIsTastingRoom && (
                          <>
                            <p className={`mt-1 truncate text-xs font-bold ${isSelected ? 'text-white/80' : 'text-[#71645d]'}`}>
                              {storePresentation.locationLabel.replace(/^Coffee Bond\s*·\s*/i, '')}
                            </p>
                            <p className={`mt-1 truncate text-xs font-bold ${isSelected ? 'text-white/75' : 'text-[#8b5e42]'}`}>
                              {storePresentation.selectorDescription}
                            </p>
                          </>
                        )}
                        <p className={`mt-1 text-xs font-bold ${isSelected ? 'text-white/75' : 'text-[#71645d]'}`}>
                          {state.statusLabel}{estimatedPrepLabel(store) ? ` · ${estimatedPrepLabel(store)}` : ''}
                          {!hasCoordinates && store.excludeFromNearestSelection !== true ? ' · Coordinates needed' : ''}
                        </p>
                      </div>
                      {isSelected ? <CheckCircle2 size={20} className="shrink-0" /> : <ChevronDown size={18} className="shrink-0 rotate-[-90deg] text-[#8b5e42]" />}
                    </button>
                  );
                })}
              </div>

              {storesMissingCoordinates.length > 0 && (
                <div className="rounded-3xl bg-amber-50 p-4 text-sm font-bold leading-relaxed text-amber-800">
                  {storesMissingCoordinates.length} store{storesMissingCoordinates.length === 1 ? '' : 's'} need coordinates before nearest-store selection can include them.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {storePreferenceMessage && !storeSelectorOpen && (
        <div role="status" aria-live="polite" className="fixed inset-x-4 top-[calc(max(env(safe-area-inset-top),0px)+72px)] z-50 rounded-2xl bg-[#3b241c] px-4 py-3 text-center text-sm font-black text-white shadow-lg lg:left-1/2 lg:right-auto lg:w-[360px] lg:-translate-x-1/2">
          {storePreferenceMessage}
        </div>
      )}
    </div>
  );
}
