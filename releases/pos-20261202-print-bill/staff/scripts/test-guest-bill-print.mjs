// Pure rendering/launch checks. No Firestore, network, payment provider or printer.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'coffee-bond-guest-print-'));
after(() => rmSync(temp, { recursive: true, force: true }));
const output = join(temp, 'render.cjs');
await build({
  absWorkingDir: cwd, outfile: output, bundle: true, platform: 'node', format: 'cjs',
  stdin: { resolveDir: cwd, loader: 'tsx', contents: `
    import React from 'react';
    import {renderToStaticMarkup} from 'react-dom/server';
    import ReceiptModal, {GuestBillModal} from './frontend/components/pos/ReceiptModal';
    export {quoteGuestBill, guestQuoteDigest, guestReviewStorageKey, restoredGuestReview, saveGuestReview} from './frontend/lib/pos/guestBill';
    export {printReceiptElement} from './frontend/lib/pos/printReceiptElement';
    export const guest = bill => renderToStaticMarkup(<GuestBillModal bill={bill} onClose={()=>{}}/>);
    export const saved = receipt => renderToStaticMarkup(<ReceiptModal receiptView={receipt}
      receiptViewTitle="Order Saved" receiptGst={null} showGstin={false} showState={false}
      onClose={()=>{}} printReceiptElement={()=>{}}/>);
  ` },
});
const { guest, saved, printReceiptElement, quoteGuestBill, guestQuoteDigest, guestReviewStorageKey, restoredGuestReview, saveGuestReview } = createRequire(import.meta.url)(output);
const bill = {
  kind: 'UNPAID_GUEST_BILL',
  order: {
    storeName: 'Example café', createdAtIso: '2026-12-01T12:00:00Z', createdByName: 'Fixture cashier',
    customerName: null, customerPhone: null, orderType: 'TAKEAWAY', tableNumber: null,
    subtotal: 185, discountPercent: 10, discountAmount: 18.5, taxableAmount: 166.5,
    gstTotal: 8.33, cgst: 4.16, sgst: 4.17, roundingPolicy: 'GST_HALF_UP_PAISE_V1', grandTotal: 174.83,
    receiptLegalDetails: { legalAddress: 'Example address', gstRegistered: true, gstin: 'EXAMPLE-GST', stateCode: '09', stateName: 'Example state' },
  },
  items: [{ itemName: 'Flat white', quantity: 1, unitPrice: 160, lineTotal: 174.83,
    addOns: [{ groupId:'milk', optionId:'oat', optionName:'Oat milk', quantity:1, totalPrice:25 }] }],
};
const visible = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('guest bill renders recorded totals, modifiers and appropriate legal fields without financial identity', () => {
  const text = visible(guest(bill));
  for (const token of ['UNPAID — BILL FOR REVIEW', 'Example café', 'Example address', 'EXAMPLE-GST',
    'TAKEAWAY', 'Flat white', 'Oat milk', '₹25.00', '₹185.00', '₹18.50', '₹166.50', '₹4.16', '₹4.17', '₹8.33', 'Total amount due', '₹174.83']) {
    assert.ok(text.includes(token), token);
  }
  assert.doesNotMatch(text, /\bPAID\b|Payment Method|Cash received|Change due|Invoice|WhatsApp|Split Payment|\bCASH\b|\bUPI\b/);
});

test('NO_GST and missing legal information follow the saved receipt display policy', () => {
  const noGst = { ...bill.order, gstTreatmentSnapshot:{ mode:'NO_GST' }, gstTotal:0, cgst:0, sgst:0, grandTotal:166.5 };
  const text = visible(guest({ ...bill, order:noGst }));
  assert.match(text, /Amount after discount/);
  assert.doesNotMatch(text, /GSTIN|EXAMPLE-GST|Example state|SGST|CGST|Total GST|Tax on bill/);
  const missing = visible(guest({ ...bill, order: { ...bill.order, receiptLegalDetails:undefined } }));
  assert.match(missing, /Tax on bill ₹8.33/);
  assert.doesNotMatch(missing, /GSTIN|Example address|Example state|SGST|CGST/);
});

test('stored receipt remains a paid receipt with its original order number and tender', () => {
  const text = visible(saved({ order:{ ...bill.order, orderNumber:'ORIGINAL-17', paymentStatus:'PAID', paymentMethod:'UPI', isSplitPayment:false },
    items:bill.items, payments:[{ method:'UPI',amount:174.83 }] }));
  assert.match(text, /ORIGINAL-17/);
  assert.match(text, /Payment Method: UPI PAID/);
  assert.doesNotMatch(text, /UNPAID|Total amount due/);
});

test('missing content, blocked popup and print-launch error are recoverable', () => {
  assert.match(printReceiptElement(null), /reopen the bill/);
  const prior = globalThis.window;
  let closed = false;
  try {
    globalThis.window = { open:()=>null };
    assert.match(printReceiptElement({childNodes:[]}), /blocked/);
    const popup = {
      document: { createElement:()=>({}), head:{appendChild() {}}, body:{replaceChildren() {}} },
      addEventListener() {}, focus() {}, print() { throw Error('printer unavailable'); }, close() { closed=true; },
    };
    globalThis.window = { open:()=>popup };
    assert.match(printReceiptElement({childNodes:[]}), /could not open/);
    assert.equal(closed,true);
  } finally {
    if (prior === undefined) delete globalThis.window;
    else globalThis.window=prior;
  }
});

const cart = [{id:'line-a', menuItemId:'coffee', menuItemCode:'COF', name:'Coffee', price:185,
  quantity:1, baseUnitPrice:185, taxRate:5, addOns:[]}];
const product = {id:'coffee', code:'COF', name:'Coffee', price:185, taxRate:5, isActive:true, availableStoreIds:['A']};
const sale = {cart, menu:[product], groups:[], storeId:'A', storeName:'Example café', staffName:'Cashier',
  mode:'TAKEAWAY', discount:10, discountLimit:10, tax:{rate:5, mode:'ITEM_WISE', source:'test'},
  treatment:{mode:'ITEM_WISE', rate:null, revision:1}, legal:{gstRegistered:false}};

test('quoting is read only, repeatable and uses the shared odd-paise settlement', () => {
  const before = structuredClone(sale);
  const original = quoteGuestBill(sale);
  assert.deepEqual(sale, before);
  assert.equal(quoteGuestBill(sale).key, original.key);
  assert.equal(original.needsPriceUpdate, false);
  assert.equal(original.bill.order.grandTotal, 174.83);
  assert.equal(original.bill.order.cgst, 4.16);
  assert.equal(original.bill.order.sgst, 4.17);
  for (const field of ['paymentMethod','orderNumber','idempotencyKey']) assert.ok(!(field in original.bill.order));
  for (const changes of [{discount:5}, {mode:'DELIVERY'}, {cart:[{...cart[0],quantity:2}]},
    {legal:{gstRegistered:false,legalAddress:'New address'}}, {treatment:{...sale.treatment,revision:2}}]) {
    assert.notEqual(quoteGuestBill({...sale,...changes}).key,original.key);
  }
  const repriced = quoteGuestBill({...sale,menu:[{...product,price:200}]});
  assert.equal(repriced.needsPriceUpdate,true);
  assert.equal(repriced.projected[0].price,200);
  assert.equal(cart[0].price,185);
});

test('quotes require valid store products, permitted discount and available required options', () => {
  for (const limit of [10,20,100]) {
    assert.doesNotThrow(()=>quoteGuestBill({...sale,discountLimit:limit,discount:limit}));
    assert.throws(()=>quoteGuestBill({...sale,discountLimit:limit,discount:limit+1}),/discount/);
  }
  for (const invalid of [{storeId:'B'}, {cart:[]}, {cart:[{...cart[0],quantity:0}]},
    {mode:'DINE_IN'}, {menu:[{...product,isActive:false}]}]) assert.throws(()=>quoteGuestBill({...sale,...invalid}));
  assert.throws(()=>quoteGuestBill({...sale,menu:[{...product,addOnGroupIds:['milk'],addOnOptionIdsByGroup:{}}],
    groups:[{id:'milk',name:'Milk',isActive:true,minimumSelections:1,options:[]}]}),/required options/);
});

test('review markers retain only scoped active or held line IDs and a quote digest', async t => {
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  } });
  t.after(() => { delete globalThis.localStorage; });
  const scope = guestReviewStorageKey('cashier', 'store');
  const other = guestReviewStorageKey('other-cashier', 'store');
  const held = [{ id: 'held-line' }], active = [{ id: 'active-line' }], fresh = [{ id: 'new-line' }];
  const first = await guestQuoteDigest('first bill'), revised = await guestQuoteDigest('revised bill');
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.notEqual(first, revised);
  saveGuestReview(scope, held, [], first);
  saveGuestReview(scope, active, held, revised);
  assert.equal(restoredGuestReview(scope, held), first);
  assert.equal(restoredGuestReview(scope, active), revised);
  assert.equal(restoredGuestReview(scope, fresh), '');
  assert.equal(restoredGuestReview(other, active), '');
  assert.deepEqual(JSON.parse(values.get(scope)), { 'held-line': first, 'active-line': revised });
  saveGuestReview(scope, fresh, [], first);
  assert.deepEqual(JSON.parse(values.get(scope)), { 'new-line': first });
  values.set(scope, 'malformed');
  assert.equal(restoredGuestReview(scope, fresh), 'review-required');
  assert.equal(restoredGuestReview(scope, []), '');
});
