import { calculateLegacyTotals } from '../pos/posTotals';
import { calculatePosSettlement } from '../pos/posSettlementPaise.mjs';
import { customerMobile } from '../pos/customerMobile';
export { customerMobile };
export function tableTotals(lines: any[], discountPercent = 0, usePaise = true) {
  if (usePaise) {
    const {subtotal, discountAmount, taxableAmount, taxTotal, grandTotal} = calculatePosSettlement(lines.filter(line => !line.cancelled), discountPercent);
    return {subtotal, discountPercent, discountAmount, taxableAmount, taxTotal, gstTotal:taxTotal, grandTotal};
  }
  const items = lines.filter(l => !l.cancelled).map(l => ({ price:l.baseUnitPrice, quantity:l.quantity, taxRate:l.taxRate, addOns:l.addOns }));
  const totals = calculateLegacyTotals(items, discountPercent, 0);
  const money=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
  return {...Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,money(v)])),gstTotal:money(totals.taxTotal)};
}
export function legacyTableLineTotals(line:any, discountPercent:number) {
  const totals=calculateLegacyTotals([{price:line.baseUnitPrice,quantity:line.cancelled?0:line.quantity,taxRate:line.taxRate,addOns:line.addOns}],discountPercent,0);
  return {lineSubtotal:totals.subtotal,lineDiscount:totals.discountAmount,lineTaxable:totals.taxableAmount,lineTax:totals.taxTotal,lineTotal:totals.grandTotal};
}
