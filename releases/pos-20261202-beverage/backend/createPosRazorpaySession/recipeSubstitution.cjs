'use strict';

const stockedReplacementTypes = new Set(['RAW_INGREDIENT']);
const replaceableTypes = new Set(['RAW_INGREDIENT', 'PREP_ITEM']);

function validRow(row, types) {
  return row && types.has(row.componentType)
    && typeof row.componentCode === 'string' && /^[A-Z0-9_-]{1,120}$/.test(row.componentCode)
    && typeof row.uom === 'string' && /^[A-Z]{1,12}$/.test(row.uom)
    && Number.isFinite(row.quantity) && row.quantity > 0;
}

function sameComponent(left, right) {
  return left?.componentType === right.componentType && left.componentCode === right.componentCode
    && left.uom === right.uom && left.quantity === right.quantity;
}

// These assignments intentionally live outside the fields used by customer publication and checkout.
function staffAddOnAssignments(product, storeId) {
  const addOnGroupIds = Array.isArray(product.addOnGroupIds) ? [...product.addOnGroupIds] : [];
  const allowed = new Map(Object.entries(product.addOnOptionIdsByGroup || {}));
  const privateOptions = Array.isArray(product.staffAddOnAssignments) ? product.staffAddOnAssignments : [];
  for (const assignment of privateOptions) {
    if (!assignment || typeof assignment.groupId !== 'string' || typeof assignment.optionId !== 'string'
        || !Array.isArray(assignment.storeIds) || !assignment.storeIds.includes(storeId)) continue;
    const { groupId, optionId } = assignment;
    const current = allowed.get(groupId);
    if (!addOnGroupIds.includes(groupId)) addOnGroupIds.push(groupId);
    allowed.set(groupId, [...new Set([...(Array.isArray(current) ? current : []), optionId])]);
  }
  return { addOnGroupIds, addOnOptionIdsByGroup: Object.fromEntries(allowed) };
}

function foamInstruction(value) {
  if (value === 'RETAIN') return 'Dairy foam retained';
  if (value === 'OMIT') return 'Omit dairy foam';
  if (value === 'REPLACE') return 'Use replacement foam';
  return '';
}

/** Server-owned per-serving recipe. Replacement inputs are measured raw-stock rows.
 * A prepared component can be removed in full. Any replacement foam uses its approved raw dose.
 */
function effectiveRecipe(product, addOns, storeId) {
  const rules = product.recipeSubstitutions ?? [];
  const invalid = () => { throw new Error('The selected milk replacement needs a reviewed product recipe.'); };
  if (!Array.isArray(rules)) invalid();
  const selected = [];
  for (const modifier of addOns) {
    const matches = rules.filter(rule => rule && rule.groupId === modifier.groupId && rule.optionId === modifier.optionId);
    const privateOptions = Array.isArray(product.staffAddOnAssignments) ? product.staffAddOnAssignments : [];
    const assigned = privateOptions.filter(a => a?.groupId === modifier.groupId && a.optionId === modifier.optionId
      && Array.isArray(a.storeIds) && a.storeIds.includes(storeId));
    if (assigned.length > 1) invalid();
    if (assigned[0]?.inventoryTreatment === 'REPLACEMENT' && matches.length !== 1) invalid();
    if (assigned[0]?.inventoryTreatment === 'ADDITIVE' && (matches.length || modifier.inventoryTrackingStatus !== 'CONFIGURED')) invalid();
    if (assigned.length && !['ADDITIVE','REPLACEMENT'].includes(assigned[0].inventoryTreatment)) invalid();
    if (matches.length) selected.push(...matches.map(rule => ({ rule, modifier })));
  }
  if (!selected.length) return undefined;
  if (selected.length !== 1 || !Array.isArray(product.bom) || !product.bom.length
      || product.itemType === 'NO_STOCK' || product.productionMode === 'NO_STOCK'
      || !(product.itemType === 'MADE_TO_ORDER' || ['MADE_TO_ORDER', 'ASSEMBLED_TO_ORDER'].includes(product.productionMode))) invalid();
  const [{ rule, modifier }] = selected;
  if (modifier.quantity !== 1 || modifier.inventoryTrackingStatus === 'CONFIGURED'
      || !Array.isArray(rule.storeIds) || !rule.storeIds.includes(storeId)
      || !Array.isArray(rule.remove) || !rule.remove.length
      || !Array.isArray(rule.add) || !rule.add.length) invalid();

  // A shared option must remain additive on the customer backend. Replacement authoring
  // requires a Staff-only assignment of the same option identity for this exact store.
  if (product.addOnOptionIdsByGroup?.[rule.groupId]?.includes(rule.optionId)
      || !Array.isArray(product.staffAddOnAssignments) || rule.inventoryTreatment !== 'REPLACEMENT'
      || !product.staffAddOnAssignments.some(a => a?.inventoryTreatment === 'REPLACEMENT' && a.groupId === rule.groupId && a.optionId === rule.optionId && a.storeIds?.includes(storeId))) invalid();
  const instruction = foamInstruction(rule.foamTreatment);
  const foamRows = rule.foamRows;
  if (!instruction || !Array.isArray(foamRows) || !foamRows.length || foamRows.some(row =>
    !validRow(row, replaceableTypes) || product.bom.filter(base => sameComponent(base, row)).length !== 1)) invalid();
  const foamRemoved = foamRows.every(row => rule.remove.some(removal => sameComponent(removal, row)));
  const anyFoamRemoved = foamRows.some(row => rule.remove.some(removal => sameComponent(removal, row)));
  const milkRemoved = rule.remove.some(row => !foamRows.some(foam => sameComponent(foam, row)));
  if (!milkRemoved || (rule.foamTreatment === 'RETAIN' ? anyFoamRemoved : !foamRemoved)
      || !rule.add.some(row => row?.usage === 'MILK')
      || rule.add.some(row => !['MILK','FOAM'].includes(row?.usage))
      || rule.add.some(row => row.usage === 'FOAM') !== (rule.foamTreatment === 'REPLACE')) invalid();

  const removed = new Set();
  for (const row of rule.remove) {
    if (!validRow(row, replaceableTypes)) invalid();
    const matches = product.bom.flatMap((component, index) => sameComponent(component, row) ? [index] : []);
    if (matches.length !== 1 || removed.has(matches[0])) invalid();
    removed.add(matches[0]);
  }
  const additions = rule.add.map(row => {
    if (!validRow(row, stockedReplacementTypes)
        || rule.remove.some(base => base.componentCode === row.componentCode)) invalid();
    return {
      componentType: row.componentType,
      componentCode: row.componentCode,
      componentName: row.componentName || row.componentCode,
      uom: row.uom,
      quantity: row.quantity,
    };
  });
  modifier.optionName = `${modifier.optionName} · ${instruction}`;
  return {
    bom: [...product.bom.filter((_, index) => !removed.has(index)), ...additions],
    replacementStockCodes: [...new Set(additions.map(row => row.componentCode))].sort(),
  };
}

function withEffectiveRecipe(product, recipe) {
  return recipe === undefined ? product : { ...product, ...recipe, requiresCompleteBom: true };
}

module.exports = { effectiveRecipe, staffAddOnAssignments, withEffectiveRecipe };
