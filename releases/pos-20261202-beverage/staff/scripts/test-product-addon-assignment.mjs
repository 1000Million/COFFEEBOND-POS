import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { collection,connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc, terminate, updateDoc } from 'firebase/firestore';
import { assignmentError, canAssignGroup, saveProductAssignments } from '../frontend/lib/productAddOnAssignments.ts';
import { saveAddOnDefinition } from '../frontend/lib/saveAddOnDefinition.ts';
import { posExcludesAddOns } from '../frontend/lib/addOnProductEligibility.ts';
const checkoutPackage = new URL('../../../gst-paise-rounding-20261127/candidate/functions/authorizePosAddOns/package.json',import.meta.url);
const checkoutRequire = createRequire(checkoutPackage);
const { isHardExcludedProduct, createPosAddOnAuthorizationFunction } = checkoutRequire('./posAddOnAuthorization.js');
const require = createRequire(import.meta.url);
const adminNamespace = require('firebase-admin');

const projectId = 'demo-pos-addon-assignments';
const match = /^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(match, 'Run against a dedicated loopback Firestore emulator');
const admin = adminApp({projectId});
const fixture = adminFirestore(admin);
const clients = [];
const client = uid => {
  const app = initializeApp({projectId, apiKey:'demo-test',appId:'demo-test'},uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',Number(match[1]),{mockUserToken:{sub:uid}});
  clients.push([app,db]);return db;
};
const makeOption = id => ({id,code:id,name:id,price:10,isActive:true,sortOrder:1});
const drink = {id:'DRINK_EXTRAS',name:'Drink extras',isActive:true,selectionMode:'MULTIPLE',minimumSelections:0,
  options:[makeOption('OAT'),makeOption('SHOT')]};
const second = {...drink,id:'SECOND',name:'Second'};
const ice = {id:'different_doc_id',code:'ICED_CAPPUCCINO',name:'Iced Cappuccino',isActive:true,isSellable:true,
  availableStoreIds:['STORE1'],addOnGroupIds:['OLD'],addOnOptionIdsByGroup:{OLD:['OLD_OPTION','INACTIVE']}};
const flat = {id:'FLAT',code:'FLAT',name:'Flat White',isActive:true,isSellable:true,availableStoreIds:['STORE1'],salePrice:185,taxRate:5,isAvailable:true};
const item = id => fixture.doc('finishedGoods/'+id);
const read = async id=>(await item(id).get()).data();
const actor = {uid:'admin',name:'Admin fixture'};
const counts = async()=> (await fixture.collection('productAddOnAudit').get()).size;

try {
 assert.equal((await fixture.collection('users').get()).empty,true,'Use a fresh emulator');
 const batch=fixture.batch();
 for (const [id,role] of [['admin','ADMIN'],['manager','STORE_MANAGER'],['cashier','CASHIER']]) batch.create(fixture.doc('users/'+id),{role,isActive:true,assignedStoreIds:['STORE1'],storeIds:['STORE1']});
 batch.create(fixture.doc('stores/STORE1'),{name:'Fixture',code:'STORE1',isActive:true,posEnabled:true});
 for(const g of [drink,second]) batch.create(fixture.doc('addOnGroups/'+g.id),g);
 for(const p of [ice,flat])batch.create(item(p.id),p);
 await batch.commit();
 const db=client('admin');
 const created=await saveAddOnDefinition(db,{...drink,id:'',code:'ROLE_TEST',name:'Role fixture'},null,[],[],[],actor);
 const revised=await saveAddOnDefinition(db,{...created,options:created.options.map(o=>({...o,price:12}))},created,[],[],[],actor);
 assert.equal(revised.options[0].price,12);
 assert.equal((await fixture.collection('addOnGroupAudit').get()).size,2);
 console.log('PASS active Admin created and updated a definition with two immutable audits');
 for(const code of ['HOUSE_BLEND_BEANS_250G','ALMONDS','MUSHROOM_MELT','BUTTER_COOKIE','COOKIEE','AMERICANO','PANEER_SANDWICH',
   'BUTTER_CROISSANT','V_C_BURST','ORANGE_ESPRESSO_TONIC','DOUBLE_CHOCOLATE_COOKIE','ALMOND_CROISSANT','ICED_CAPPUCCINO','CUSTOM']) {
   assert.equal(posExcludesAddOns({code}),isHardExcludedProduct({code})); assert.equal(canAssignGroup({...ice,code},drink),!isHardExcludedProduct({code}));
 }
 assert(!canAssignGroup({...ice,isSellable:false},drink));
 assert(!canAssignGroup({...ice,composite:{choiceGroupIds:['BUNDLE']}},drink));
 assert(!canAssignGroup(ice,{...drink,purpose:'COMPOSITE_CHOICE'}));
 assert(assignmentError(drink,['OAT','OAT'])); assert(assignmentError(drink,['ABSENT']));
 assert(assignmentError({...drink,selectionMode:'EXACT_DISTINCT',minimumSelections:2},['OAT']));
 assert(assignmentError({...drink,isActive:false},['OAT']));
 console.log('PASS eligible products, canonical code exclusions, composite and option limits');
 const applied = await saveProductAssignments(db,drink,'ASSIGN',['SHOT','OAT'],[ice,flat],'First assignment',actor);
 assert.deepEqual(Object.keys(applied),[ice.id,flat.id]); let saved=await read(ice.id);
 assert.deepEqual(saved.addOnGroupIds,['OLD','DRINK_EXTRAS']);assert.deepEqual(saved.addOnOptionIdsByGroup.OLD,['OLD_OPTION','INACTIVE']);
 assert.deepEqual(saved.addOnOptionIdsByGroup.DRINK_EXTRAS,['OAT','SHOT']); assert.deepEqual(saved.availableStoreIds,['STORE1']);
 assert.equal((await fixture.doc('finishedGoods/'+ice.code).get()).exists,false);assert.equal(await counts(),2);
 await saveProductAssignments(db,drink,'ASSIGN',['OAT','SHOT'],[ice,flat],'First assignment',actor);
 assert.equal(await counts(),2);
 console.log('PASS bulk first-time assignment, distinct document ID, original store and other group preserved; replay adds zero writes');
 const older=saved;
 await Promise.all([saveProductAssignments(db,drink,'ASSIGN',['SHOT'],[older],'Restrict allowed options',actor),
   saveProductAssignments(db,second,'ASSIGN',['OAT'],[older],'Attach second group',actor)]);
 saved=await read(ice.id);assert.deepEqual(saved.addOnOptionIdsByGroup.DRINK_EXTRAS,['SHOT']);
 assert.deepEqual(saved.addOnOptionIdsByGroup.SECOND,['OAT']);assert.equal(await counts(),4);
 console.log('PASS concurrent groups retain one another and each gets a reasoned audit');
 const nowFlat=await read(flat.id);
 await assert.rejects(saveProductAssignments(db,drink,'ASSIGN',['OAT'],[nowFlat,older],'Stale bulk edit',actor),/changed/);
 assert.deepEqual(await read(flat.id),nowFlat);assert.equal(await counts(),4);
 const stale={...drink,options:drink.options.map(o=>({...o,isActive:false}))};
 await assert.rejects(saveProductAssignments(db,stale,'ASSIGN',['OAT'],[saved],'Stale definitions',actor),/group changed/);
 assert.equal(await counts(),4);
 console.log('PASS stale group/option and same-product assignment cannot partially apply a reviewed bulk edit');
 await saveProductAssignments(db,drink,'REMOVE',[],[saved],'Remove only this group',actor); saved=await read(ice.id);
 assert.deepEqual(saved.addOnGroupIds,['OLD','SECOND']);assert.deepEqual(saved.addOnOptionIdsByGroup,{OLD:['OLD_OPTION','INACTIVE'],SECOND:['OAT']});
 const audits=await fixture.collection('productAddOnAudit').where('productId','==',ice.id).get();
 const removal=audits.docs.map(d=>d.data()).find(row=>row.reason==='Remove only this group');
 assert.deepEqual(removal.previousOptionIds,['SHOT']);assert.deepEqual(removal.newOptionIds,[]);assert.equal(removal.changedByUid,'admin');assert.ok(removal.changedAt);
 assert.equal(await counts(),5);console.log('PASS removal deletes both mapping fields for the group and records previous/new values');
 await assert.rejects(saveProductAssignments(db,drink,'ASSIGN',['SHOT'],[nowFlat,nowFlat],'Duplicate',actor),/twice/);
 await assert.rejects(saveProductAssignments(db,drink,'REMOVE',[],[nowFlat],' ',actor),/reason/);
 const authorizer=createPosAddOnAuthorizationFunction({admin:adminNamespace,db:fixture,region:'us-central1'});
 const groupAudit=(await getDocs(collection(db,'addOnGroupAudit'))).docs[0];
 const assignmentAudit=(await getDocs(collection(db,'productAddOnAudit'))).docs[0];
 const denied=fn=>assert.rejects(fn,e=>e.code==='permission-denied');
 for(const uid of ['manager','cashier']){
  const limited=client(uid);
  assert((await getDoc(doc(limited,'addOnGroups',drink.id))).exists());
  assert((await getDoc(doc(limited,'finishedGoods',flat.id))).exists());
  await denied(()=>saveProductAssignments(limited,drink,'REMOVE',[],[nowFlat],'Forbidden role',{uid,name:uid}));
  await denied(()=>saveAddOnDefinition(limited,{...drink,id:'',code:'UNAUTHORIZED',name:'Denied'},null,[],[],[],{uid,name:uid}));
  await denied(()=>updateDoc(doc(limited,'addOnGroups',drink.id),{isActive:false}));
  await denied(()=>updateDoc(doc(limited,'finishedGoods',flat.id),{addOnGroupIds:[]}));
  for(const c of ['addOnGroupAudit','productAddOnAudit']) await denied(()=>setDoc(doc(collection(limited,c)),{reason:'denied'}));
  const idempotencyKey=randomUUID(),orderId='POS_'+idempotencyKey;
  const extras=[{groupId:drink.id,optionId:'OAT',quantity:1}];
  const result=await authorizer.run({auth:{uid},data:{storeId:'STORE1',orderId,checkoutMode:'STANDARD_POS',checkoutSource:'POS',paymentMethod:'CASH',
    financialVersion:3,roundingPolicy:'GST_HALF_UP_PAISE_V1',discountPercent:0,
    checkoutContext:{version:1,staffUid:uid,storeId:'STORE1',originalOrderId:orderId,idempotencyKey,basketIdentity:JSON.stringify([{menuItemId:flat.id,quantity:1,addOns:extras}])},
    items:[{orderItemId:orderId+'_ITEM',parentProductId:flat.id,parentProductCode:flat.code,quantity:1,selectedAddOns:extras}]}});
  assert.equal(result.financials.grandTotal,204.75);
  assert.equal((await fixture.doc('posAddOnAuthorizations/'+result.authorizationId).get()).get('staffUid'),uid);
  console.log('PASS',uid,'read product and add-on, authorized a ₹204.75 sale with a permitted extra; denied group/product/audit management');
 }
 for(const d of [groupAudit,assignmentAudit]){
  await denied(()=>updateDoc(d.ref,{reason:'replacement'}));
  await denied(()=>deleteDoc(d.ref));
  assert.deepEqual((await getDoc(d.ref)).data(),d.data());
 }
 assert.equal((await fixture.collection('addOnGroupAudit').get()).size,2);
 console.log('PASS even Admin cannot edit or delete existing definition or assignment audits');
 assert.equal(await counts(),5);assert.deepEqual(await read(flat.id),nowFlat);
 console.log('PASS duplicate selection and missing reason rejected; deployed rules denied Manager and Cashier writes with no effects');
} finally {
 for(const [app,db] of clients){await terminate(db);await deleteApp(app);}
 await deleteAdmin(admin);
}
