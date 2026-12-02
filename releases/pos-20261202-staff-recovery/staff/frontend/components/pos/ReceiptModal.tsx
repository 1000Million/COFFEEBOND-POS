import React, { useEffect, useRef, useState } from 'react';
import WhatsAppReceiptShare from './WhatsAppReceiptShare';
import { maskMobile } from '../../lib/pos/customerMobile';
import { CheckCircle, FileText, Printer } from 'lucide-react';
import type { GuestBillSnapshot, ReceiptSnapshot } from '../../lib/pos/posOrderLifecycle';
import { receiptGstSplit } from '../../lib/pos/posTax';
import { printReceiptElement as openPrintWindow } from '../../lib/pos/printReceiptElement';
export interface ReceiptModalProps {
  receiptView: ReceiptSnapshot;
  receiptViewTitle: string;
  receiptGst: { cgst: number; sgst: number } | null;
  showGstin: boolean;
  showState: boolean;
  printReceiptElement: () => string | null | void;
  onClose: () => void;
  prepareWhatsAppReceipt?: () => Promise<ReceiptSnapshot>;
  unpaidPreview?: boolean;
  closeLabel?: string;
}
interface GuestBillProps {
  bill: GuestBillSnapshot;
  onClose: () => void;
  onPrintRequest?: () => void;
}

export function GuestBillModal(props: GuestBillProps) {
  return <ReceiptLayout {...props} />;
}

export default function ReceiptModal(props: ReceiptModalProps) {
  return <ReceiptLayout {...props} />;
}

function ReceiptLayout(props: ReceiptModalProps | GuestBillProps) {
  const guest = 'bill' in props;
  const saved = guest ? undefined : props.receiptView;
  const receiptView = guest ? props.bill : props.receiptView;
  const legal = receiptView.order.receiptLegalDetails;
  const registered = receiptView.order.gstTreatmentSnapshot?.mode !== 'NO_GST' && legal?.gstRegistered;
  const showGstin = guest ? Boolean(registered && legal?.gstin) : props.showGstin;
  const showState = guest ? Boolean(registered && legal?.stateName) : props.showState;
  const receiptGst = guest ? receiptGstSplit(receiptView.order) : props.receiptGst;
  const unpaidPreview = guest || props.unpaidPreview;
  const printButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const printable = useRef<HTMLDivElement>(null);
  const [printError, setPrintError] = useState('');
  useEffect(() => {
    if (!guest) return;
    const opener = document.activeElement;
    printButton.current?.focus();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, [guest]);

  function print() {
    const error = guest ? openPrintWindow(printable.current, 'Coffee Bond — Unpaid bill') : props.printReceiptElement();
    setPrintError(typeof error === 'string' ? error : '');
    if (guest && !error) props.onPrintRequest?.();
  }

  return (
        <div className="pos-receipt-overlay fixed inset-0 bg-black/60 z-[190] flex items-center justify-center p-3 sm:p-4"
             role={guest ? 'dialog' : undefined} aria-modal={guest || undefined} aria-label={guest ? 'Unpaid bill for review' : undefined}
             onKeyDown={event => {
               if (!guest) return;
               if (event.key === 'Escape') { event.stopPropagation(); props.onClose(); }
               if (event.key !== 'Tab') return;
               if (event.shiftKey && event.target === printButton.current) { event.preventDefault(); closeButton.current?.focus(); }
               if (!event.shiftKey && event.target === closeButton.current) { event.preventDefault(); printButton.current?.focus(); }
             }}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden flex flex-col max-h-[90vh]">
            <div className={'bg-[#5c4033] text-center text-white shrink-0 relative ' + (guest ? 'flex items-center justify-center gap-2 px-4 py-3' : 'p-6')}>
               {unpaidPreview?<FileText size={guest ? 22 : 48} className={guest ? 'shrink-0' : 'mx-auto mb-3'}/>:<CheckCircle size={48} className="mx-auto mb-3 text-emerald-400" />}
               <h2 className={'font-black tracking-tight ' + (guest ? 'text-lg' : 'text-2xl mb-1')}>{guest ? 'Guest bill' : props.receiptViewTitle}</h2>
               {saved && <p className="text-white/80 font-mono text-sm">{saved.order.orderNumber}</p>}
            </div>

            {/* Printable Receipt Area */}
            <div id={guest ? 'guest-bill-area' : 'receipt-area'} ref={printable} className={'bg-white flex-1 overflow-y-auto custom-scrollbar text-neutral-800 text-sm ' + (guest ? 'p-4' : 'p-6')}>
               {unpaidPreview&&<p className="receipt-heading mb-4 border-2 border-neutral-800 p-3 text-center font-black">{guest ? 'UNPAID — BILL FOR REVIEW' : 'UNPAID BILL PREVIEW — NOT A PAYMENT RECEIPT'}</p>}
               <div className={'text-center border-b border-dashed border-neutral-300 ' + (guest ? 'mb-3 pb-2' : 'mb-6 pb-6')}>
	                 <h1 className="text-xl font-black uppercase tracking-widest mb-1">
	                   {receiptView.order.receiptLegalDetails?.tradeName || receiptView.order.receiptLegalDetails?.legalName || 'Coffee Bond'}
	                 </h1>
	                 <p className="font-bold text-neutral-600">{receiptView.order.storeName}</p>
	                 {receiptView.order.receiptLegalDetails?.legalAddress && (
	                   <p className="mt-1 text-xs text-neutral-500">{receiptView.order.receiptLegalDetails.legalAddress}</p>
	                 )}
	                 {showGstin && (
	                   <p className="mt-1 text-xs font-bold text-neutral-600">GSTIN: {receiptView.order.receiptLegalDetails!.gstin}</p>
	                 )}
	                 {showState && (
	                   <p className="text-xs text-neutral-500">
	                     {receiptView.order.receiptLegalDetails!.stateName}
	                     {receiptView.order.receiptLegalDetails!.stateCode ? ` (${receiptView.order.receiptLegalDetails!.stateCode})` : ''}
	                   </p>
	                 )}
                 <p className="text-neutral-500 mt-2 text-xs">{new Date(receiptView.order.createdAtIso).toLocaleString()}</p>
                 <p className="text-neutral-500 text-xs">Staff: {receiptView.order.createdByName}</p>
                 {receiptView.order.customerName && <p className="text-neutral-500 text-xs mt-1">Guest: {receiptView.order.customerName} {receiptView.order.customerPhone ? `(${maskMobile(receiptView.order.customerPhone)})` : ''}</p>}
                 <p className="font-bold mt-3 border border-neutral-200 inline-block px-3 py-1 rounded-md">{receiptView.order.orderType.replace('_', ' ')} {receiptView.order.tableNumber ? `- Table ${receiptView.order.tableNumber}` : ''}</p>
               </div>

               <div className={'space-y-3 border-b border-dashed border-neutral-300 ' + (guest ? 'mb-3 pb-2' : 'mb-6 pb-6')}>
                 <div className="flex justify-between font-bold text-xs text-neutral-500 uppercase pb-1 border-b border-neutral-100">
                    <span>Item</span>
                    <span>Total</span>
                 </div>
                 {receiptView.items.map((item, i) => (
                   <div key={i} className="receipt-line flex justify-between items-start gap-2 text-sm">
                     <div className="min-w-0 [overflow-wrap:anywhere]">
                       <p className="font-bold leading-tight">{item.itemName}</p>
                       <p className="text-xs text-neutral-500 font-mono">{item.quantity} x ₹{item.unitPrice.toFixed(2)}</p>
                       {(item.addOns || []).map(addOn => (
                         <p key={`${addOn.groupId}-${addOn.optionId}`} className="pl-2 text-xs text-neutral-500">
                           + {addOn.optionName}{addOn.quantity > 1 ? ` x ${addOn.quantity}` : ''} ₹{addOn.totalPrice.toFixed(2)}
                         </p>
                       ))}
                     </div>
                     <span className="shrink-0 font-bold font-mono">₹{item.lineTotal.toFixed(2)}</span>
                   </div>
                 ))}
               </div>

               <div className="space-y-2 mb-6 text-sm">
	                 <div className="flex justify-between text-neutral-500">
	                    <span>{saved?.order.commercialStatus === 'COMPLIMENTARY' ? 'Menu Value' : 'Subtotal'}</span>
	                    <span className="font-mono text-neutral-800">₹{(saved?.order.menuValue ?? receiptView.order.subtotal).toFixed(2)}</span>
	                 </div>
	                 {saved?.order.commercialStatus === 'COMPLIMENTARY' ? (
	                   <div className="flex justify-between text-red-500">
	                     <span>Complimentary Discount</span>
	                     <span className="font-mono">-₹{(saved.order.complimentaryDiscount ?? receiptView.order.discountAmount).toFixed(2)}</span>
	                   </div>
	                 ) : receiptView.order.discountAmount > 0 && (
	                   <div className="flex justify-between text-red-500">
                      <span>Discount ({receiptView.order.discountPercent.toFixed(2)}%)</span>
                      <span className="font-mono">-₹{receiptView.order.discountAmount.toFixed(2)}</span>
                   </div>
                 )}
                 <div className="flex justify-between text-neutral-500">
                    <span>{receiptView.order.gstTreatmentSnapshot?.mode === 'NO_GST' ? 'Amount after discount' : 'Taxable Amount'}</span>
                    <span className="font-mono text-neutral-800">₹{receiptView.order.taxableAmount.toFixed(2)}</span>
                 </div>
                 {!receiptGst && receiptView.order.roundingPolicy === 'GST_HALF_UP_PAISE_V1' && receiptView.order.gstTotal > 0 && (
                   <div className="flex justify-between text-neutral-500">
                     <span>{guest ? 'Tax on bill' : 'Tax on saved bill'}</span><span className="font-mono text-neutral-800">₹{receiptView.order.gstTotal.toFixed(2)}</span>
                   </div>
                 )}
                 {receiptGst && (
                   <>
                     <div className="flex justify-between text-neutral-500">
                        <span>CGST</span>
                        <span className="font-mono text-neutral-800">₹{receiptGst.cgst.toFixed(2)}</span>
                     </div>
                     <div className="flex justify-between text-neutral-500">
                        <span>SGST</span>
                        <span className="font-mono text-neutral-800">₹{receiptGst.sgst.toFixed(2)}</span>
                     </div>
                     <div className="flex justify-between text-neutral-500 pb-2 border-b border-neutral-100">
                        <span>Total GST</span>
                        <span className="font-mono text-neutral-800">₹{receiptView.order.gstTotal.toFixed(2)}</span>
                     </div>
                   </>
                 )}
	                 <div className="receipt-total flex justify-between font-black text-lg pt-1">
	                    <span>{guest ? 'Total amount due' : saved?.order.commercialStatus === 'COMPLIMENTARY' ? 'Amount Payable' : 'Bill total'}</span>
	                    <span className="font-mono">₹{receiptView.order.grandTotal.toFixed(2)}</span>
	                 </div>
	               </div>

	               {saved && <div className="text-xs font-bold text-neutral-500 mb-6">
	                 {saved.order.commercialStatus === 'COMPLIMENTARY' ? (
	                   <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-center text-amber-900">
	                     <p className="font-black">COMPLIMENTARY — NO PAYMENT REQUIRED</p>
	                     <p>Payment Status: NOT REQUIRED</p>
	                   </div>
                 ) : saved.order.isSplitPayment ? (
                   <div className="rounded-lg border border-neutral-100 p-3 space-y-1">
                     <p className="text-center uppercase tracking-widest text-neutral-400 mb-2">Split Payment</p>
                     {saved.payments.map((payment, index) => (
                       <div key={`${payment.method}-${index}`} className="flex justify-between">
                         <span>{payment.method}</span>
                         <span className="font-mono">₹{payment.amount.toFixed(2)}</span>
                       </div>
                     ))}
                   </div>
                 ) : (
                   <p className="text-center">Payment Method: {saved.order.paymentMethod}</p>
                 )}
	                 {saved.order.commercialStatus !== 'COMPLIMENTARY' && (
	                   <p className="text-center mt-2">{saved.order.paymentStatus || 'PAID'}</p>
	                 )}
               </div>}

               <div className="text-center font-bold text-neutral-400 pt-4 border-t border-dashed border-neutral-300">
                 Thank you! Keep Brewing.
               </div>
            </div>

            {!guest&&!unpaidPreview&&<WhatsAppReceiptShare prepare={props.prepareWhatsAppReceipt}/>}
            {printError && <p role="alert" className="px-4 py-2 text-sm font-bold text-red-700">{printError}</p>}
            <div className="p-4 bg-neutral-50 border-t border-neutral-200 grid grid-cols-2 gap-2 shrink-0">
               <button
                 ref={printButton} type="button" onClick={print}
                 className="flex items-center justify-center gap-2 bg-white border border-neutral-200 hover:bg-neutral-100 text-neutral-700 font-bold py-3 rounded-xl transition-colors"
               >
                 <Printer size={18} /> Print
               </button>
               <button
                 ref={closeButton} type="button" onClick={props.onClose}
                 className="bg-[#5c4033] hover:bg-[#4a332a] text-white font-bold py-3 rounded-xl transition-colors"
               >
                 {guest ? 'Back to sale' : props.closeLabel ?? 'New Order'}
               </button>
            </div>
          </div>
        </div>
  );
}
