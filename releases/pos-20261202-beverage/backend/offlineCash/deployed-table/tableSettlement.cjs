'use strict';

const { tableTotals, tableLineTotals } = require('./domain.cjs');
const { ROUNDING_POLICY, calculatePosSettlement, splitLineGstPaise, paiseFromRupees } = require('../posSettlementPaise.mjs');

function componentFields(amounts, legal, treatment) {
  if (!legal?.gstRegistered || !legal.gstin || treatment?.mode === 'NO_GST') return {};
  return { cgst: amounts.cgst, sgst: amounts.sgst, igst: 0, cess: 0 };
}

// Each index refers to the original sent line, even when a cancelled line
// contributes zero. The order total and every saved item use one allocation.
function tableSettlement(lines, discountPercent, policy, legal, treatment) {
  if (policy !== ROUNDING_POLICY) return {
    totals: tableTotals(lines, discountPercent),
    amounts: lines.map(line => tableLineTotals(line, discountPercent)),
  };
  const result = calculatePosSettlement(lines.map(line => ({
    ...line, quantity: line.cancelled ? 0 : line.quantity,
  })), discountPercent);
  const { lines: amounts, cgst, sgst, ...totals } = result;
  const components = componentFields({ cgst, sgst }, legal, treatment);
  const byLine = components.cgst === undefined ? null : splitLineGstPaise(amounts);
  return { totals: {
    ...totals, discountPercent, gstTotal: totals.taxTotal, roundingPolicy: policy,
    ...components,
  }, amounts: byLine ? amounts.map((line,i) => ({ ...line, ...byLine[i], igst: 0, cess: 0 })) : amounts };
}

function exactPaise(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER / 100) return false;
  return paiseFromRupees(value) / 100 === value;
}

module.exports = { tableSettlement, componentFields, exactPaise, ROUNDING_POLICY, paiseFromRupees };
