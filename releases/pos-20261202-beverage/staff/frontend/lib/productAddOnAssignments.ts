import { collection, deleteField, doc, FieldPath, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';
import { definitionVersion } from './addOnDefinitions';
import { posExcludesAddOns } from './addOnProductEligibility';
import type { AddOnGroup, FinishedGood } from '../types/menu-management';

export type AssignmentFields = Pick<FinishedGood, 'addOnGroupIds' | 'addOnOptionIdsByGroup'>;
export type AssignmentMode = 'ASSIGN' | 'REMOVE';

export function currentAssignment(product: AssignmentFields, groupId: string) {
  const options = product.addOnOptionIdsByGroup;
  return {
    occurrences: (product.addOnGroupIds || []).filter(id => id === groupId).length,
    hasOptions: !!options && Object.hasOwn(options, groupId),
    optionIds: Array.isArray(options?.[groupId]) ? [...options[groupId]].sort() : [],
  };
}

export function canAssignGroup(product: FinishedGood, group: AddOnGroup) {
  if (product.isActive !== true || product.isSellable !== true || !group.id || posExcludesAddOns(product)) return false;
  return group.purpose === 'COMPOSITE_CHOICE'
    ? product.composite?.choiceGroupIds?.includes(group.id) === true
    : !product.composite;
}

export function assignmentError(group: AddOnGroup, ids: string[]): string | undefined {
  if (group.isActive !== true) return 'Activate the group before assigning options.';
  if (!ids.length) return 'Select at least one permitted option.';
  if (new Set(ids).size !== ids.length) return 'Each permitted option must appear only once.';
  const options = ids.map(id => group.options.find(option => option.id === id && option.isActive === true));
  if (options.some(option => !option)) return 'A selected option is missing or inactive. Review the saved group.';
  if ((group.minimumSelections || 0) > Math.min(ids.length, 40) * 20) {
    return 'Allow enough options to meet the required quantity at checkout.';
  }
  if (group.selectionMode === 'EXACT_DISTINCT' && ids.length < (group.minimumSelections || 0)) {
    return 'Allow enough distinct options to meet the required selection count.';
  }
  if (group.purpose === 'COMPOSITE_CHOICE') {
    const components = options.map(option => option?.finishedGoodComponent);
    if (components.some(component => !component?.finishedGoodId || !component.finishedGoodCode ||
      !Number.isInteger(component.quantity) || component.quantity < 1 || component.quantity > 100)) {
      return 'A selected component choice needs a valid Finished Good reference.';
    }
    if (group.selectionMode === 'EXACT_DISTINCT' && new Set(components.map(c => c!.finishedGoodId)).size !== ids.length) {
      return 'Each distinct component choice needs a different Finished Good.';
    }
  }
}

export function assignmentMatches(current: ReturnType<typeof currentAssignment>, mode: AssignmentMode, ids: string[]) {
  if (mode === 'REMOVE') return current.occurrences === 0 && !current.hasOptions;
  return current.occurrences === 1 && current.hasOptions &&
    JSON.stringify(current.optionIds) === JSON.stringify([...ids].sort());
}

// The review captures the selected group only. Concurrent edits to another group on the same product survive a retry.
export async function saveProductAssignments(db: Firestore, group: AddOnGroup, mode: AssignmentMode, ids: string[],
  reviewedProducts: FinishedGood[], reason: string, actor: { uid: string; name: string }) {
  if (!group.id || !actor.uid || !reason.trim() || reason.trim().length > 300) throw new Error('Enter a change reason of up to 300 characters.');
  if (!reviewedProducts.length || reviewedProducts.length > 250) throw new Error('Review 1–250 changed products per save.');
  const groupId = group.id;
  const nextIds = [...ids].sort();
  const refs = reviewedProducts.map(product => {
    if (!product.id) throw new Error('A product is missing its saved document ID.');
    return doc(db, 'finishedGoods', product.id);
  });
  if (new Set(refs.map(ref => ref.id)).size !== refs.length) throw new Error('A product appears twice in this review.');

  return runTransaction(db, async tx => {
    const [groupDoc, products] = await Promise.all([tx.get(doc(db, 'addOnGroups', groupId)), Promise.all(refs.map(ref => tx.get(ref)))]);
    if (!groupDoc.exists()) throw new Error('The group is no longer available.');
    const savedGroup = { ...groupDoc.data(), id: groupDoc.id } as AddOnGroup;
    if (definitionVersion(savedGroup) !== definitionVersion(group)) throw new Error('The group changed. Reopen Add-ons and review the latest options.');
    if (mode === 'ASSIGN') {
      const error = assignmentError(savedGroup, nextIds);
      if (error) throw new Error(error);
    }

    const updates: Record<string, AssignmentFields> = {};
    for (const [index, snapshot] of products.entries()) {
      if (!snapshot.exists()) throw new Error('A selected product is no longer available.');
      const product = { ...snapshot.data(), id: snapshot.id } as FinishedGood;
      if (product.isActive !== true || product.isSellable !== true) throw new Error(`${product.code} is no longer active and sellable.`);
      if (mode === 'ASSIGN' && !canAssignGroup(product, savedGroup)) throw new Error(`${group.name} is incompatible with ${product.code}.`);
      if (mode === 'REMOVE' && product.composite?.choiceGroupIds?.includes(groupId)) {
        throw new Error(`${product.code} requires this group in its component definition.`);
      }
      if (mode === 'ASSIGN' && product.staffAddOnAssignments?.some(
        option => option.groupId === groupId && nextIds.includes(option.optionId),
      )) throw Error('A Staff-only option cannot be added to a shared assignment. Remove the Staff rule first.');
      const previous = currentAssignment(product, groupId);
      const groupIds = [...(product.addOnGroupIds || [])];
      const optionMap = { ...(product.addOnOptionIdsByGroup || {}) };
      updates[product.id!] = { addOnGroupIds: groupIds, addOnOptionIdsByGroup: optionMap };
      if (assignmentMatches(previous, mode, nextIds)) continue;
      const reviewed = reviewedProducts[index];
      if (product.code !== reviewed.code || product.name !== reviewed.name ||
        JSON.stringify(currentAssignment(reviewed, groupId)) !== JSON.stringify(previous)) {
        throw new Error(`The assignment for ${product.code} changed. Reopen Add-ons and review it again.`);
      }
      // Retain the order and every other group's IDs, including inactive options.
      const first = groupIds.indexOf(groupId);
      const newGroupIds = groupIds.filter((id, i) => id !== groupId || (mode === 'ASSIGN' && i === first));
      if (mode === 'ASSIGN') {
        if (first === -1) newGroupIds.push(groupId);
        optionMap[groupId] = nextIds;
      } else delete optionMap[groupId];
      updates[product.id!].addOnGroupIds = newGroupIds;
      tx.update(snapshot.ref, 'addOnGroupIds', newGroupIds, new FieldPath('addOnOptionIdsByGroup', groupId),
        mode === 'ASSIGN' ? nextIds : deleteField(), 'updatedAt', serverTimestamp(), 'updatedBy', actor.uid);
      tx.set(doc(collection(db, 'productAddOnAudit')), {
        productId: snapshot.id, productCode: product.code, groupId,
        previousAssigned: previous.occurrences > 0, newAssigned: mode === 'ASSIGN',
        previousOptionIds: previous.optionIds, newOptionIds: mode === 'ASSIGN' ? nextIds : [],
        changedByUid: actor.uid, changedByName: actor.name, changedAt: serverTimestamp(), reason: reason.trim(),
      });
    }
    return updates;
  });
}
