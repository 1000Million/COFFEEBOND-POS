import type { AddOnGroup, BOMComponent, FinishedGood } from '../types/menu-management';
import { normalizeAddOnOptionIdsByGroup, uniqueAddOnGroupIds } from './addOns';

export type StaffOptionAssignment = { groupId: string; optionId: string; storeIds: string[]; inventoryTreatment: 'ADDITIVE' | 'REPLACEMENT' };
export type RecipeRow = Pick<BOMComponent, 'componentType' | 'componentCode' | 'componentName' | 'quantity' | 'uom'>;
export type ReplacementInput = RecipeRow & { usage: 'MILK' | 'FOAM' };
export type FoamTreatment = 'RETAIN' | 'OMIT' | 'REPLACE';
export type RecipeSubstitution = StaffOptionAssignment & {
  foamTreatment: FoamTreatment;
  foamRows: RecipeRow[];
  remove: RecipeRow[];
  add: ReplacementInput[];
};
type OptionProduct = Pick<FinishedGood, 'addOnGroupIds' | 'addOnOptionIdsByGroup' | 'staffAddOnAssignments'>;

export function staffAddOnFields(product: OptionProduct, storeId: string) {
  const addOnGroupIds = uniqueAddOnGroupIds(product.addOnGroupIds);
  const allowed = new Map(Object.entries(normalizeAddOnOptionIdsByGroup(product.addOnOptionIdsByGroup)));
  for (const entry of Array.isArray(product.staffAddOnAssignments) ? product.staffAddOnAssignments : []) {
    if (!entry || !Array.isArray(entry.storeIds) || !entry.storeIds.includes(storeId)) continue;
    if (!addOnGroupIds.includes(entry.groupId)) addOnGroupIds.push(entry.groupId);
    const ids = allowed.get(entry.groupId) || [];
    if (!ids.includes(entry.optionId)) ids.push(entry.optionId);
    allowed.set(entry.groupId, ids);
  }
  return { addOnGroupIds, addOnOptionIdsByGroup: Object.fromEntries(allowed) };
}

export function foamInstruction(treatment: FoamTreatment) {
  if (treatment === 'RETAIN') return 'Dairy foam retained';
  if (treatment === 'OMIT') return 'Omit dairy foam';
  return 'Use replacement foam';
}

export function recipeRowKey(row: RecipeRow) {
  return JSON.stringify([row.componentType, row.componentCode, row.uom, row.quantity]);
}

export function recipeRow(row: RecipeRow): RecipeRow {
  return { componentType: row.componentType, componentCode: row.componentCode,
    componentName: row.componentName || row.componentCode, uom: row.uom, quantity: row.quantity };
}

export function previewStaffRecipe(product: FinishedGood, assignment: StaffOptionAssignment,
  group: AddOnGroup | undefined, rule?: RecipeSubstitution) {
  const option = group?.options.find(option => option.id === assignment.optionId && option.isActive);
  if (product.isActive !== true || product.isSellable !== true || product.isAvailable === false || product.composite)
    throw Error('Choose an active, available ordinary finished good.');
  if (!group?.isActive || group.id !== assignment.groupId || !option || group.purpose === 'COMPOSITE_CHOICE'
    || group.selectionMode === 'EXACT_DISTINCT' || group.isRequired || (group.minimumSelections || 0) > 0)
    throw Error('Choose an active option from an optional ordinary add-on group.');
  if (product.addOnOptionIdsByGroup?.[assignment.groupId]?.includes(assignment.optionId))
    throw Error('This product already offers the option through its shared assignment. Use a separate Staff-only option.');
  if (!assignment.storeIds.length || assignment.storeIds.some(id => !product.availableStoreIds.includes(id)))
    throw Error('Choose one or more stores assigned to this product.');

  const hasInventory = option.inventoryItemType && option.inventoryItemCode && option.consumptionUnit
    && Number(option.consumptionQuantity) > 0;
  if ((assignment.inventoryTreatment === 'REPLACEMENT') !== Boolean(rule)) throw Error('The option and recipe treatment must agree.');
  if (!rule) {
    if (!hasInventory) throw Error('Configure the approved additive quantity and inventory mapping in Add-ons first.');
    return { option, bom: product.bom, added: [`${option.inventoryItemCode} · ${option.consumptionQuantity} ${option.consumptionUnit}`] };
  }
  if (hasInventory) throw Error('Remove the positive consumption mapping from this replacement option before assigning it.');
  if (product.itemType === 'NO_STOCK' || product.productionMode === 'NO_STOCK'
    || !(product.itemType === 'MADE_TO_ORDER' || ['MADE_TO_ORDER','ASSEMBLED_TO_ORDER'].includes(product.productionMode || '')))
    throw Error('Choose a finished good with a made-to-order recipe.');
  const keys = (rows: RecipeRow[]) => new Set(rows.map(recipeRowKey));
  const removed = keys(rule.remove);
  const foam = keys(rule.foamRows);
  if (!foam.size || !removed.size || ![...removed].some(key => !foam.has(key))
    || [...new Set([...removed, ...foam])].some(key => product.bom.filter(row => recipeRowKey(row) === key).length !== 1)
    || [...foam].some(key => removed.has(key) !== (rule.foamTreatment !== 'RETAIN')))
    throw Error('Identify the exact milk and foam rows in the current BOM. Use the selected foam treatment.');
  if (!rule.add.some(row => row.usage === 'MILK')
    || rule.add.some(row => row.usage === 'FOAM') !== (rule.foamTreatment === 'REPLACE')
    || rule.add.some(row => row.componentType !== 'RAW_INGREDIENT' || !row.componentCode || !row.uom
      || !Number.isFinite(row.quantity) || row.quantity <= 0 || rule.remove.some(base => base.componentCode === row.componentCode)))
    throw Error('Choose approved positive raw-stock doses for liquid milk and for replacement foam when selected.');
  const bom = [...product.bom.filter(row => !removed.has(recipeRowKey(row))), ...rule.add];
  return { option, bom, added: [] };
}
