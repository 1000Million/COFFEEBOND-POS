import { ArrowRight, LockKeyhole, Sparkles } from 'lucide-react';

type Props = {
  authRestored: boolean;
  signedIn: boolean;
  storeName: string;
  unavailableReason?: string;
  onOpen: () => void;
  onSignIn: () => void;
};

/** Compact entry point only. Authentication and every cart mutation stay with the page. */
export default function CustomerBondAiCard({
  authRestored,
  signedIn,
  storeName,
  unavailableReason,
  onOpen,
  onSignIn,
}: Props) {
  const disabled = !authRestored || Boolean(unavailableReason);
  const action = signedIn ? onOpen : onSignIn;

  return (
    <section
      aria-labelledby="cb-bond-ai-card-title"
      className="overflow-hidden rounded-[24px] border border-[#dbc8b6] bg-gradient-to-br from-[#3b241c] to-[#6d4938] p-4 text-white shadow-sm"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/12 text-[#f6d8a7]" aria-hidden="true">
          <Sparkles size={21} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[#e9c996]">Conversational ordering</p>
          <h2 id="cb-bond-ai-card-title" className="mt-0.5 text-lg font-black">Order with BOND</h2>
          <p className="mt-1 text-sm font-semibold leading-relaxed text-[#f5eade]">
            Tell BOND what you feel like in English, Hindi or Hinglish. Review the basket before checkout.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={action}
        disabled={disabled}
        data-requires-online="true"
        className="mt-4 flex min-h-11 w-full items-center justify-between rounded-2xl bg-[#fff8ee] px-4 text-sm font-black text-[#3b241c] disabled:cursor-not-allowed disabled:opacity-55 focus:outline-none focus:ring-2 focus:ring-[#f6d8a7]"
      >
        <span className="inline-flex items-center gap-2">
          {!signedIn && <LockKeyhole size={16} aria-hidden="true" />}
          {!authRestored
            ? 'Restoring your session...'
            : signedIn ? 'Chat with BOND' : 'Sign in to order with BOND'}
        </span>
        <ArrowRight size={17} aria-hidden="true" />
      </button>

      <p className="mt-2 text-[11px] font-bold leading-relaxed text-[#eadfd2]">
        {unavailableReason || (signedIn
          ? `Uses the live ${storeName || 'selected store'} menu. Nothing is placed automatically.`
          : 'Secure phone verification is required before any AI conversation starts.')}
      </p>
    </section>
  );
}
