import { useEffect, useRef, useState } from 'react';
import CustomerBondAiPanel from './CustomerBondAiPanel';
import { sendBondAiMessage } from '../../lib/customerBondAiApi';
import {
  BondAiTurnGuard, bondAiCartReferences, bondAiCartRevision, bondAiMenuRevision,
  bondAiStoreRevision, bondAiMenuLabels, bondAiPresentation, bondAiErrorMessage, bondAiReviewLines,
  protectBondAiText, bondAiSafeMessages, BOND_AI_PRIVACY_NOTICE,
  type BondAiSnapshot, type BondAiResponse, type BondAiMessage, type BondAiApplyOptions,
} from '../../lib/customerBondAi';
import type { CustomerCartItem, CustomerCartLine } from '../../lib/customerCartMutations';
import type { Store } from '../../types';

type Props = {
  state: () => {epoch: number; uid: string; store: Store | null; menu: unknown; lines: CustomerCartLine[]; locked?: boolean};
  applyOptions: BondAiApplyOptions;
  commit: (lines: CustomerCartLine[]) => void;
  totalsForLines: (lines: CustomerCartLine[]) => {subtotal: number; gstTotal: number; grandTotal: number};
  formatMoney: (amount: number) => string;
  menuPriceLabel?: (item: CustomerCartItem) => string;
  cartItemCount: number; cartTotalLabel: string; unavailableReason: string;
  onClose: () => void; onReview: () => void; onContinueMenu: () => void; onCheckout: () => void;
  /** Dependency injection for isolated browser tests; production uses the callable. */
  transport?: typeof sendBondAiMessage;
};
type Proposal = {response: BondAiResponse; expected: BondAiSnapshot; requestId: string; lines: CustomerCartLine[]};

export default function CustomerBondAiController(props: Props) {
  const latest = useRef(props); latest.current = props;
  const snapshot = (): BondAiSnapshot => {
    const value = latest.current.state();
    return {epoch: value.epoch, uid: value.uid, storeId: value.store?.id || '', locked: value.locked,
      storeCode: value.store?.code || '', storeRevision: value.store ? bondAiStoreRevision(value.store) : '',
      menuRevision: value.menu ? bondAiMenuRevision(value.menu as Parameters<typeof bondAiMenuRevision>[0]) : '',
      lines: value.lines};
  };
  const guard = useRef<BondAiTurnGuard | null>(null);
  const newGuard = () => new BondAiTurnGuard(snapshot, lines => latest.current.commit(lines));
  if (!guard.current) guard.current = newGuard();
  const pendingRef = useRef(false);
  const pendingSensitive = useRef(false);
  const proposalRef = useRef<Proposal | null>(null);
  const turnRef = useRef(0);
  const requestAbort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [messages, setMessages] = useState<BondAiMessage[]>([]);
  const conversation = useRef<{id: string; scope: string} | null>(null);
  const [lastMessage, setLastMessage] = useState('');
  const [menuOptions, setMenuOptions] = useState<string[]>([]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [confirmedCheckoutKey, setConfirmedCheckoutKey] = useState('');
  const checkoutHandoff = useRef(false);
  const checkoutKey = (value: BondAiSnapshot) => [value.epoch, value.uid, value.storeId, value.storeCode,
    value.storeRevision, value.menuRevision, Boolean(value.locked),
    bondAiCartRevision(value.storeId, value.menuRevision, value.lines)].join('|');
  const current = snapshot();
  const scopeKey = [current.epoch, current.uid, current.storeId, current.storeCode, current.storeRevision,
    current.menuRevision, current.locked, bondAiCartRevision(current.storeId, current.menuRevision, current.lines)].join('|');
  const scopeRef = useRef(scopeKey);
  const clearProposal = () => { proposalRef.current = null; setProposal(null); };
  const invalidate = () => {
    requestAbort.current?.abort(); requestAbort.current = null;
    turnRef.current += 1; pendingRef.current = false;
    guard.current?.close(); guard.current = newGuard();
    setBusy(false); clearProposal(); conversation.current = null; setMenuOptions([]);
  };
  useEffect(() => {
    mounted.current = true; guard.current = newGuard();
    return () => { mounted.current = false; turnRef.current += 1; requestAbort.current?.abort(); guard.current?.close(); };
  }, []);
  useEffect(() => {
    if (scopeRef.current === scopeKey) return;
    scopeRef.current = scopeKey;
    const hadPendingWork = pendingRef.current || Boolean(proposalRef.current);
    invalidate();
    if (hadPendingWork) setError('Your store, menu or basket changed. Please make a new request.');
  }, [scopeKey]);

  const send = async (message: string) => {
    if (pendingRef.current || latest.current.unavailableReason || !message.trim()) return;
    const expected = snapshot();
    if (!expected.uid || !expected.storeId || !expected.menuRevision || expected.locked) return;
    const conversationId = conversation.current?.scope === checkoutKey(expected) ? conversation.current.id : '';
    if (!conversationId) conversation.current = null;
    const protectedMessage = protectBondAiText(message, pendingSensitive.current);
    pendingSensitive.current = protectedMessage.pendingSensitive;
    setMessages(previous => bondAiSafeMessages(previous));
    if (protectedMessage.blocked) {
      // Never retain the submitted value in messages, retry state or a proposal.
      // Keep the existing safe server conversation and canonical basket intact.
      setLastMessage(''); clearProposal(); setConfirmedCheckoutKey(''); setMenuOptions([]);
      setError(''); setNotice(BOND_AI_PRIVACY_NOTICE);
      return;
    }
    const safeMessage = protectedMessage.text;
    pendingRef.current = true; setBusy(true); setError(''); setNotice(''); clearProposal(); setMenuOptions([]);
    const requestId = crypto.randomUUID();
    const abort = new AbortController(); requestAbort.current = abort;
    const turn = ++turnRef.current;
    const instance = guard.current!;
    setLastMessage(safeMessage);
    setMessages(previous => bondAiSafeMessages([...previous.slice(-10), {id: requestId + '-user', role: 'user', text: safeMessage}]));
    try {
      const response = await (latest.current.transport || sendBondAiMessage)({requestId, conversationId: conversationId || undefined,
        storeId: expected.storeId, storeCode: expected.storeCode, storeRevision: expected.storeRevision,
        menuRevision: expected.menuRevision, cartRevision: bondAiCartRevision(expected.storeId, expected.menuRevision, expected.lines),
        cart: bondAiCartReferences(expected.lines), message: safeMessage}, abort.signal);
      if (!mounted.current || turn !== turnRef.current) return;
      if (conversationId && response.conversationId !== conversationId) throw new Error('This conversation changed. Please start a new request.');
      if (response.failureCode === 'BOND_SENSITIVE_INPUT' || protectBondAiText(response.assistantMessage).blocked) {
        pendingSensitive.current = true;
        setLastMessage(''); setConfirmedCheckoutKey(''); setMenuOptions([]);
        setNotice(BOND_AI_PRIVACY_NOTICE);
        return;
      }
      const plan = instance.plan(response, expected, requestId, latest.current.applyOptions);
      if (response.providerStatus === 'UNAVAILABLE') {
        const retainedId = instance.retainConversation(response, expected, requestId, latest.current.applyOptions, conversationId);
        conversation.current = {id: retainedId, scope: checkoutKey(expected)};
        clearProposal(); setConfirmedCheckoutKey(''); setMenuOptions([]);
        setError(bondAiErrorMessage(new Error('BOND is unavailable right now. Please try again or continue with the menu.')));
        return;
      }
      if (!['MODEL', 'LOCAL'].includes(response.providerStatus)) throw new Error('BOND is unavailable right now. Please try again or continue with the menu.');
      setMessages(previous => bondAiSafeMessages([...previous.slice(-11), {id: requestId + '-assistant', role: 'assistant', text: bondAiPresentation(response, latest.current.applyOptions)}]));
      conversation.current = {id: response.conversationId, scope: checkoutKey(expected)};
      setMenuOptions(bondAiMenuLabels(response, latest.current.applyOptions, latest.current.menuPriceLabel, latest.current.formatMoney));
      if (response.actions.length) {
        const next = {response, expected, requestId, lines: plan.lines};
        proposalRef.current = next; setProposal(next);
      }
    } catch (failure) {
      if (mounted.current && turn === turnRef.current) { conversation.current = null; setConfirmedCheckoutKey(''); setError(bondAiErrorMessage(failure)); }
    } finally {
      if (mounted.current && turn === turnRef.current) { pendingRef.current = false; setBusy(false); }
    }
  };
  const confirm = () => {
    const pending = proposalRef.current;
    if (!pending || pendingRef.current) return;
    clearProposal();
    try {
      if (latest.current.unavailableReason) throw new Error(latest.current.unavailableReason);
      const result = guard.current!.confirm(pending.response, pending.expected, pending.requestId, latest.current.applyOptions);
      // commit updates the page's canonical cart and epoch synchronously. Bind the
      // next explicit handoff to that exact confirmed basket, never to model text.
      const confirmed = snapshot();
      if (confirmed.lines.length) setConfirmedCheckoutKey(checkoutKey(confirmed));
      if (result.changed) setNotice('Basket confirmed. Continue to checkout to verify your details and choose Pay.');
      if (result.openReview) latest.current.onReview();
    } catch (failure) { setError(bondAiErrorMessage(failure)); }
  };
  const continueCheckout = () => {
    if (checkoutHandoff.current || pendingRef.current || proposalRef.current) return;
    try {
      const value = snapshot();
      if (!confirmedCheckoutKey || checkoutKey(value) !== confirmedCheckoutKey || !value.lines.length
        || value.locked || latest.current.unavailableReason) {
        throw new Error('Your basket or checkout changed. Review your basket again before continuing.');
      }
      checkoutHandoff.current = true;
      latest.current.onCheckout();
    } catch (failure) { checkoutHandoff.current = false; setError(bondAiErrorMessage(failure)); }
  };
  const review = proposal ? bondAiReviewLines(proposal.expected.lines, proposal.lines, props.formatMoney) : undefined;
  const amounts = proposal ? props.totalsForLines(proposal.lines) : undefined;
  return <CustomerBondAiPanel open storeName={props.state().store?.name || ''}
    menuOptions={menuOptions} messages={bondAiSafeMessages(messages)} busy={busy} error={error} notice={notice} canSend={!props.unavailableReason}
    unavailableReason={props.unavailableReason} cartItemCount={props.cartItemCount} cartTotalLabel={props.cartTotalLabel}
    onClose={props.onClose} onReview={props.onReview} onContinueMenu={props.onContinueMenu}
    onCheckout={!busy && !proposal && !props.unavailableReason && current.lines.length > 0
      && checkoutKey(current) === confirmedCheckoutKey ? continueCheckout : undefined}
    onCancelRequest={() => { invalidate(); setNotice('Request cancelled. Your basket is unchanged.'); setError(''); }}
    onRetry={lastMessage ? () => { void send(lastMessage); } : undefined}
    onSend={message => { void send(message); }} onConfirm={proposal ? confirm : undefined}
    onCancelProposal={() => { clearProposal(); setNotice('Changes cancelled. Your basket is unchanged.'); }}
    proposalChanges={review?.changes} proposalLines={review?.basket}
    proposalTotals={amounts ? {subtotal: props.formatMoney(amounts.subtotal), gst: props.formatMoney(amounts.gstTotal), total: props.formatMoney(amounts.grandTotal)} : undefined} />;
}
