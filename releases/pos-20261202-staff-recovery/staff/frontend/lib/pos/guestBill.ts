import type { AddOnGroup } from '../../types/menu-management';
import type { CartItem, MenuItem, OrderType, ReceiptLegalDetails } from '../../types';
import { addOnTotal, canonicalAddOnSelections } from '../addOns';
import type { GstTreatment } from '../storeGstTreatment';
import { stableJson, type GuestBillSnapshot } from './posOrderLifecycle';
import { calculatePosSettlement, ROUNDING_POLICY } from './posSettlementPaise.mjs';
import { getItemTaxRate, type TaxConfig } from './posTax';
import { settlementInput } from './posTotals';

interface GuestSale {
  cart: CartItem[];
  menu: MenuItem[];
  groups: AddOnGroup[];
  storeId: string;
  storeName: string;
  staffName: string;
  mode: OrderType;
  discount: number;
  discountLimit: number;
  tax: TaxConfig;
  treatment: GstTreatment;
  legal: ReceiptLegalDetails;
}

// Read-only projection. No order reference, tender, invoice sequence or browser storage.
export function quoteGuestBill(sale: GuestSale) {
  if (!sale.cart.length || !['TAKEAWAY', 'DELIVERY'].includes(sale.mode)) throw Error('Choose a non-dine-in sale with at least one item.');
  if (!Number.isFinite(sale.discount) || sale.discount < 0 || sale.discount > sale.discountLimit) throw Error('Review the permitted discount before printing.');
  const projected = sale.cart.map(line => {
    const item = sale.menu.find(product => product.id === line.menuItemId && product.code === line.menuItemCode);
    if (!item?.isActive || !item.availableStoreIds?.includes(sale.storeId) || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw Error(`Review the availability and quantity of ${line.name}.`);
    }
    const requiredMissing = sale.groups.some(g => g.isActive && (g.minimumSelections || 0) > 0 && item.addOnGroupIds?.includes(g.id!)
      && !g.options.some(o => o.isActive && item.addOnOptionIdsByGroup?.[g.id!]?.includes(o.id)));
    if (requiredMissing) throw Error(`Review the required options for ${line.name}.`);
    const addOns = canonicalAddOnSelections(item.addOnGroupIds, item.addOnOptionIdsByGroup, sale.groups, line.addOns, getItemTaxRate(item, sale.tax));
    const extra = addOnTotal(addOns);
    return { ...line, name: item.name, price: item.price, baseUnitPrice: item.price, taxRate: item.taxRate,
      addOns, addOnTotal: extra, unitPriceWithAddOns: item.price + extra };
  });
  const prices = (rows: CartItem[]) => rows.map(i => [i.name, i.baseUnitPrice ?? i.price, i.taxRate ?? null,
    (i.addOns || []).map(a => [a.groupId, a.optionId, a.optionName, a.quantity, a.totalPrice, a.taxRate])]);
  const needsPriceUpdate = stableJson(prices(projected)) !== stableJson(prices(sale.cart));
  const totals = calculatePosSettlement(projected.map(i => settlementInput(i, sale.tax)), sale.discount);
  const bill: GuestBillSnapshot = {
    kind: 'UNPAID_GUEST_BILL',
    order: {
      storeName: sale.storeName, createdAtIso: '', createdByName: sale.staffName, customerName: null, customerPhone: null,
      orderType: sale.mode, tableNumber: null, subtotal: totals.subtotal, discountPercent: sale.discount,
      discountAmount: totals.discountAmount, taxableAmount: totals.taxableAmount, gstTotal: totals.taxTotal,
      roundingPolicy: ROUNDING_POLICY, cgst: totals.cgst, sgst: totals.sgst, grandTotal: totals.grandTotal,
      gstTreatmentSnapshot: sale.treatment, receiptLegalDetails: sale.legal,
    },
    items: projected.map((i, n) => ({itemName: i.name, quantity: i.quantity, unitPrice: i.price,
      addOns: i.addOns, lineTotal: totals.lines[n].lineTotal})),
  };
  const key = stableJson([sale.storeId, projected.map(i => [i.menuItemId, i.id, i.taxRate]), bill]);
  return { bill, key, projected, needsPriceUpdate };
}

// Persist only cart-line references and a digest. The saved checkout draft and financial journals
// retain their existing schemas. A held cart keeps its line IDs when it is recalled.
export function guestReviewStorageKey(uid: string, storeId: string) {
  return 'coffeeBondPos:guestReview:v1:' + JSON.stringify([uid, storeId]);
}

export async function guestQuoteDigest(key: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

type LineRef = { id: string };

function readReviewIndex(key: string): Record<string, string> {
  const data: unknown = JSON.parse(localStorage.getItem(key) || '{}');
  if (!data || typeof data !== 'object' || Array.isArray(data)
      || !Object.values(data).every(value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value))) {
    throw Error('Invalid guest review record');
  }
  return data as Record<string, string>;
}

export function restoredGuestReview(key: string, cart: LineRef[]) {
  if (!cart.length) return '';
  try {
    const index = readReviewIndex(key);
    const matches = new Set(cart.map(line => index[line.id]).filter(Boolean));
    if (matches.size === 0) return '';
    if (matches.size === 1) return [...matches][0];
  } catch { /* An unreadable previous review must be renewed. */ }
  return 'review-required';
}

export function saveGuestReview(key: string, cart: LineRef[], held: LineRef[], hash: string) {
  const current = readReviewIndex(key);
  const next: Record<string, string> = {};
  for (const line of held) if (current[line.id]) next[line.id] = current[line.id];
  for (const line of cart) next[line.id] = hash;
  const data = JSON.stringify(next);
  if (localStorage.getItem(key) !== data) localStorage.setItem(key, data);
}
