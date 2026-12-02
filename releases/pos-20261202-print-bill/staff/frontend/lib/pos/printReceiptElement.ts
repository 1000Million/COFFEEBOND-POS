// Both counter documents use the browser's selected printer, paper size and page settings.
const receiptStyles = `
  @page { size: auto; margin: 2mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { color: #000; background: #fff; font: 12px/1.35 ui-monospace, monospace; }
  main { width: 100%; padding: 1mm; overflow-wrap: anywhere; }
  .text-center { text-align: center; }
  .flex { display: flex; gap: 2mm; }
  .justify-between { justify-content: space-between; }
  .flex > :first-child { min-width: 0; }
  .flex > :last-child { flex-shrink: 0; white-space: nowrap; }
  .receipt-line, .receipt-total, .receipt-heading { break-inside: avoid; page-break-inside: avoid; }
  .receipt-total { flex-wrap: wrap; align-items: baseline; }
  .receipt-total > :first-child { flex-shrink: 0; max-width: 100%; }
  .receipt-total > :last-child { margin-left: auto; }
  .receipt-heading { break-after: avoid; }
  .font-bold, .font-black { font-weight: bold; }
  .uppercase { text-transform: uppercase; }
  .mb-1, .mb-2 { margin-bottom: 1mm; }
  .mt-1, .mt-2, .mt-3 { margin-top: 1mm; }
  .mb-3, .mb-4, .mb-6 { margin-bottom: 3mm; }
  .pb-1, .pb-2, .pb-6 { padding-bottom: 1mm; }
  .pt-1, .pt-4 { padding-top: 1mm; }
  .space-y-2 > * + *, .space-y-3 > * + * { margin-top: 1mm; }
  .text-xs { font-size: 11px; }
  .text-lg { font-size: 15px; }
  .text-xl { font-size: 17px; }
  .border-b { border-bottom: 1px dashed #666; }
  .border-t { border-top: 1px dashed #666; }
  .receipt-heading { border: 2px solid #000; padding: 2mm 1mm; font-size: 15px; }
`;

/** A null result means the browser accepted the print request. Device delivery is unobservable. */
export function printReceiptElement(
  content: HTMLElement | null = document.getElementById('receipt-area'),
  title = 'Print Receipt',
): string | null {
  if (!content) return 'The print preview is unavailable. Close it and reopen the bill.';
  let popup: Window | null = null;
  try {
    popup = window.open('', '_blank', 'width=400,height=600');
    if (!popup || popup.closed) return 'The print window was blocked. Allow pop-ups for Staff POS and choose Print again.';
    popup.opener = null;
    const page = popup.document;
    page.title = title;
    const styles = page.createElement('style');
    styles.textContent = receiptStyles;
    page.head.appendChild(styles);
    const paper = page.createElement('main');
    for (const node of Array.from(content.childNodes)) paper.appendChild(page.importNode(node, true));
    page.body.replaceChildren(paper);
    const printWindow = popup;
    printWindow.addEventListener('afterprint', () => printWindow.close(), { once: true });
    printWindow.focus();
    printWindow.print();
    return null;
  } catch {
    popup?.close();
    return 'The print dialog could not open. Check the browser or printer and choose Print again.';
  }
}
