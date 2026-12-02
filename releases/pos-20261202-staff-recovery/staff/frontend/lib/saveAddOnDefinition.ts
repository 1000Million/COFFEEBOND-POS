import { collection, doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';
import type { AddOnGroup, FinishedGood } from '../types/menu-management';
import { definitionData, definitionVersion, inventoryChoice, type InventoryChoice } from './addOnDefinitions';

import { activePosMenuCategories, resolvePosMenuTaxonomy } from './posMenuTaxonomy';
import type { PosMenuCategoryDefinition } from './posMenuNavigation';

export async function saveAddOnDefinition(db:Firestore, draft:AddOnGroup, original:AddOnGroup|null,
  catalog:InventoryChoice[], products:FinishedGood[], categories:PosMenuCategoryDefinition[], actor:{uid:string;name:string}) {
  const data=definitionData(draft,original,catalog,products,categories);
  const groupRef=doc(db,'addOnGroups',data.id);
  const auditRef=doc(collection(db,'addOnGroupAudit'));
  const refs=new Map<string,ReturnType<typeof doc>>();
  for (const option of data.options) {
    if (option.inventoryItemType) {
      const choice=catalog.find(c=>c.type===option.inventoryItemType && c.code===option.inventoryItemCode)!;
      const ref=doc(db,choice.type==='PREP_ITEM'?'prepItems':'rawIngredients',choice.id); refs.set(ref.path,ref);
    }
    if (option.standaloneFinishedGoodId) {
      const ref=doc(db,'finishedGoods',option.standaloneFinishedGoodId); refs.set(ref.path,ref);
    }
  }
  await runTransaction(db,async tx=>{
    const saved=await tx.get(groupRef);
    const liveGroup = saved.exists() ? { ...saved.data(), id: saved.id } as AddOnGroup : null;
    const desired = { ...original, ...data };
    if (liveGroup && definitionVersion(liveGroup) === definitionVersion(desired)) return;
    if (!original && liveGroup) throw new Error('This group code already exists.');
    if (original && (!liveGroup || definitionVersion(liveGroup) !== definitionVersion(original)))
      throw new Error('Another admin changed this group. Reload add-ons before editing it again.');
    const live=await Promise.all([...refs.values()].map(ref=>tx.get(ref)));
    const choices:InventoryChoice[]=[], goods:FinishedGood[]=[];
    for (const record of live) {
      if (!record.exists()) throw new Error('A linked inventory item or Finished Good was removed. Reload add-ons.');
      if (record.ref.parent.id==='finishedGoods') goods.push({...record.data(),id:record.id} as FinishedGood);
      else {
        const choice=inventoryChoice(record.id,record.data(),record.ref.parent.id==='prepItems');
        if (choice) choices.push(choice);
      }
    }
    let currentCategories=categories;
    if (goods.length) {
      const taxonomy=await tx.get(doc(db,'appSettings','posMenuTaxonomy'));
      currentCategories=activePosMenuCategories(resolvePosMenuTaxonomy(taxonomy.data()).taxonomy);
    }
    definitionData(draft,original,choices,goods,currentCategories);
    tx.set(groupRef,{...data,updatedBy:actor.uid,updatedAt:serverTimestamp(),...(!original?{createdAt:serverTimestamp()}: {})},{merge:true});
    tx.set(auditRef,{groupId:data.id,groupName:data.name,action:original?'UPDATE':'CREATE',optionCount:data.options.length,
      before:original ? {name:original.name,description:original.description??'',isActive:original.isActive!==false,
        selectionMode:original.selectionMode??null,minimumSelections:original.minimumSelections??0,maximumSelections:original.maximumSelections??null,options:original.options}:null,
      after:data,changedBy:actor.uid,changedByName:actor.name,changedAt:serverTimestamp()});
  });
  return {...original,...data};
}
