import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await build({
  stdin: {resolveDir:root, contents:[
    "export { calculateTotals } from './frontend/lib/pos/posTotals';",
    "export { wholePaise, paymentRowsAllocated, paymentRowsAreBalanced } from './frontend/lib/pos/posPayments';",
    "export { receiptGstSplit } from './frontend/lib/pos/posTax';",
    "export { buildReceiptSnapshot } from './frontend/lib/pos/posOrderLifecycle';",
    "export { receiptShareText } from './frontend/lib/pos/whatsAppReceipt';",
    "export { totals as offlineTotals } from './frontend/lib/offline/journal';",
    "export { projectTables, approvedRoundLines } from './frontend/lib/offline/tableRepository';",
  ].join('\n')},
  format:'cjs', bundle:true, platform:'node', write:false,
  define:{'import.meta.env':'{}'},
  plugins:[{name:'no-services', setup(builder) {
    builder.onResolve({filter:/^(?:\.\.\/firebase|firebase\/functions)$/}, args => ({path:args.path,namespace:'no-services'}));
    builder.onLoad({filter:/.*/,namespace:'no-services'}, () => ({contents:
      'export const functions={}, auth={}; export function httpsCallable(){return ()=>{throw Error("No cloud calls in money tests")}}'}));
  }}],
});
const context = {module:{exports:{}}, TextEncoder, location:{hostname:'127.0.0.1'}};
vm.runInNewContext(bundle.outputFiles[0].text,context);
const {calculateTotals,wholePaise,paymentRowsAllocated,paymentRowsAreBalanced,receiptGstSplit,
  buildReceiptSnapshot,receiptShareText,offlineTotals,projectTables,approvedRoundLines} = context.module.exports;
const json = value => JSON.parse(JSON.stringify(value));
const roundingPolicy = 'GST_HALF_UP_PAISE_V1';
const price = {price:185, quantity:1, taxRate:5};
const bill = {subtotal:185,discountPercent:10,discountAmount:18.5,taxableAmount:166.5,taxTotal:8.33,grandTotal:174.83};
const stamped = {...bill, roundingPolicy, gstTotal:8.33, cgst:4.16, sgst:4.17, status:'COMPLETED',
  id:'original', orderNumber:'LOCAL-1', storeName:'Local', paymentStatus:'PAID', paymentMethod:'CASH', createdAt:'2026-11-27T00:00:00Z',
  receiptLegalDetails:{gstRegistered:true, gstin:'LOCAL', stateCode:'09'}};
const receipt = order => buildReceiptSnapshot(order,[{itemName:'Synthetic',quantity:1,unitPrice:185,lineTotal:order.grandTotal}],
  [{method:'CASH',amount:order.grandTotal}],{name:'Local'},true);
const row = amount => ({method:'CASH',amountStr:String(amount)});

test('counter and mixed components use invoice-level half-up, including ties', () => {
  assert.deepEqual(json(calculateTotals([price],10,0)),bill);
  const microscopic={price:0.05,quantity:1,taxRate:5};
  assert.equal(calculateTotals([microscopic,microscopic],0,0).taxTotal,0.01);
  const mixed={price:100,quantity:2,taxRate:5,addOns:[{unitPrice:20,quantity:1,totalPrice:20,taxRate:18}]};
  assert.equal(calculateTotals([mixed],10,0).grandTotal,231.48);
  assert.equal(calculateTotals([mixed],10,{mode:'NO_GST',rate:0}).taxTotal,0);
  assert.equal(calculateTotals([mixed],10,{mode:'STORE_WIDE',rate:5}).taxTotal,10.8);
  assert.equal(calculateTotals([mixed],100,0).grandTotal,0);
});

test('exact split and tender amounts enforce paise at the entry boundary', () => {
  const total=paymentRowsAllocated([row(100),row(74.83)]);
  assert.equal(total,174.83);
  assert.ok(paymentRowsAreBalanced(174.83,total));
  for(const other of [174.82,174.84,174.825])assert.equal(paymentRowsAreBalanced(174.83,other),false);
  assert.equal(wholePaise(174.83),17483);
  assert.equal(wholePaise(174.825),null);
  assert.ok(Number.isNaN(paymentRowsAllocated([row('0.005'),row('174.825')])));
  assert.equal(paymentRowsAllocated([row(0.1),row(0.2)]),0.3);
});

test('saved receipt, printed split and share preserve approved and historical money', () => {
  assert.deepEqual(json(receiptGstSplit(receipt(stamped).order)),{cgst:4.16,sgst:4.17});
  const text=receiptShareText(receipt(stamped));
  for(const value of ['CGST: ₹4.16','SGST: ₹4.17','Total GST: ₹8.33','Bill total: ₹174.83','CASH: ₹174.83']) assert.ok(text.includes(value),value);
  const old={...stamped,grandTotal:174.825,gstTotal:8.325};
  delete old.roundingPolicy;delete old.cgst;delete old.sgst;
  const snapshot=receipt(old).order;
  assert.equal(snapshot.grandTotal,174.825);
  assert.equal(snapshot.grandTotal.toFixed(2),'174.82');
  assert.equal(receiptShareText(receipt(old)).includes('Bill total: ₹174.82'),true);
  const noSplit={...stamped,cgst:null,sgst:null};
  assert.equal(receiptGstSplit(receipt(noSplit).order),null);
  assert.doesNotMatch(receiptShareText(receipt(noSplit)),/CGST:/);
  assert.equal(receiptGstSplit({...stamped,gstTreatmentSnapshot:{mode:'NO_GST'}}),null);
});

test('signed offline snapshots keep their own math, including a frozen table attempt', () => {
  const canonical={baseUnitPrice:185,quantity:1,addOns:[],addOnTotal:0,taxRate:5};
  const menu=[{id:'item',canonical,request:{},name:'Item'}];
  const items=[{productId:'item',quantity:1}];
  const old={menu,discountLimit:10};
  const modern={...old,roundingPolicy};
  assert.equal(offlineTotals(old,items,10).grandTotal,174.825);
  for(const table of [undefined,{lines:[canonical]}]){
    const sums=offlineTotals(modern,items,10,table);
    assert.equal(sums.grandTotal,174.83);assert.equal(sums.taxTotal,8.33);
  }
  const small={...canonical,baseUnitPrice:0.05};
  const tiny={...modern,menu:[{...menu[0],canonical:small}]};
  const draft=['first','second'].map(orderItemId=>({orderItemId,parentProductId:'item',quantity:1}));
  assert.deepEqual(json(approvedRoundLines(tiny,draft,'r').map(line=>line.lineTax)),[0.01,0]);

  const snapshot={...modern,id:'snapshot',storeId:'store',deviceId:'till',tableWorkflowVersion:1,
    tableOwnership:{deviceId:'till',storeId:'store'},tableBoard:{complete:true,tables:[{tableId:'t',activeSessionId:'s'}]},
    tableSessions:[{id:'s',orderId:'original',lines:[canonical],total:174.825,offlineEligible:false,
      paymentAttempt:{id:'frozen',amount:174.825},recordedTotals:{grandTotal:174.825,taxTotal:8.325}}]};
  const copy=JSON.stringify(snapshot);
  const saved=projectTables(snapshot,[]).sessions.get('s').saved.order;
  assert.equal(saved.grandTotal,174.825);assert.equal(saved.taxTotal,8.325);
  assert.equal(saved.roundingPolicy,undefined);assert.equal(JSON.stringify(snapshot),copy);
});
