'use strict';

const assert=require('node:assert/strict');
const test=require('node:test');
const path=require('node:path');
const root=path.resolve(process.env.BEVERAGE_CANDIDATE_DIR || '');
const backend=path.join(root,'backend');
const load=from=>require(path.join(backend,from));
const {effectiveRecipe,staffAddOnAssignments}=load('commitPosCheckout/recipeSubstitution.cjs');
const {canonicalizeRequestedCart}=load('commitPosCheckout/posAddOnAuthorization.js');
const {planOnlineOrderInventory}=load('commitPosCheckout/onlineOrderInventory.js');
const base=(componentCode,quantity,componentType='RAW_INGREDIENT')=>({componentCode,componentName:componentCode,componentType,uom:'ML',quantity});
const dairy=base('DAIRY',100),foam=base('DAIRY_FOAM',50,'PREP_ITEM'),espresso=base('ESPRESSO',40);
const assignment=(optionId,inventoryTreatment='REPLACEMENT')=>({groupId:'OPTIONS',optionId,inventoryTreatment,storeIds:['A']});
const rule=(choice,foamTreatment)=>({...assignment(choice),foamTreatment,foamRows:[foam],remove:foamTreatment==='RETAIN'?[dairy]:[dairy,foam],
 add:[{...base(choice,90),usage:'MILK'},...(foamTreatment==='REPLACE'?[{...base('OAT_FOAM',40),usage:'FOAM'}]:[])]});
const oat=rule('OAT','REPLACE'),soy=rule('SOY','OMIT'),almond=rule('ALMOND','RETAIN');
const product={id:'LATTE',code:'LATTE',name:'Fixture latte',isActive:true,isSellable:true,isAvailable:true,availableStoreIds:['A','B'],
 itemType:'MADE_TO_ORDER',productionMode:'MADE_TO_ORDER',prepStation:'BARISTA',salePrice:185,taxRate:5,bom:[espresso,dairy,foam],
 addOnGroupIds:['OPTIONS'],addOnOptionIdsByGroup:{OPTIONS:['VANILLA']},
 staffAddOnAssignments:[assignment('OAT'),assignment('SOY'),assignment('ALMOND'),assignment('COLD_FOAM','ADDITIVE'),assignment('EXTRA_MILK','ADDITIVE'),assignment('SIDE','ADDITIVE')],
 recipeSubstitutions:[oat,soy,almond]};
const option=(id,price=0,ingredient)=>({id,name:id,price,taxRate:5,isActive:true,...(ingredient?{inventoryItemType:'RAW_INGREDIENT',inventoryItemCode:ingredient,consumptionQuantity:20,consumptionUnit:'ML'}:{})});
const group={id:'OPTIONS',name:'Beverage options',isActive:true,minimumSelections:0,maximumSelections:null,selectionMode:'MULTIPLE',
 options:[option('OAT',50),option('SOY',50),option('ALMOND',60),option('VANILLA',75,'SYRUP'),option('COLD_FOAM',70,'COLD_FOAM'),
 option('EXTRA_MILK',20,'DAIRY'),option('SIDE',30,'DAIRY')]};
const selected=(...ids)=>ids.map(optionId=>({groupId:'OPTIONS',optionId,quantity:1}));
function canonical(ids,p=product,storeId='A',g=group) {
 return canonicalizeRequestedCart({storeId,store:{id:storeId,code:storeId,stateCode:'09'},requestedItems:[
  {orderItemId:'LINE',parentProductId:p.id,parentProductCode:p.code,quantity:1,selectedAddOns:selected(...ids)}
 ],productsById:{LATTE:p},groupsById:{OPTIONS:g},componentProductsById:{},gstConfig:{defaultGstRate:5}}).canonicalItems.LINE;
}
test('unmodified, standalone treatment, flavour, additive milk, side and foam keep base BOM',()=>{
 for(const ids of [[],['VANILLA'],['COLD_FOAM'],['EXTRA_MILK'],['SIDE']]) {
  assert.equal(canonical(ids).effectiveBom,undefined);
  if(ids.length)assert.equal(canonical(ids).addOns[0].inventoryTrackingStatus,'CONFIGURED');
 }
 assert.equal(canonical(['SIDE']).addOnTotal,30);
});
test('store-scoped alternative plus flavour, complete foam replacement, omission and intentional retention',()=>{
 const x=canonical(['OAT','VANILLA']);
 assert.equal(x.addOnTotal,125);
 assert.deepEqual(x.effectiveBom.bom.map(i=>i.componentCode),['ESPRESSO','OAT','OAT_FOAM']);
 assert.match(x.addOns.find(a=>a.optionId==='OAT').optionName,/Use replacement foam/);
 assert.deepEqual(canonical(['SOY']).effectiveBom.bom.map(i=>i.componentCode),['ESPRESSO','SOY']);
 assert.deepEqual(canonical(['ALMOND']).effectiveBom.bom.map(i=>i.componentCode),['ESPRESSO','DAIRY_FOAM','ALMOND']);
 assert.match(canonical(['ALMOND']).addOns[0].optionName,/Dairy foam retained/);
 assert.deepEqual(staffAddOnAssignments(product,'B').addOnOptionIdsByGroup,{OPTIONS:['VANILLA']});
 assert.throws(()=>canonical(['OAT'],product,'B'));
});
test('conflicting, missing, stale, shared, unauthorised quantities and double-mapped replacements reject',()=>{
 assert.throws(()=>canonical(['OAT','SOY']));
 assert.throws(()=>canonical(['OAT'],{...product,recipeSubstitutions:[]}));
 assert.throws(()=>canonical(['OAT'],{...product,bom:[{...dairy,quantity:105},foam,espresso]}));
 assert.throws(()=>canonical(['OAT'],{...product,addOnOptionIdsByGroup:{OPTIONS:['OAT','VANILLA']}}));
 assert.throws(()=>effectiveRecipe(product,[{groupId:'OPTIONS',optionId:'OAT',quantity:2}],'A'));
 assert.throws(()=>canonical(['OAT'],product,'A',{...group,options:group.options.map(o=>o.id==='OAT'?option('OAT',50,'OAT'):o)}));
});
test('stock availability applies to replacement inputs even where ordinary negative stock is allowed',async()=>{
 const docs={
  'rawIngredients/OAT':{name:'Fixture oat',usageUOM:'ML',costPerUsageUnit:1},
  'storeStock/A_RAW_INGREDIENT_OAT':{currentStock:40,unit:'ML',uom:'ML',costPerUnit:1},
 };
 const db={collection:name=>({doc:id=>({path:name+'/'+id,id})})};
 const transaction={get:async ref=>({id:ref.id,ref,exists:Object.hasOwn(docs,ref.path),data:()=>docs[ref.path]})};
 const line={lineKey:'LINE',quantity:1,finishedGood:{...product,bom:[base('OAT',90)],replacementStockCodes:['OAT'],requiresCompleteBom:true},addOns:[]};
 const input={transaction,db,admin:{firestore:{FieldValue:{serverTimestamp:()=>0}}},store:{id:'A',name:'Fixture',inventoryPolicy:'ALLOW_NEGATIVE_DEFER_BOM'},
 orderId:'ORDER',orderNumber:'BILL',orderType:'TAKEAWAY',businessDate:'20261202',staff:{uid:'QA',name:'Fixture'},
 lines:[line],requireAvailableStock:false,deferIncompleteBom:true};
 const result=await planOnlineOrderInventory(input);
 assert(result.blockers.some(b=>b.blockerType==='INSUFFICIENT_STOCK'&&b.requiredQuantity===90));
 assert.deepEqual(result.stockUpdates,[]);assert.deepEqual(result.movementPayloads,[]);
});
