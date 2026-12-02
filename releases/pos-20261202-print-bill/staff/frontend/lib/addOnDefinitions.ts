import type { AddOnGroup, AddOnInventoryItemType, AddOnOption, FinishedGood } from '../types/menu-management';

import { classifyPosMenuItemWithCategories, POS_MENU_CATEGORIES, type PosMenuCategoryDefinition } from './posMenuNavigation';

export type InventoryChoice = {
  id: string; type: AddOnInventoryItemType; code: string; name: string; unit: string;
};

export function inventoryChoice(id: string, data: Record<string, any>, prep: boolean): InventoryChoice | null {
  if (data.isActive !== true || !data.code) return null;
  const unit = String((prep ? data.outputUOM : data.usageUOM) || '').trim();
  if (!unit) return null;
  return {id, code:data.code, name:data.name || data.code, unit,
    type:prep ? 'PREP_ITEM' : String(data.category || '').toUpperCase().includes('PACKAGING') ? 'PACKAGING' : 'RAW_INGREDIENT'};
}

export function eligibleStandalone(product: FinishedGood, categories:PosMenuCategoryDefinition[]=POS_MENU_CATEGORIES) {
  return product.isActive === true && product.isSellable === true && !!product.code?.trim()
    && !!product.availableStoreIds?.length && Number.isFinite(product.salePrice) && product.salePrice >= 0
    && classifyPosMenuItemWithCategories(product,categories).isClassified
    && ['BARISTA','KITCHEN','BOTH','NONE'].includes(product.prepStation)
    && ['DIRECT_STOCK','MADE_TO_ORDER','NO_STOCK'].includes(product.itemType);
}

export const emptyGroup = (): AddOnGroup => ({
  id:'', code:'', name:'', description:'', selectionMode:'MULTIPLE', minimumSelections:0,
  maximumSelections:null, isRequired:false, isActive:true, options:[],
});

export const emptyOption = (sortOrder: number): AddOnOption => ({
  id:'', code:'', name:'', price:0, sortOrder, isActive:true,
});

const validCode = (value:string) => /^[A-Z0-9][A-Z0-9_-]{0,79}$/.test(value);

export function definitionData(draft:AddOnGroup, original:AddOnGroup | null, catalog:InventoryChoice[], products:FinishedGood[], categories:PosMenuCategoryDefinition[]=POS_MENU_CATEGORIES) {
  const name=draft.name.trim();
  if (!name) throw new Error('Enter a group name.');
  if (draft.purpose==='COMPOSITE_CHOICE' || draft.selectionMode==='EXACT_DISTINCT') throw new Error('Use the composite product workflow for this choice group.');
  const id=original?.id || (draft.code || '').trim().toUpperCase();
  if (!id || (!original && !validCode(id))) throw new Error('Enter a group code of up to 80 letters, numbers, underscores or hyphens.');
  const min=draft.minimumSelections ?? 0, max=draft.maximumSelections ?? null;
  if (!Number.isSafeInteger(min) || min<0 || (max!==null && (!Number.isSafeInteger(max) || max<1 || max<min)))
    throw new Error('Use whole selection limits. Maximum must be at least 1 and at least the minimum.');
  if (draft.selectionMode==='SINGLE' && (min>1 || max!==1)) throw new Error('A single-choice group must have a maximum of one.');
  const ids=new Set<string>(), codes=new Set<string>();
  const existing=new Map(original?.options.map(option=>[option.id,option]));
  const options=draft.options.map((input,index)=>{
    const prior=existing.get(input.id);
    const code=prior ? prior.code || prior.id : input.code.trim().toUpperCase();
    const optionId=prior ? prior.id : code;
    if (!prior && !validCode(code)) throw new Error('Each new option needs a code of up to 80 letters, numbers, underscores or hyphens.');
    if (ids.has(optionId.toUpperCase()) || codes.has(code.toUpperCase())) throw new Error('Option IDs and codes must be unique within the group.');
    ids.add(optionId.toUpperCase()); codes.add(code.toUpperCase());
    if (!input.name.trim()) throw new Error(`Enter the name of option ${index+1}.`);
    if (!Number.isFinite(input.price) || input.price<0 || Math.round(input.price*100)/100!==input.price) throw new Error(`Enter a non-negative price in whole paise for ${input.name}.`);
    if (!Number.isSafeInteger(input.sortOrder ?? 0) || (input.sortOrder ?? 0)<0) throw new Error('Display order must be a non-negative whole number.');
    if (input.taxRate!=null && (!Number.isFinite(input.taxRate) || input.taxRate<0 || input.taxRate>100)) throw new Error('Enter a GST rate between 0 and 100.');
    const result:AddOnOption={...input,id:optionId,code,name:input.name.trim(),sortOrder:input.sortOrder ?? 0,isActive:input.isActive!==false};
    if (input.inventoryItemType) {
      const matches=catalog.filter(choice=>choice.type===input.inventoryItemType && choice.code===input.inventoryItemCode);
      if (matches.length!==1 || matches[0].unit.toUpperCase()!==input.consumptionUnit?.toUpperCase())
        throw new Error(`Select an active inventory item with its usage unit for ${input.name}.`);
      if (!Number.isFinite(input.consumptionQuantity) || !(input.consumptionQuantity!>0)) throw new Error(`Set a positive consumption quantity for ${input.name}.`);
      result.consumptionUnit=matches[0].unit;
    } else {
      if (input.inventoryItemCode || input.consumptionQuantity || input.consumptionUnit) throw new Error(`Finish or clear the inventory mapping for ${input.name}.`);
      delete result.inventoryItemType; delete result.inventoryItemCode; delete result.consumptionQuantity; delete result.consumptionUnit;
    }
    if (input.standaloneFinishedGoodId!==undefined && !products.some(p=>p.id===input.standaloneFinishedGoodId && eligibleStandalone(p,categories)))
      throw new Error(`Choose a sellable, store-scoped Finished Good for ${input.name}.`);
    return Object.fromEntries(Object.entries(result).filter(([,value])=>value!==undefined)) as AddOnOption;
  });
  if (original?.options.some(option=>!ids.has(option.id.toUpperCase()))) throw new Error('Deactivate saved options to preserve their IDs.');
  // The checkout accepts at most 40 distinct selections and 20 units per option.
  const activeCount=options.filter(option=>option.isActive).length;
  if (draft.isActive!==false && min>Math.min(40,activeCount)*20)
    throw new Error('The required minimum exceeds the quantity available from active options.');
  if (max!==null && max>800) throw new Error('The maximum exceeds the checkout limit of 800 units.');
  return {id,code:original?.code || id,name,description:(draft.description || '').trim(),selectionMode:draft.selectionMode || 'MULTIPLE',
    minimumSelections:min,maximumSelections:max,isRequired:min>0,isActive:draft.isActive!==false,options};
}

// Ignore bookkeeping fields and Firestore map-key order when detecting concurrent edits.
export function definitionVersion(group:AddOnGroup) {
  return JSON.stringify([group.code,group.name,group.description,group.isActive,group.isRequired,group.minimumSelections,
    group.maximumSelections,group.selectionMode,group.purpose,group.options], (_key,value)=>
      value && typeof value==='object' && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])) : value);
}
