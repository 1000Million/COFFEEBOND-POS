import { collection, doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';
import type { AddOnGroup, FinishedGood } from '../types/menu-management';
import { definitionVersion } from './addOnDefinitions';
import { canonicalDataToken } from './storeItemConfigAdmin';
import { previewStaffRecipe, type RecipeSubstitution, type StaffOptionAssignment } from './staffRecipeOptions';

const identity = (a: StaffOptionAssignment) => JSON.stringify([a.groupId, a.optionId]);

function optionState(product: FinishedGood) {
  return { staffAddOnAssignments: product.staffAddOnAssignments || [], recipeSubstitutions: product.recipeSubstitutions || [] };
}

export async function saveStaffRecipeOption(db: Firestore, input: {
  reviewedProduct: FinishedGood;
  reviewedGroup?: AddOnGroup;
  assignment: StaffOptionAssignment;
  replacement?: RecipeSubstitution;
  remove: boolean;
  reason: string;
  actor: { uid: string; name: string };
}) {
  const { reviewedProduct, reviewedGroup, assignment, replacement, remove, actor } = input;
  const reason = input.reason.trim();
  if (!reviewedProduct.id || !actor.uid || !reason || reason.length > 300) throw Error('Enter an approval reference or change reason.');
  const key = identity(assignment);
  const productRef = doc(db, 'finishedGoods', reviewedProduct.id);
  const auditRef = doc(collection(db, 'productAddOnAudit'));
  const target = <T extends StaffOptionAssignment>(entries: T[], value?: T) =>
    [...entries.filter(entry => identity(entry) !== key), ...(value ? [value] : [])]
      .sort((a, b) => identity(a).localeCompare(identity(b)));
  const normalized = { ...assignment, storeIds: [...new Set(assignment.storeIds)].sort() };
  if (replacement && (replacement.inventoryTreatment !== 'REPLACEMENT' || identity(replacement) !== key || canonicalDataToken(replacement.storeIds.slice().sort()) !== canonicalDataToken(normalized.storeIds)))
    throw Error('The recipe and assignment must use the same option and stores.');
  const before = optionState(reviewedProduct);
  const desired = {
    staffAddOnAssignments: target(before.staffAddOnAssignments, remove ? undefined : normalized),
    recipeSubstitutions: target(before.recipeSubstitutions, remove || !replacement ? undefined : { ...replacement, ...normalized }),
  };
  return runTransaction(db, async tx => {
    const p = await tx.get(productRef);
    if (!p.exists()) throw Error('This finished good is unavailable.');
    const product = { ...p.data(), id: p.id } as FinishedGood;
    const current = optionState(product);
    if (canonicalDataToken(current) === canonicalDataToken(desired)) return { changed: false };
    if (canonicalDataToken(current) !== canonicalDataToken(before) || product.code !== reviewedProduct.code
      || product.bomVersion !== reviewedProduct.bomVersion || canonicalDataToken(product.bom) !== canonicalDataToken(reviewedProduct.bom))
      throw Error('The recipe or Staff options changed. Reopen the product and review again.');

    if (!remove) {
      const groupRecord = await tx.get(doc(db, 'addOnGroups', assignment.groupId));
      const group = groupRecord.exists() ? { ...groupRecord.data(), id: groupRecord.id } as AddOnGroup : undefined;
      if (!group || !reviewedGroup || definitionVersion(group) !== definitionVersion(reviewedGroup))
        throw Error('The option definition changed. Reopen the product and review again.');
      previewStaffRecipe(product, normalized, group, replacement);
      const stores = await Promise.all(normalized.storeIds.map(id => tx.get(doc(db, 'stores', id))));
      if (stores.some(store => !store.exists() || store.data()?.isActive !== true || store.data()?.posEnabled === false))
        throw Error('A selected store is unavailable for POS.');
      const referenceByCode = new Map((replacement?.add || []).map(row => [row.componentCode, doc(db, 'rawIngredients', row.componentCode)]));
      const ingredients = await Promise.all([...referenceByCode].map(async ([code, ref]) => [code, (await tx.get(ref)).data()] as const));
      const stockMasters = new Map(ingredients);
      if (replacement?.add.some(row => {
        const ingredient = stockMasters.get(row.componentCode);
        return ingredient?.isActive !== true || ingredient?.code !== row.componentCode
          || String(ingredient?.usageUOM || '').toUpperCase() !== row.uom;
      })) throw Error('Use the current inventory master and its native usage unit.');
    }
    tx.update(productRef, { ...desired, updatedAt: serverTimestamp(), updatedBy: actor.uid });
    tx.set(auditRef, { event: 'STAFF_RECIPE_OPTION', productId: product.id, productCode: product.code,
      groupId: assignment.groupId, optionId: assignment.optionId, before, after: desired, reason,
      changedByUid: actor.uid, changedByName: actor.name, changedAt: serverTimestamp() });
    return { changed: true };
  });
}
