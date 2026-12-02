import { FormEvent, useEffect, useRef, useState } from 'react';
import { Loader2, Send, ShoppingBag, Sparkles, X } from 'lucide-react';
import type { BondAiMessage } from '../../lib/customerBondAi';

const EXAMPLES = [
  'Two iced coffees, one without sugar',
  'कुछ savoury और एक cold coffee',
  'Ek cold coffee aur kuch baked',
];

type Props = {
  open: boolean;
  storeName: string;
  messages: BondAiMessage[];
  busy: boolean;
  error: string;
  notice?: string;
  cartItemCount: number;
  cartTotalLabel: string;
  canSend: boolean;
  unavailableReason?: string;
  menuOptions?: string[];
  proposalLines?: string[];
  proposalChanges?: string[];
  proposalTotals?: {subtotal: string; gst: string; total: string};
  onConfirm?: () => void;
  onCancelProposal: () => void;
  onCancelRequest: () => void;
  onRetry?: () => void;
  onClose: () => void;
  onSend: (message: string) => void;
  onReview: () => void;
  onCheckout?: () => void;
  onContinueMenu: () => void;
};

export default function CustomerBondAiPanel({
  open,
  storeName,
  messages,
  busy,
  error,
  notice,
  cartItemCount,
  cartTotalLabel,
  canSend,
  unavailableReason,
  menuOptions,
  proposalLines,
  proposalChanges,
  proposalTotals,
  onConfirm,
  onCancelProposal,
  onCancelRequest,
  onRetry,
  onClose,
  onSend,
  onReview,
  onCheckout,
  onContinueMenu,
}: Props) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    openerRef.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
      if (event.key === 'Tab') {
        const controls = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), [tabindex="0"]') || [])]
          .filter(element => element.getClientRects().length > 0);
        // WebKit can omit buttons from native Tab order. Move through every
        // visible control explicitly so platform preferences cannot escape this dialog.
        event.preventDefault();
        const activeIndex = controls.indexOf(document.activeElement as HTMLElement);
        const nextIndex = activeIndex < 0
          ? (event.shiftKey ? controls.length - 1 : 0)
          : (activeIndex + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
        (controls[nextIndex] || dialogRef.current)?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown, true);
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [open, messages, busy, error, notice, proposalLines]);

  if (!open) return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const message = draft.trim();
    if (!message || busy || !canSend) return;
    setDraft('');
    onSend(message);
  };

  return (
    <div className="cb-customer-sheet-scrim cb-customer-layer-modal fixed inset-0 flex items-end justify-center" role="presentation">
      <button type="button" className="absolute inset-0 h-full w-full" aria-label="Close Order with BOND" onClick={onClose} />
      <section
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="cb-bond-ai-title"
        className="cb-customer-sheet relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden bg-[#fffaf4]"
      >
        <header className="flex items-start gap-3 border-b border-[#eaded2] px-4 pb-3 pt-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#3b241c] text-[#f6d8a7]" aria-hidden="true">
            <Sparkles size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="cb-bond-ai-title" className="text-lg font-black text-[#3b241c]">Order with BOND</h2>
            <p className="truncate text-xs font-bold text-[#71645d]">Live menu · {storeName || 'Selected store'}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#5f5149] focus:outline-none focus:ring-2 focus:ring-[#8b5e42]/40"
            aria-label="Close Order with BOND"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
          {messages.length === 0 && (
            <div className="rounded-2xl bg-[#f3e8dc] px-4 py-3 text-sm font-semibold leading-relaxed text-[#4d372d]">
              Tell me what you would like. I can suggest available items, ask about required choices, and update this same basket.
            </div>
          )}
          {messages.map(message => (
            <div
              key={message.id}
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm font-semibold leading-relaxed ${message.role === 'user'
                ? 'ml-auto bg-[#3b241c] text-white'
                : 'bg-[#f3e8dc] text-[#4d372d]'}`}
            >
              {message.text}
            </div>
          ))}
          {Boolean(menuOptions?.length) && (
            <div className="rounded-2xl bg-[#f3e8dc] px-4 py-3 text-sm" aria-label="Available menu options">
              <p className="font-bold">Available menu options</p>
              <ul>{menuOptions?.map(label => <li key={label}>{label}</li>)}</ul>
            </div>
          )}
          {busy && (
            <div className="rounded-2xl bg-[#f3e8dc] px-3.5 text-sm font-bold text-[#5f5149]">
              <p className="inline-flex min-h-11 items-center gap-2">
              <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              BOND is checking the live menu...
              </p>
              <button type="button" onClick={onCancelRequest} className="block min-h-11 underline">Cancel request</button>
            </div>
          )}
          {notice && <p role="status" className="rounded-2xl bg-[#e6f2e9] px-3.5 py-3 text-sm font-bold text-[#245537]">{notice}</p>}
          {(error || unavailableReason) && (
            <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm font-bold leading-relaxed text-amber-900">
              {error || unavailableReason} Your basket is unchanged.
              <button type="button" onClick={onContinueMenu} className="mt-2 block min-h-11 font-black underline underline-offset-2">
                Continue with the menu
              </button>
              {error && onRetry && canSend && !busy && <button type="button" onClick={onRetry} className="min-h-11 font-black underline">Try again</button>}
            </div>
          )}
          {messages.length === 0 && !unavailableReason && (
            <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Example requests">
              {EXAMPLES.map(example => (
                <button
                  key={example}
                  type="button"
                  onClick={() => { setDraft(example); inputRef.current?.focus(); }}
                  className="min-h-11 min-w-[180px] rounded-2xl border border-[#decdb9] bg-white px-3 text-left text-xs font-bold leading-snug text-[#5b4438]"
                >
                  {example}
                </button>
              ))}
            </div>
          )}
        {onConfirm && (
          <div className="space-y-3 rounded-2xl border border-[#decdb9] bg-white px-4 py-3 text-sm" aria-label="Proposed basket">
            <h3 className="font-black">Changes to confirm</h3>
            <ul className="space-y-2">{proposalChanges?.length ? proposalChanges.map((line, index) => <li key={index}>{line}</li>) : <li>Review the current basket.</li>}</ul>
            <h3 className="font-black">Basket after changes</h3>
            <ul className="space-y-2">{proposalLines?.map((line, index) => <li key={index}>{line}</li>)}</ul>
            {proposalTotals && <dl className="space-y-1 border-t border-[#eaded2] pt-2">
              <div className="flex justify-between gap-3"><dt>Subtotal</dt><dd>{proposalTotals.subtotal}</dd></div>
              <div className="flex justify-between gap-3"><dt>GST</dt><dd>{proposalTotals.gst}</dd></div>
              <div className="flex justify-between gap-3 font-black"><dt>Total before any coupon</dt><dd>{proposalTotals.total}</dd></div>
            </dl>}
            <p className="text-xs text-[#71645d]">Options are included in item prices. Reapply any coupon at checkout after changing your basket.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !canSend} onClick={onConfirm} className="min-h-11 rounded-xl bg-[#3b241c] px-4 font-bold text-white disabled:opacity-50">Apply to basket</button>
              <button type="button" onClick={onCancelProposal} className="min-h-11 rounded-xl border border-[#decdb9] px-4 font-bold">Cancel changes</button>
            </div>
          </div>
        )}
        </div>
        <div className="border-t border-[#eaded2] bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          {onCheckout && (
            <div className="mb-3">
              <button type="button" onClick={onCheckout}
                className="min-h-12 w-full rounded-2xl bg-[#3b241c] px-4 py-3 text-sm font-black text-white">
                Continue to checkout · {cartTotalLabel}
              </button>
              <p className="mt-2 text-xs font-semibold text-[#71645d]">Your confirmed basket stays with you. Complete secure verification if needed, then use Pay at checkout. This button does not start payment.</p>
            </div>
          )}
          {cartItemCount > 0 && (
            <button
              type="button"
              onClick={onReview}
              className="mb-3 flex min-h-11 w-full items-center justify-between rounded-2xl bg-[#f3e8dc] px-4 text-sm font-black text-[#3b241c]"
            >
              <span className="inline-flex items-center gap-2"><ShoppingBag size={16} aria-hidden="true" /> Review basket</span>
              <span>{cartItemCount} · {cartTotalLabel}</span>
            </button>
          )}
          <form onSubmit={submit} className="flex items-end gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Message BOND</span>
              <textarea
                ref={inputRef}
                value={draft}
                onChange={event => setDraft(event.target.value.slice(0, 1000))}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                rows={2}
                maxLength={1000}
                disabled={busy || !canSend}
                placeholder="e.g. Two cold coffees and something savoury"
                className="min-h-12 w-full resize-none rounded-2xl border border-[#decdb9] bg-[#fffaf4] px-3 py-2.5 text-sm font-semibold text-[#3b241c] outline-none placeholder:text-[#9a8d86] focus:ring-2 focus:ring-[#8b5e42]/35 disabled:opacity-60"
              />
            </label>
            <button
              type="submit"
              disabled={!draft.trim() || busy || !canSend}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#3b241c] text-white disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-[#8b5e42]/40"
              aria-label="Send message to BOND"
            >
              {busy ? <Loader2 size={18} className="animate-spin motion-reduce:animate-none" /> : <Send size={18} />}
            </button>
          </form>
          <p className="mt-2 text-center text-[10.5px] font-bold leading-relaxed text-[#83766f]">
            BOND only updates your basket. You review, authenticate and place the order through the existing checkout.
          </p>
          {!error && !unavailableReason && <button type="button" onClick={onContinueMenu} className="min-h-11 w-full text-sm font-bold underline underline-offset-2">Continue with the menu</button>}
        </div>
      </section>
    </div>
  );
}
