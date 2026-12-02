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

/** Server-owned per-serving recipe. Replacement inputs are measured raw-stock rows.
 * A prepared component can be removed in full. Any replacement foam uses its approved raw dose.
 */
function effectiveRecipe(product, addOns, storeId) {
  if (product.recipeSubstitutions === undefined) return undefined;
  const rules = product.recipeSubstitutions;
  const invalid = () => { throw new Error('The selected milk replacement needs a reviewed product recipe.'); };
  if (!Array.isArray(rules)) invalid();
  const selected = [];
  for (const modifier of addOns) {
    const matches = rules.filter(rule => rule && rule.groupId === modifier.groupId && rule.optionId === modifier.optionId);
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
  return [...product.bom.filter((_, index) => !removed.has(index)), ...additions];
}

function withEffectiveRecipe(product, bom) {
  return bom === undefined ? product : { ...product, bom, requiresCompleteBom: true };
}

module.exports = { effectiveRecipe, withEffectiveRecipe };
