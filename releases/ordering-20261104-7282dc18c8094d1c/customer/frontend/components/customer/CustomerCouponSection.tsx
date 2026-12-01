type Props = {
  value: string;
  appliedCode: string | null;
  checking: boolean;
  disabled: boolean;
  error: string;
  onChange: (value: string) => void;
  onApply: () => void;
  onRemove: () => void;
};

export default function CustomerCouponSection({ value, appliedCode, checking, disabled, error, onChange, onApply, onRemove }: Props) {
  return (
    <section className="mt-4 border-t border-[#e4d7c8] pt-4" aria-label="Coupon Code">
      {appliedCode ? (
        <div className="flex min-h-11 items-center justify-between gap-2">
          <span className="rounded-full bg-[#e5f2ec] px-3 py-2 text-sm font-bold text-[#1c6546]">{appliedCode} applied</span>
          <button type="button" disabled={disabled} onClick={onRemove} className="min-h-11 px-3 text-sm font-bold underline disabled:opacity-50">Remove coupon</button>
        </div>
      ) : (
        <>
          <label className="block text-sm font-bold">
            Coupon Code
            <span className="mt-2 flex gap-2">
              <input value={value} onChange={event => onChange(event.target.value)} disabled={disabled || checking} maxLength={40} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="Enter coupon code" className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#d8cbbb] bg-white px-3 text-base uppercase disabled:opacity-50" />
              <button type="button" disabled={disabled || checking || !value.trim()} onClick={onApply} className="min-h-11 rounded-xl bg-[#2d2019] px-4 text-sm font-bold text-white disabled:opacity-50">{checking ? 'Checking…' : 'Apply'}</button>
            </span>
          </label>
          {!!value && <button type="button" disabled={disabled} onClick={onRemove} className="min-h-11 text-sm font-bold underline disabled:opacity-50">Clear code</button>}
        </>
      )}
      <p role="status" aria-live="polite" className="mt-1 text-sm text-[#9b3528]">{error}</p>
    </section>
  );
}
