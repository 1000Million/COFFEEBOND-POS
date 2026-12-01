import type { AddOnSelection } from '../types';
import type { FinishedGood } from '../types/menu-management';
import { addOnSelectionKey } from './addOns';

export type CustomerCartItem = FinishedGood & { id: string };

export type CustomerCartLine = {
  id: string;
  item: CustomerCartItem;
  quantity: number;
  addOns: AddOnSelection[];
};

export function withCustomerCartLineQuantity(
  lines: CustomerCartLine[],
  lineId: string,
  quantity: number,
): CustomerCartLine[] {
  if (quantity <= 0) return lines.filter(line => line.id !== lineId);
  return lines.map(line => line.id === lineId ? { ...line, quantity } : line);
}

export function withCommittedCustomerCartItem(
  lines: CustomerCartLine[],
  args: {
    item: CustomerCartItem;
    addOns: AddOnSelection[];
    quantity: number;
    editingLineId?: string;
    createLineId: () => string;
    maxLineQuantity: number;
  },
): CustomerCartLine[] {
  const quantity = Math.min(
    args.maxLineQuantity,
    Math.max(1, Math.floor(Number(args.quantity)) || 1),
  );
  if (args.editingLineId) {
    return lines.map(line => line.id === args.editingLineId
      ? { ...line, item: args.item, addOns: args.addOns, quantity }
      : line);
  }
  const selectionKey = addOnSelectionKey(args.addOns);
  const existing = lines.find(line => (
    line.item.code === args.item.code && addOnSelectionKey(line.addOns) === selectionKey
  ));
  if (existing) {
    return lines.map(line => line.id === existing.id
      ? { ...line, quantity: Math.min(args.maxLineQuantity, line.quantity + quantity) }
      : line);
  }
  return [...lines, {
    id: args.createLineId(),
    item: args.item,
    quantity,
    addOns: args.addOns,
  }];
}
