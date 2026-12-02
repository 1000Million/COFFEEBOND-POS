import type { AddOnSelection, Store } from '../types';
import type { AddOnGroup } from '../types/menu-management';
import { protectChatText, PRIVACY_NOTICE } from '../../../function/bondAiPrivacy.js';
import {
  canonicalAddOnSelections,
  addOnSelectionKey,
  unitPriceWithAddOns,
} from './addOns';
import {
  CustomerCartItem,
  CustomerCartLine,
  withCommittedCustomerCartItem,
  withCustomerCartLineQuantity,
} from './customerCartMutations';

export type BondAiCartReference = {
  lineId: string;
  productCode: string;
  quantity: number;
  addOns: Array<{ groupId: string; optionId: string; quantity: number }>;
};

export type BondAiCartAction =
  | {
    type: 'ADD_ITEM';
    productCode: string;
    quantity: number;
    addOns: Array<{ groupId: string; optionId: string; quantity: number }>;
  }
  | {
    type: 'UPDATE_LINE';
    lineId: string;
    quantity?: number;
    addOns?: Array<{ groupId: string; optionId: string; quantity: number }>;
  }
  | { type: 'REMOVE_LINE'; lineId: string }
  | { type: 'REVIEW_CART' };

export type BondAiRequest = {
  responseProtocol?: 'DRAFT_V3';
  requestId: string;
  conversationId?: string;
  message: string;
  storeId: string;
  storeCode: string;
  storeRevision: string;
  menuRevision: string;
  cartRevision: string;
  cart: BondAiCartReference[];
};

export type BondAiGuidance = {
  kind: 'SELECT_PRODUCTS' | 'UNSUPPORTED_PREFERENCE' | 'SELECT_OPTIONS' | 'REVIEW' | 'RECOMMENDATIONS' | 'DIETARY_INFO' | 'CLARIFY';
  quantity: number | null;
  productCodes: string[];
  cups: Array<{
    cup: number; productCode: string | null;
    addOns: Array<{groupId: string; optionId: string; quantity: number}>;
    preference: 'NONE' | 'NO_SUGAR' | 'LESS_SUGAR' | 'NO_ICE' | 'LESS_ICE' | 'EXTRA_HOT' | 'OTHER';
    preferenceStatus: 'NONE' | 'PENDING' | 'SUPPORTED' | 'UNSUPPORTED' | 'STANDARD_ACCEPTED';
  }>;
};

export type BondAiResponse = {
  requestId: string;
  conversationId: string;
  storeId: string;
  storeCode: string;
  storeRevision: string;
  menuRevision: string;
  cartRevision: string;
  assistantMessage: string;
  language: 'ENGLISH' | 'HINDI' | 'HINGLISH';
  needsClarification: boolean;
  actions: BondAiCartAction[];
  canContinueWithMenu: boolean;
  model: string;
  providerStatus: 'MODEL' | 'LOCAL' | 'UNAVAILABLE';
  failureCode: string;
  guidance?: BondAiGuidance;
};

export type BondAiMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
};

export const BOND_AI_PRIVACY_NOTICE = PRIVACY_NOTICE;

/** Fail closed before chat text enters reusable UI state or the callable. */
export function protectBondAiText(value: unknown, pendingSensitive = false) {
  try {
    if (typeof value !== 'string') throw new Error('Invalid privacy input');
    const result = protectChatText(value, { pendingSensitive });
    if (!result || typeof result.text !== 'string' || typeof result.blocked !== 'boolean'
      || typeof result.pendingSensitive !== 'boolean') throw new Error('Invalid privacy result');
    return result;
  } catch {
    return {text: '[private content omitted]', blocked: true, pendingSensitive: true};
  }
}

export function bondAiSafeMessages(messages: BondAiMessage[]): BondAiMessage[] {
  let pendingSensitive = false;
  return messages.slice(-12).map<BondAiMessage>((message, index) => {
    try {
      const result = protectBondAiText(message.text, message.role === 'user' && pendingSensitive);
      if (message.role === 'user') pendingSensitive = result.pendingSensitive;
      else if (result.blocked) pendingSensitive = true;
      return {id: /^[\w-]{1,100}$/.test(message.id) ? message.id : `safe-message-${index}`,
        role: message.role === 'user' ? 'user' : 'assistant', text: result.blocked ? PRIVACY_NOTICE : result.text};
    } catch {
      pendingSensitive = true;
      return {id: `safe-message-${index}`, role: 'assistant', text: PRIVACY_NOTICE};
    }
  });
}

/** Explicit request fields prevent free-text/account/payment additions leaking via callers. */
export function bondAiSafeRequest(input: BondAiRequest): BondAiRequest {
  try {
    const allowed = ['requestId', 'conversationId', 'message', 'storeId', 'storeCode', 'storeRevision', 'menuRevision', 'cartRevision', 'cart', 'responseProtocol'];
    if (!input || Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Unsupported chat field');
    if (input.responseProtocol !== undefined && input.responseProtocol !== 'DRAFT_V3') throw new Error('Unsupported response protocol');
    const reference = (value: unknown) => {
      if (typeof value !== 'string' || !/^[\w:-]{1,256}$/.test(value)) throw new Error('Invalid reference');
      return value;
    };
    const quantity = (value: unknown) => {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 99) throw new Error('Invalid quantity');
      return value;
    };
    for (const value of [input.requestId, input.storeId, input.storeCode, input.storeRevision, input.menuRevision, input.cartRevision]) reference(value);
    if (input.conversationId !== undefined) reference(input.conversationId);
    if (!Array.isArray(input.cart) || input.cart.length > 80) throw new Error('Invalid cart');
    const protectedMessage = protectBondAiText(input.message);
    if (protectedMessage.blocked) throw new Error('Private input');
    const cart = input.cart.map(line => {
      if (Object.keys(line).some(key => !['lineId', 'productCode', 'quantity', 'addOns'].includes(key))) throw new Error('Unsupported cart field');
      return {lineId: reference(line.lineId), productCode: reference(line.productCode), quantity: quantity(line.quantity),
        addOns: line.addOns.map(option => {
          if (Object.keys(option).some(key => !['groupId', 'optionId', 'quantity'].includes(key))) throw new Error('Unsupported option field');
          return {groupId: reference(option.groupId), optionId: reference(option.optionId), quantity: quantity(option.quantity)};
        })};
    });
    return {responseProtocol: 'DRAFT_V3', requestId: input.requestId, conversationId: input.conversationId,
      storeId: input.storeId, storeCode: input.storeCode, storeRevision: input.storeRevision,
      menuRevision: input.menuRevision, cartRevision: input.cartRevision, cart, message: protectedMessage.text};
  } catch {
    throw new Error(PRIVACY_NOTICE);
  }
}

type MenuRevisionSnapshot = {
  schemaVersion?: number;
  generatedAt?: unknown;
  updatedAt?: unknown;
  expiresAt?: unknown;
  items?: Record<string, {
    itemCode?: string;
    fgCode?: string;
    available?: boolean;
    publicStatus?: string;
    publicMessage?: string;
  }>;
  menuItems?: Record<string, {
    code?: string;
    name?: string;
    displayName?: string;
    description?: string;
    salePrice?: number;
    taxRate?: number;
    productType?: string;
    menuVisible?: boolean;
    isActive?: boolean;
    isSellable?: boolean;
    isAvailable?: boolean;
    availableStoreIds?: string[];
    addOnGroupIds?: string[];
    addOnOptionIdsByGroup?: Record<string, string[]>;
  }>;
  addOnGroups?: Record<string, AddOnGroup>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function stableBondAiSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableBondAiSerialize).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableBondAiSerialize(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

export function bondAiRevisionHash(value: string): string {
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (const character of value) {
    const code = character.codePointAt(0) || 0;
    left = Math.imul(left ^ code, 0x01000193) >>> 0;
    right = Math.imul(right ^ code, 0x85ebca6b) >>> 0;
  }
  return `${left.toString(16).padStart(8, '0')}${right.toString(16).padStart(8, '0')}`;
}

function timestampMillis(value: unknown): number {
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (isRecord(value) && Number.isFinite(Number(value.seconds))) {
    return Number(value.seconds) * 1_000 + Math.floor(Number(value.nanoseconds || 0) / 1_000_000);
  }
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function bondAiMenuRevision(snapshot: MenuRevisionSnapshot | null): string {
  const itemMarkers = Object.entries(snapshot?.items || {})
    .map(([code, item]) => [
      code,
      item?.itemCode || item?.fgCode || '',
      item?.available === true,
      item?.publicStatus || '',
      item?.publicMessage || '',
    ])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  const menuMarkers = Object.entries(snapshot?.menuItems || {})
    .map(([code, item]) => [
      code,
      item?.code || '',
      item?.displayName || item?.name || '',
      item?.description || '',
      Number(item?.salePrice) || 0,
      Number(item?.taxRate) || 0,
      item?.productType || '',
      item?.menuVisible !== false,
      item?.isActive === true,
      item?.isSellable === true,
      item?.isAvailable === true,
      Array.isArray(item?.availableStoreIds) ? [...item.availableStoreIds].map(String).sort() : [],
      Array.isArray(item?.addOnGroupIds) ? [...item.addOnGroupIds].sort() : [],
      Object.fromEntries(Object.entries(isRecord(item?.addOnOptionIdsByGroup) ? item.addOnOptionIdsByGroup : {})
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([groupId, optionIds]) => [
          groupId,
          Array.isArray(optionIds) ? [...optionIds].map(String).sort() : [],
        ])),
    ])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  const addOnGroupMarkers = Object.entries(snapshot?.addOnGroups || {})
    .map(([groupId, group]) => [
      groupId,
      group?.id || '',
      group?.name || '',
      group?.isActive !== false,
      group?.isRequired === true,
      Number(group?.minimumSelections) || 0,
      group?.maximumSelections === null || group?.maximumSelections === undefined
        ? null
        : Number(group.maximumSelections) || 0,
      group?.selectionMode || '',
      group?.purpose || '',
      (Array.isArray(group?.options) ? group.options : [])
        .map(option => [
          option?.id || '',
          option?.name || '',
          Number(option?.price) || 0,
          Number(option?.taxRate) || 0,
          option?.isActive !== false,
          Number(option?.sortOrder) || 0,
          option?.inventoryItemType || '',
          option?.inventoryItemCode || '',
          Number(option?.consumptionQuantity) || 0,
          option?.consumptionUnit || '',
          isRecord(option?.finishedGoodComponent) ? {
            finishedGoodId: option.finishedGoodComponent.finishedGoodId || '',
            finishedGoodCode: option.finishedGoodComponent.finishedGoodCode || '',
            quantity: Number(option.finishedGoodComponent.quantity) || 0,
          } : null,
        ])
        .sort((left, right) => String(left[0]).localeCompare(String(right[0]))),
    ])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  const marker = {
    schemaVersion: Number(snapshot?.schemaVersion) || 0,
    generatedAt: timestampMillis(snapshot?.generatedAt || snapshot?.updatedAt),
    expiresAt: timestampMillis(snapshot?.expiresAt),
    items: itemMarkers,
    menuItems: menuMarkers,
    addOnGroups: addOnGroupMarkers,
  };
  return `menu-v1-${bondAiRevisionHash(stableBondAiSerialize(marker))}`;
}

export function bondAiStoreRevision(store: Store & { id: string }): string {
  const marker = {
    id: store?.id || '',
    code: store?.code || '',
    isActive: store?.isActive === true,
    status: store?.status || '',
    customerOrderingEnabled: store?.customerOrderingEnabled === true,
    onlineOrderingEnabled: store?.onlineOrderingEnabled === true,
    publicOrderingEnabled: store?.publicOrderingEnabled === true,
    acceptingOrders: store?.acceptingOrders === true,
    isAcceptingOrders: store?.isAcceptingOrders === true,
    onlineOrderingPaused: store?.onlineOrderingPaused === true,
    launchExceptionDisablesOrdering: store?.posLaunchException?.customerOrderingDisabled === true,
  };
  return `store-v1-${bondAiRevisionHash(stableBondAiSerialize(marker))}`;
}

export function bondAiCartReferences(lines: CustomerCartLine[]): BondAiCartReference[] {
  return lines.map(line => ({
    lineId: line.id,
    productCode: line.item.code,
    quantity: line.quantity,
    addOns: line.addOns.map(addOn => ({
      groupId: addOn.groupId,
      optionId: addOn.optionId,
      quantity: addOn.quantity,
    })),
  }));
}

export function bondAiCartRevision(
  storeId: string,
  menuRevision: string,
  lines: CustomerCartLine[],
): string {
  const marker = {
    storeId,
    menuRevision,
    lines: bondAiCartReferences(lines),
  };
  return `cart-v1-${bondAiRevisionHash(stableBondAiSerialize(marker))}`;
}

export function assertFreshBondAiResponse(
  response: BondAiResponse,
  expected: {
    requestId: string;
    storeId: string;
    storeCode: string;
    storeRevision: string;
    menuRevision: string;
    cartRevision: string;
  },
): void {
  if (
    response.requestId !== expected.requestId
    || response.storeId !== expected.storeId
    || response.storeCode !== expected.storeCode
    || response.storeRevision !== expected.storeRevision
    || response.menuRevision !== expected.menuRevision
    || response.cartRevision !== expected.cartRevision
  ) {
    throw new Error('Your store or basket changed before BOND replied. Please try again.');
  }
}

function referencesAsSelections(
  references: Array<{ groupId: string; optionId: string; quantity: number }>,
): AddOnSelection[] {
  // canonicalAddOnSelections reads only these three reference fields and rebuilds every
  // price/name/inventory field from the current live add-on groups.
  return references.map(reference => ({
    groupId: reference.groupId,
    optionId: reference.optionId,
    quantity: reference.quantity,
  } as AddOnSelection));
}

function assertSafeClientAction(action: unknown, maxLineQuantity: number): asserts action is BondAiCartAction {
  if (!isRecord(action) || !['ADD_ITEM', 'UPDATE_LINE', 'REMOVE_LINE', 'REVIEW_CART'].includes(String(action.type))) {
    throw new Error('BOND returned an unsupported basket change. Your basket is unchanged.');
  }
  const type = String(action.type);
  const allowed = type === 'ADD_ITEM'
    ? ['type', 'productCode', 'quantity', 'addOns']
    : type === 'UPDATE_LINE'
      ? ['type', 'lineId', 'quantity', 'addOns']
      : type === 'REMOVE_LINE' ? ['type', 'lineId'] : ['type'];
  if (Object.keys(action).some(key => !allowed.includes(key))) {
    throw new Error('BOND returned unsafe basket fields. Your basket is unchanged.');
  }
  if (type === 'ADD_ITEM' && (typeof action.productCode !== 'string' || !Array.isArray(action.addOns))) {
    throw new Error('BOND returned an incomplete basket addition. Your basket is unchanged.');
  }
  if ((type === 'UPDATE_LINE' || type === 'REMOVE_LINE') && typeof action.lineId !== 'string') {
    throw new Error('BOND returned an invalid basket line. Your basket is unchanged.');
  }
  if (type === 'UPDATE_LINE' && action.quantity === undefined && action.addOns === undefined) {
    throw new Error('BOND returned an empty basket update. Your basket is unchanged.');
  }
  if (
    (type === 'ADD_ITEM' || action.quantity !== undefined)
    && (typeof action.quantity !== 'number' || !Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > maxLineQuantity)
  ) {
    throw new Error('BOND returned an invalid quantity. Your basket is unchanged.');
  }
  if (action.addOns !== undefined && (
    !Array.isArray(action.addOns)
    || action.addOns.length > 20
    || action.addOns.some(reference => (
      !isRecord(reference)
      || typeof reference.groupId !== 'string'
      || typeof reference.optionId !== 'string'
      || Object.keys(reference).some(key => !['groupId', 'optionId', 'quantity'].includes(key))
      || typeof reference.quantity !== 'number'
      || !Number.isInteger(reference.quantity)
      || Number(reference.quantity) < 1
      || Number(reference.quantity) > maxLineQuantity
    ))
  )) {
    throw new Error('BOND returned invalid customizations. Your basket is unchanged.');
  }
}

export function applyBondAiCartActions(args: {
  lines: CustomerCartLine[];
  actions: BondAiCartAction[];
  items: CustomerCartItem[];
  addOnGroups: AddOnGroup[];
  isAvailable: (item: CustomerCartItem) => boolean;
  taxRateForItem: (item: CustomerCartItem) => number;
  createLineId: () => string;
  maxLineQuantity: number;
}): { lines: CustomerCartLine[]; openReview: boolean; changed: boolean } {
  if (!Array.isArray(args.actions) || args.actions.length > 8) {
    throw new Error('BOND returned too many basket changes. Your basket is unchanged.');
  }
  let lines = args.lines;
  let openReview = false;
  let changed = false;
  const itemByCode = new Map(args.items.map(item => [item.code, item]));
  const originalLineIds = new Set(args.lines.map(line => line.id));

  for (const candidate of args.actions) {
    assertSafeClientAction(candidate, args.maxLineQuantity);
    const action = candidate;
    if ((action.type === 'UPDATE_LINE' || action.type === 'REMOVE_LINE') && !originalLineIds.has(action.lineId)) {
      throw new Error('That basket line was not in the current basket.');
    }
    if (action.type === 'REVIEW_CART') {
      openReview = true;
      continue;
    }
    if (action.type === 'REMOVE_LINE') {
      if (!lines.some(line => line.id === action.lineId)) throw new Error('That basket line changed before BOND replied.');
      lines = withCustomerCartLineQuantity(lines, action.lineId, 0);
      changed = true;
      continue;
    }
    if (action.type === 'ADD_ITEM') {
      const item = itemByCode.get(action.productCode);
      if (!item || !args.isAvailable(item)) throw new Error('That item is no longer available. Please choose from the menu.');
      const addOns = canonicalAddOnSelections(
        item.addOnGroupIds,
        item.addOnOptionIdsByGroup,
        args.addOnGroups,
        referencesAsSelections(action.addOns || []),
        args.taxRateForItem(item),
      );
      const existing = lines.find(line => line.item.code === item.code
        && addOnSelectionKey(line.addOns) === addOnSelectionKey(addOns));
      if ((existing?.quantity || 0) + action.quantity > args.maxLineQuantity) {
        throw new Error('That addition exceeds the basket quantity limit. Please choose a smaller quantity.');
      }
      lines = withCommittedCustomerCartItem(lines, {
        item,
        addOns,
        quantity: action.quantity,
        createLineId: args.createLineId,
        maxLineQuantity: args.maxLineQuantity,
      });
      changed = true;
      continue;
    }

    const existing = lines.find(line => line.id === action.lineId);
    const item = existing ? itemByCode.get(existing.item.code) : undefined;
    if (!existing || !item || !args.isAvailable(item)) {
      throw new Error('That basket line changed before BOND replied.');
    }
    const addOns = canonicalAddOnSelections(
        item.addOnGroupIds,
        item.addOnOptionIdsByGroup,
        args.addOnGroups,
        action.addOns === undefined ? existing.addOns : referencesAsSelections(action.addOns),
        args.taxRateForItem(item),
      );
    lines = withCommittedCustomerCartItem(lines, {
      item,
      addOns,
      quantity: action.quantity ?? existing.quantity,
      editingLineId: existing.id,
      createLineId: args.createLineId,
      maxLineQuantity: args.maxLineQuantity,
    });
    changed = true;
  }

  return { lines, openReview, changed };
}

export function bondAiErrorMessage(error: unknown): string {
  let code = '';
  try {
    code = typeof (error as {code?: unknown})?.code === 'string' ? (error as {code: string}).code : '';
    if (protectBondAiText((error as {message?: unknown})?.message || '').blocked) return PRIVACY_NOTICE;
  } catch { return PRIVACY_NOTICE; }
  if (code.includes('unauthenticated') || code.includes('permission-denied')) {
    return 'Your verified session ended. Sign in again to use Order with BOND.';
  }
  if (code.includes('resource-exhausted')) {
    return 'BOND needs a short break. You can continue with the menu.';
  }
  if (code.includes('failed-precondition') || code.includes('aborted')) {
    return 'BOND cannot safely continue this chat. Please continue with the menu.';
  }
  return 'BOND is unavailable right now. Your basket is safe — continue with the menu.';
}

export type BondAiSnapshot = {
  epoch: number; uid: string; storeId: string; storeCode: string;
  storeRevision: string; menuRevision: string; lines: CustomerCartLine[];
  locked?: boolean;
};
export type BondAiApplyOptions = Omit<Parameters<typeof applyBondAiCartActions>[0], 'lines' | 'actions'>;

function reviewedDraftCups(response: BondAiResponse, lines: CustomerCartLine[]) {
  if (lines.length || response.guidance?.kind !== 'REVIEW' || !response.guidance.cups.length) return null;
  if (response.needsClarification || !['MODEL', 'LOCAL'].includes(response.providerStatus)
    || response.actions.length !== 1 || response.actions[0].type !== 'REVIEW_CART'
    || response.guidance.cups.some(cup => !cup.productCode
      || !['NONE', 'SUPPORTED', 'STANDARD_ACCEPTED'].includes(cup.preferenceStatus))) {
    throw new Error('Resolve every draft preparation before applying the basket.');
  }
  return response.guidance.cups;
}

/** Price a draft without creating basket actions or consuming real line IDs. */
function previewDraftLines(cups: NonNullable<ReturnType<typeof reviewedDraftCups>>, options: BondAiApplyOptions): CustomerCartLine[] {
  return cups.map(cup => {
    const item = options.items.find(item => item.code === cup.productCode);
    if (!item || !options.isAvailable(item)) throw new Error('That draft item is no longer available.');
    const addOns = canonicalAddOnSelections(item.addOnGroupIds, item.addOnOptionIdsByGroup,
      options.addOnGroups, referencesAsSelections(cup.addOns), options.taxRateForItem(item));
    return {id: `bond-draft-preview-${cup.cup}`, item, quantity: 1, addOns};
  });
}

/** AI-only read of the existing exact checkout key. Never creates or changes a
 * payment lock; each send and confirm reads again so another tab cannot race it. */
export function bondAiHasCheckoutLock(storage: Pick<Storage, 'getItem'>, key: string, ttlMs: number, now = Date.now()): boolean {
  if (!key) return false;
  try {
    const raw = storage.getItem(key);
    if (!raw) return false;
    const lock = JSON.parse(raw);
    return Boolean(lock && ['SENDING', 'SUBMITTED'].includes(lock.status)
      && Number.isFinite(lock.createdAt) && lock.createdAt > 0 && now - lock.createdAt < ttlMs);
  } catch {
    return true;
  }
}

/** Used by the live controller and local delayed-response tests. No UI/provider side effects. */
export class BondAiTurnGuard {
  private applied = new Set<string>();
  private closed = false;
  constructor(private current: () => BondAiSnapshot,
    private commit: (lines: CustomerCartLine[]) => void) {}
  close() { this.closed = true; }
  assertCurrent(expected: BondAiSnapshot) {
    const current = this.current();
    if (current.locked) throw new Error('Finish or close checkout before changing your basket with BOND.');
    if (this.closed || current.epoch !== expected.epoch || current.uid !== expected.uid
      || current.storeId !== expected.storeId || current.storeCode !== expected.storeCode
      || current.storeRevision !== expected.storeRevision || current.menuRevision !== expected.menuRevision
      || bondAiCartRevision(current.storeId, current.menuRevision, current.lines)
        !== bondAiCartRevision(expected.storeId, expected.menuRevision, expected.lines)) {
      throw new Error('Your store or basket changed before BOND replied. Please try again.');
    }
  }
  plan(response: BondAiResponse, expected: BondAiSnapshot, requestId: string, options: BondAiApplyOptions) {
    this.assertCurrent(expected);
    assertFreshBondAiResponse(response, {...expected, requestId,
      cartRevision: bondAiCartRevision(expected.storeId, expected.menuRevision, expected.lines)});
    if (typeof response.conversationId !== 'string' || !response.conversationId
      || typeof response.assistantMessage !== 'string' || !['ENGLISH', 'HINDI', 'HINGLISH'].includes(response.language)) {
      throw new Error('BOND returned an incomplete reply. Your basket is unchanged.');
    }
    if (typeof response.needsClarification !== 'boolean' || !Array.isArray(response.actions) || (response.needsClarification && response.actions.length)
      || (!['MODEL', 'LOCAL'].includes(response.providerStatus) && response.actions.length)) {
      throw new Error('BOND could not safely propose basket changes. Continue with the menu.');
    }
    assertBondAiGuidance(response, options);
    for (const action of response.actions) assertSafeClientAction(action, options.maxLineQuantity);
    if (!expected.lines.length && response.actions.some(action => action.type !== 'REVIEW_CART')) {
      throw new Error('An empty basket requires a validated draft review before Apply.');
    }
    const cups = reviewedDraftCups(response, expected.lines);
    if (cups) return {lines: previewDraftLines(cups, options), openReview: false, changed: true};
    return applyBondAiCartActions({...options, lines: this.current().lines, actions: response.actions});
  }
  retainConversation(response: BondAiResponse, expected: BondAiSnapshot, requestId: string,
    options: BondAiApplyOptions, ownedConversationId: string) {
    // Only a fully validated response can retain an already owned binding.
    // Thrown transport/auth errors never enter this path or create a binding.
    this.plan(response, expected, requestId, options);
    const recoverable = new Set(['failed-precondition', 'BOND_AI_UNAVAILABLE',
      'MODEL_TIMEOUT', 'MODEL_EMPTY_RESPONSE', 'MODEL_INVALID_JSON',
      'MODEL_INVALID_SCHEMA', 'MODEL_INCOMPLETE', 'MODEL_REQUEST_FAILED']);
    if (!ownedConversationId || response.conversationId !== ownedConversationId
      || response.providerStatus !== 'UNAVAILABLE' || response.actions.length
      || !recoverable.has(response.failureCode) || protectBondAiText(response.assistantMessage).blocked) {
      throw new Error('BOND could not safely continue this conversation. Continue with the menu.');
    }
    return ownedConversationId;
  }
  confirm(response: BondAiResponse, expected: BondAiSnapshot, requestId: string, options: BondAiApplyOptions) {
    if (this.applied.has(requestId)) return {changed: false, openReview: false};
    const plan = this.plan(response, expected, requestId, options);
    const cups = reviewedDraftCups(response, expected.lines);
    if (cups) {
      // These actions and IDs are application-created only after explicit Apply.
      // Separate cups stay separate even when their standard recipes are equal.
      const actions: BondAiCartAction[] = cups.map(cup => ({type: 'ADD_ITEM',
        productCode: cup.productCode!, quantity: 1, addOns: cup.addOns.map(option => ({...option}))}));
      const lines = actions.flatMap(action => applyBondAiCartActions({...options, lines: [], actions: [action]}).lines);
      if (new Set(lines.map(line => line.id)).size !== cups.length) throw new Error('Could not create distinct basket lines.');
      this.applied.add(requestId);
      this.commit(lines);
      return {...plan, lines, actions};
    }
    this.applied.add(requestId);
    if (plan.changed) this.commit(plan.lines);
    return plan;
  }
}

/** Prices and labels come only from the canonical menu and cart, never model prose. */
export function bondAiReviewLines(before: CustomerCartLine[], after: CustomerCartLine[], formatMoney: (value: number) => string) {
  const describe = (line: CustomerCartLine) => {
    const unit = unitPriceWithAddOns(Number(line.item.salePrice) || 0, line.addOns);
    const options = line.addOns.map(option => `${option.quantity} × ${option.optionName} (${formatMoney(option.totalPrice)} per item)`).join(', ');
    return `${line.quantity} × ${line.item.displayName || line.item.name}${options ? ` · ${options}` : ''} — ${formatMoney(unit * line.quantity)} before GST`;
  };
  const changes: string[] = [];
  for (const previous of before) {
    const next = after.find(line => line.id === previous.id);
    if (!next) changes.push(`Remove: ${describe(previous)}`);
    else if (previous.quantity !== next.quantity || addOnSelectionKey(previous.addOns) !== addOnSelectionKey(next.addOns)) {
      changes.push(`Change: ${describe(previous)} → ${describe(next)}`);
    }
  }
  for (const next of after) if (!before.some(line => line.id === next.id)) changes.push(`Add: ${describe(next)}`);
  return { changes, basket: after.length ? after.map(describe) : ['Basket will be empty.'] };
}

// Generated prose is never rendered as price/allergen/order authority. The existing
// panel uses localized application copy plus canonical proposal lines and cart totals.
const BOND_DIETARY_INFORMATION = {
  ENGLISH: 'I do not have approved ingredient, allergen or nutrition information for these items. Please check with staff before choosing; I cannot guarantee allergen or cross-contact safety.',
  HINDI: 'मेरे पास सामग्री, एलर्जी या पोषण की पुष्टि की हुई जानकारी नहीं है। कृपया चुनने से पहले स्टाफ से पूछें; मैं एलर्जी सुरक्षा की गारंटी नहीं दे सकता।',
  HINGLISH: 'Mere paas ingredients, allergens ya nutrition ki approved jaankari nahi hai. Choose karne se pehle staff se confirm karein; main allergy safety guarantee nahi kar sakta.',
} as const;

/** Only server-validated references select display products. Prose never resolves an ID. */
function bondAiMentionedItems(response: BondAiResponse, options?: BondAiApplyOptions): CustomerCartItem[] {
  const codes = new Set<string>(Array.isArray(response.guidance?.productCodes) ? response.guidance.productCodes : []);
  for (const action of response.actions || []) if (action.type === 'ADD_ITEM') codes.add(action.productCode);
  return (options?.items || []).filter(item => options!.isAvailable(item) && codes.has(item.code));
}

function assertBondAiGuidance(response: BondAiResponse, options: BondAiApplyOptions): void {
  if (response.guidance === undefined) return; // Older responses retain safe generic copy.
  const g = response.guidance;
  const invalid = () => { throw new Error('BOND could not validate the requested preparation. Your basket is unchanged.'); };
  if (!isRecord(g) || !['SELECT_PRODUCTS', 'UNSUPPORTED_PREFERENCE', 'SELECT_OPTIONS', 'REVIEW', 'RECOMMENDATIONS', 'DIETARY_INFO', 'CLARIFY'].includes(g.kind)
    || (g.quantity !== null && (!Number.isInteger(g.quantity) || g.quantity < 1 || g.quantity > 20))
    || !Array.isArray(g.productCodes) || g.productCodes.length > 60 || !Array.isArray(g.cups) || g.cups.length > 20) return invalid();
  const available = new Map(options.items.filter(options.isAvailable).map(item => [item.code, item]));
  if (g.productCodes.some(code => typeof code !== 'string' || !available.has(code))) return invalid();
  const cups = new Set<number>();
  for (const cup of g.cups) {
    if (!isRecord(cup) || !Number.isInteger(cup.cup) || cup.cup < 1 || cup.cup > 20 || cups.has(cup.cup)
      || (cup.productCode !== null && !available.has(cup.productCode)) || !Array.isArray(cup.addOns)
      || !['NONE', 'NO_SUGAR', 'LESS_SUGAR', 'NO_ICE', 'LESS_ICE', 'EXTRA_HOT', 'OTHER'].includes(cup.preference)
      || !['NONE', 'PENDING', 'SUPPORTED', 'UNSUPPORTED', 'STANDARD_ACCEPTED'].includes(cup.preferenceStatus)) return invalid();
    cups.add(cup.cup);
    if (cup.addOns.length) {
      const item = available.get(cup.productCode || '');
      if (!item) return invalid();
      canonicalAddOnSelections(item.addOnGroupIds, item.addOnOptionIdsByGroup, options.addOnGroups,
        referencesAsSelections(cup.addOns), options.taxRateForItem(item));
    }
    if (response.actions.length && ['PENDING', 'UNSUPPORTED'].includes(cup.preferenceStatus)) return invalid();
  }
  if (g.cups.length && (g.quantity !== g.cups.length || cups.size !== g.cups.length)) return invalid();
}

function preparationGuidance(g: BondAiGuidance, language: BondAiResponse['language']): string {
  const preference = {
    NONE: '', NO_SUGAR: 'no sugar', LESS_SUGAR: 'less sugar', NO_ICE: 'no ice', LESS_ICE: 'less ice', EXTRA_HOT: 'extra hot', OTHER: 'a preparation change',
  };
  const pending = g.cups.filter(cup => cup.preference !== 'NONE' && cup.preferenceStatus !== 'STANDARD_ACCEPTED');
  const requested = pending.map(cup => `cup ${cup.cup}: ${preference[cup.preference]}`).join('; ');
  const count = g.quantity ? `${g.quantity} drink${g.quantity === 1 ? '' : 's'}` : 'your drinks';
  if (g.kind === 'UNSUPPORTED_PREFERENCE') {
    if (language === 'HINDI') return `${count} याद हैं (${requested})। यह बदलाव ऑनलाइन मेन्यू में मंज़ूर विकल्प नहीं है। क्या उस कप की सामान्य मेन्यू तैयारी चुनेंगे, या दूसरा आइटम? आपकी पसंद के बिना बास्केट नहीं बदलेगी।`;
    if (language === 'HINGLISH') return `${count} yaad hain (${requested}). Yeh change approved online option nahi hai. Us cup ki standard menu preparation chahiye, ya doosra item? Aapke choose karne tak basket nahi badlegi.`;
    return `I have ${count}, with ${requested}. That preparation change is not an approved online option for the selected item. Would you like the standard menu preparation for that cup, or a different item? Please choose before we review the basket.`;
  }
  if (g.kind === 'SELECT_PRODUCTS') {
    if (language === 'HINDI') return `${count}${requested ? ` (${requested})` : ''} के लिए नीचे के उपलब्ध आइटम में से कौन से चाहेंगे? तैयारी के बदलाव को मंज़ूर विकल्पों से जाँचना बाकी है।`;
    if (language === 'HINGLISH') return `${count}${requested ? ` (${requested})` : ''} ke liye neeche ke available items mein se kaunse chahiye? Preparation change ko approved options se check karna baaki hai.`;
    return `For ${count}${requested ? ` (${requested})` : ''}, which available items below would you like? Any preparation request still needs to match an approved menu option.`;
  }
  return '';
}

function bondAiItemGroups(item: CustomerCartItem, options: BondAiApplyOptions) {
  return options.addOnGroups.filter(group => group.isActive !== false && item.addOnGroupIds?.includes(group.id))
    .map(group => ({...group, options: group.options.filter(option => option.isActive !== false
      && item.addOnOptionIdsByGroup?.[group.id]?.includes(option.id))}));
}

export function bondAiPresentation(response: BondAiResponse, options?: BondAiApplyOptions): string {
  const language = response.language;
  if (response.failureCode === 'BOND_SENSITIVE_INPUT') return PRIVACY_NOTICE;
  if (!['MODEL', 'LOCAL'].includes(response.providerStatus)) return 'BOND is unavailable. Your basket is unchanged. Continue with the menu.';
  if (response.guidance?.kind === 'DIETARY_INFO' || Object.values(BOND_DIETARY_INFORMATION).some(message => message === response.assistantMessage)) {
    return BOND_DIETARY_INFORMATION[language];
  }
  if (response.guidance && options) {
    try { assertBondAiGuidance(response, options); } catch { return 'Your menu or requested preparation changed. Please make a new request.'; }
    const preparation = preparationGuidance(response.guidance, language);
    if (preparation) return preparation;
  }
  const items = bondAiMentionedItems(response, options);
  if (response.needsClarification && options) {
    for (const item of items) {
      const group = bondAiItemGroups(item, options).find(candidate => candidate.options.length > 0
        && (candidate.isRequired || Number(candidate.minimumSelections) > 0));
      if (!group) continue;
      const count = Math.max(1, Number(group.minimumSelections) || 1);
      const name = item.displayName || item.name;
      const choices = group.options.map(option => option.name).join(', ');
      if (language === 'HINDI') return `${name} के लिए ${group.name} में कौन सा विकल्प चाहिए? ${count} ${group.selectionMode === 'EXACT_DISTINCT' ? 'अलग ' : ''}विकल्प चुनें: ${choices}।`;
      if (language === 'HINGLISH') return `${name} ke liye ${group.name} mein kaunsa option chahiye? ${count} ${group.selectionMode === 'EXACT_DISTINCT' ? 'alag ' : ''}option choose karein: ${choices}.`;
      return `For ${name}, which ${group.name} would you like? Choose ${count}${group.selectionMode === 'EXACT_DISTINCT' ? ' different' : ''} option${count === 1 ? '' : 's'}: ${choices}.`;
    }
  }
  if (response.needsClarification || (response.actions.length === 0 && !items.length)) {
    if (response.guidance?.quantity && response.guidance.cups.length && options) {
      const cups = response.guidance.cups.map(cup => {
        const item = options.items.find(item => item.code === cup.productCode);
        const choices = item ? bondAiItemGroups(item, options) : [];
        const addOns = cup.addOns.map(ref => choices.find(group => group.id === ref.groupId)?.options.find(option => option.id === ref.optionId)?.name).filter(Boolean);
        return `${cup.cup}: ${item?.displayName || item?.name || 'item to choose'}${addOns.length ? ` (${addOns.join(', ')})` : ''}`;
      }).join('; ');
      if (language === 'HINDI') return `${response.guidance.quantity} आइटम याद हैं — ${cups}। कृपया इन्हीं विकल्पों की पुष्टि करें या अपना बदलाव बताएं। बास्केट नहीं बदली है।`;
      if (language === 'HINGLISH') return `${response.guidance.quantity} items yaad hain — ${cups}. In choices ko confirm karein ya apna change batayein. Basket nahi badli hai.`;
      return `I still have ${response.guidance.quantity} items — ${cups}. Please confirm these choices or tell me what to change. Your basket is unchanged.`;
    }
    const names = items.map(item => item.displayName || item.name).slice(0, 3).join(', ');
    if (language === 'HINDI') return names ? `${names} के लिए कितनी मात्रा और कौन से मेन्यू विकल्प चाहिए?` : 'आप कौन सा मेन्यू आइटम और कितनी मात्रा चाहेंगे? चुनने के लिए मेन्यू खोल सकते हैं।';
    if (language === 'HINGLISH') return names ? `${names} ki kitni quantity aur kaunse menu options chahiye?` : 'Kaunsa menu item aur kitni quantity chahiye? Choose karne ke liye menu khol sakte hain.';
    return names ? `For ${names}, what quantity and menu options would you like?` : 'Which menu item and quantity would you like? You can choose from the menu.';
  }
  if (response.actions.length === 0) {
    if (language === 'HINDI') return 'इस स्टोर के मेन्यू विकल्प और कीमतें नीचे हैं। आप कौन से आइटम और कितनी मात्रा चाहेंगे? आपकी बास्केट नहीं बदली है।';
    if (language === 'HINGLISH') return 'Is store ke menu options aur prices neeche hain. Kaunse items aur kitni quantity chahiye? Aapki basket nahi badli hai.';
    return 'Here are options and menu prices from this store. Which items and quantities would you like? Your basket is unchanged.';
  }
  if (language === 'HINDI') return 'नीचे प्रस्तावित बास्केट देखें। बदलाव की पुष्टि करें; भुगतान नहीं होगा।';
  if (language === 'HINGLISH') return 'Neeche proposed basket dekhein. Changes confirm karein; payment nahi hoga.';
  return 'Review the proposed basket below. Confirm changes when ready; this does not place or pay for an order.';
}

/** Render current menu labels only for validated product/option IDs; never parse prose. */
export function bondAiMenuLabels(response: BondAiResponse, options: BondAiApplyOptions,
  menuPriceLabel: (item: CustomerCartItem) => string = item => `₹${Number(item.salePrice).toFixed(2)}`,
  formatMoney: (amount: number) => string = amount => `₹${amount.toFixed(2)}`): string[] {
  if (!['MODEL', 'LOCAL'].includes(response.providerStatus)) return [];
  if (response.guidance) { try { assertBondAiGuidance(response, options); } catch { return []; } }
  const optionRefs = new Set((response.guidance?.cups || []).flatMap(cup => cup.addOns.map(option => `${cup.productCode}|${option.groupId}|${option.optionId}`)));
  const mentionedItems = new Set(bondAiMentionedItems(response, options).map(item => item.code));
  const labels = new Set<string>();
  for (const item of options.items.filter(options.isAvailable)) {
    if (mentionedItems.has(item.code)) labels.add(`${item.displayName || item.name} · Menu price ${menuPriceLabel(item)}`);
    for (const group of bondAiItemGroups(item, options)) {
      const required = response.needsClarification && mentionedItems.has(item.code)
        && (group.isRequired || Number(group.minimumSelections) > 0);
      for (const option of group.options) {
        if (required || optionRefs.has(`${item.code}|${group.id}|${option.id}`)) {
          labels.add(`${group.name}: ${option.name} · Menu add-on +${formatMoney(Number(option.price) || 0)}`);
        }
      }
    }
  }
  return [...labels].slice(0, 12);
}
