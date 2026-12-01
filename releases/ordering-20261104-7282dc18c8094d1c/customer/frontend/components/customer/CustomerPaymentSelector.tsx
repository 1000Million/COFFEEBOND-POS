import { Check, CreditCard } from 'lucide-react';
import { ONLINE_PAYMENT_UNAVAILABLE_MESSAGE } from '../../lib/customerOnlinePayment';

type Props = {
  value: 'RAZORPAY';
  disabled?: boolean;
  onlinePaymentUnavailable?: boolean;
};

/** Online-only customer payment display. Creates no order or payment. */
const METHODS: Array<{
  value: 'RAZORPAY';
  title: string;
  description: string;
  loyaltyNote: string;
  Icon: typeof CreditCard;
}> = [
  {
    value: 'RAZORPAY',
    title: 'Pay Online',
    /* Deliberately not "payment complete": the cafe still has to accept, so the card
       says so. Shortening this to "Pay securely online." removed the only place the
       customer was told that before paying — the action bar's footnote is about the
       cart, and the tracking screen only exists after the money has moved. */
    description: 'Pay securely in the app before the café accepts your order.',
    loyaltyNote: 'Earn BOND points on eligible orders.',
    Icon: CreditCard,
  },
];

export default function CustomerPaymentSelector({ value, disabled = false, onlinePaymentUnavailable = false }: Props) {
  return (
    <fieldset className="mt-4" disabled={disabled}>
      <legend className="cb-customer-eyebrow">Payment</legend>
      <div className="mt-2 space-y-2" role="radiogroup" aria-label="Payment method">
        {METHODS.map(({ value: methodValue, title, description, loyaltyNote, Icon }) => {
          const selected = value === methodValue;
          const unavailable = methodValue === 'RAZORPAY' && onlinePaymentUnavailable;
          return (
            <button
              key={methodValue}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={unavailable}
              className={`cb-customer-payment-card flex w-full items-start gap-3 p-3 text-left ${selected ? 'is-selected' : ''}`}
            >
              <span className="cb-customer-payment-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block cb-customer-title text-sm font-black">{title}</span>
                <span className="block cb-customer-muted break-words text-[12px] font-semibold">{unavailable ? ONLINE_PAYMENT_UNAVAILABLE_MESSAGE : description}</span>
                {!unavailable && <span className="mt-1 block cb-customer-muted break-words text-[11px] font-semibold opacity-80">{loyaltyNote}</span>}
              </span>
              <span
                className={`cb-customer-payment-tick flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${selected ? 'is-on' : ''}`}
                aria-hidden="true"
              >
                {selected && <Check size={14} />}
              </span>
              <span className="sr-only">{selected ? 'Selected' : 'Not selected'}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
