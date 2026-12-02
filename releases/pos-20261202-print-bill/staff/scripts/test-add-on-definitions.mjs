// Local admin form and persistence invariants. No Firebase connections.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

const root=fileURLToPath(new URL('..',import.meta.url));
const bundle=await build({absWorkingDir:root,entryPoints:['frontend/lib/addOnDefinitions.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {definitionData,definitionVersion,eligibleStandalone,inventoryChoice,emptyGroup,emptyOption}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const raw=inventoryChoice('raw-doc',{name:'Oat milk',code:'OAT_ML',usageUOM:'ML',isActive:true},false);
const extra={id:'shot-doc',code:'EXTRA_SHOT',name:'Extra shot',isActive:true,isSellable:true,availableStoreIds:['test-store'],salePrice:30,itemType:'DIRECT_STOCK',prepStation:'BARISTA',posCategoryCode:'SPECIALTY_DRINKS'};
const option={...emptyOption(1),code:'oat',name:'Oat milk',price:12.5,inventoryItemType:'RAW_INGREDIENT',inventoryItemCode:raw.code,consumptionUnit:'ML',consumptionQuantity:50};
const draft={...emptyGroup(),code:'DRINK_EXTRAS',name:'Drink extras',description:'Optional extras',options:[option]};
const save=(g,p=null)=>definitionData(g,p,[raw],[extra]);

test('creates stable membership and saves a price or availability change without dropping unrelated option data',()=>{
  const data=save(draft);
  assert.equal(data.id,'DRINK_EXTRAS');assert.equal(data.options[0].id,'OAT');assert.equal(data.options[0].code,'OAT');
  const existing={...data,options:[{...data.options[0],id:'legacy-oid',code:'old-code',attribute:'VEG',customMetadata:{x:1}}]};
  const edited=save({...existing,options:[{...existing.options[0],isActive:false,price:14}]},existing);
  assert.deepEqual(edited.options[0],{...existing.options[0],isActive:false,price:14});
  assert.throws(()=>save({...existing,options:[]},existing),/Deactivate saved options/);
  assert.equal(definitionVersion({...existing,updatedAt:'new'}),definitionVersion(existing));
  assert.notEqual(definitionVersion(existing),definitionVersion(edited));
});
test('requires unique codes and valid numeric bounds and money',()=>{
  for(const g of [{...draft,name:'   '},{...draft,code:'bad/path'},{...draft,options:[option,{...option,code:'OaT'}]},
    {...draft,minimumSelections:-1},{...draft,minimumSelections:2,maximumSelections:1},{...draft,minimumSelections:0.5},
    {...draft,minimumSelections:21},{...draft,selectionMode:'SINGLE',maximumSelections:null},{...draft,maximumSelections:0}])
    assert.throws(()=>save(g));
  for(const patch of [{price:NaN},{price:-1},{price:0.005},{price:Infinity},{sortOrder:1.4},{name:''},{code:'a/b'}])
    assert.throws(()=>save({...draft,options:[{...option,...patch}]}));
  assert.equal(save({...draft,minimumSelections:1,maximumSelections:1,selectionMode:'SINGLE'}).isRequired,true);
});
test('validates catalog type, active item, native unit, ambiguity and positive exact consumption',()=>{
  const invalid=[{inventoryItemCode:'MISSING'},{inventoryItemType:'PACKAGING'},{consumptionQuantity:0},{consumptionUnit:'L'}];
  for(const patch of invalid)assert.throws(()=>save({...draft,options:[{...option,...patch}]}));
  assert.throws(()=>definitionData(draft,null,[raw,{...raw,id:'other-doc'}],[extra]));
  assert.equal(inventoryChoice('old',{code:'OLD',usageUOM:'ML',isActive:false},false),null);
  assert.equal(inventoryChoice('cup',{name:'Cup',code:'CUP',usageUOM:'PCS',isActive:true,category:'Packaging'},false).type,'PACKAGING');
  assert.equal(inventoryChoice('mix',{code:'MIX',outputUOM:'G',isActive:true},true).unit,'G');
});
test('links standalone finished goods by document ID without storing another stock, KOT or pricing instruction',()=>{
  assert(eligibleStandalone(extra));
  for(const patch of [{isActive:false},{availableStoreIds:[]},{isSellable:false},{salePrice:NaN},{posCategoryCode:'UNKNOWN'},{itemType:'INVALID'}])
    assert.equal(eligibleStandalone({...extra,...patch}),false);
  const linked=save({...draft,options:[{...option,standaloneFinishedGoodId:extra.id}]});
  const {standaloneFinishedGoodId,...rest}=linked.options[0];
  assert.equal(standaloneFinishedGoodId,'shot-doc');assert.deepEqual(rest,save(draft).options[0]);
  assert.throws(()=>save({...draft,options:[{...option,standaloneFinishedGoodId:extra.code}]}));
});
test('ordinary editor cannot rewrite composite references or an exact-distinct choice',()=>{
  assert.throws(()=>save({...draft,purpose:'COMPOSITE_CHOICE'}),/composite/);
  assert.throws(()=>save({...draft,selectionMode:'EXACT_DISTINCT'}),/composite/);
});
