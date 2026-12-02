// Prices and rates enter as decimal rupees and percentages. Work in integer
// decimal units until allocating the final paise, including mixed-rate add-ons.
export const ROUNDING_POLICY = 'GST_HALF_UP_PAISE_V1';

function nonnegative(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError('Invalid ' + label);
  }
  return value;
}

function decimal(value) {
  const [mantissa, exponent = '0'] = String(nonnegative(value, 'decimal')).split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  const places = fraction.length - Number(exponent);
  let units = BigInt(integer + fraction);
  if (places < 0) units *= 10n ** BigInt(-places);
  return { units, places: Math.max(0, places) };
}

function scaleTo(value, places) {
  return value.units * 10n ** BigInt(places - value.places);
}

function halfUp(numerator, denominator) {
  return (numerator * 2n + denominator) / (2n * denominator);
}

function safeInteger(units) {
  const number = Number(units);
  if (!Number.isSafeInteger(number)) throw new RangeError('Amount exceeds safe paise precision');
  return number;
}

export function paiseFromRupees(value) {
  const d = decimal(value);
  return safeInteger(halfUp(d.units * 100n, 10n ** BigInt(d.places)));
}

export function splitGstPaise(gstPaise) {
  if (!Number.isSafeInteger(gstPaise) || gstPaise < 0) throw new RangeError('Invalid GST paise');
  const central = Math.floor(gstPaise / 2);
  return { cgst: central / 100, sgst: (gstPaise - central) / 100 };
}

// Alternating odd line paise preserves the invoice split in both component
// columns. The first (and any unmatched) odd paise belongs to SGST.
export function splitLineGstPaise(lines) {
  let oddToState = true;
  return lines.map(({ lineTax }) => {
    const tax = paiseFromRupees(lineTax);
    let central = Math.floor(tax / 2);
    if (tax % 2 === 1) {
      if (!oddToState) central++;
      oddToState = !oddToState;
    }
    return { cgst: central / 100, sgst: (tax - central) / 100 };
  });
}

// Round the invoice sum once, then give leftover paise to the largest
// fractional remainders. Original line order breaks exact ties.
function allocate(numerators, denominator) {
  const parts = numerators.map(value => value / denominator);
  const total = numerators.reduce((sum, value) => sum + value, 0n);
  let remaining = halfUp(total, denominator) - parts.reduce((sum, value) => sum + value, 0n);
  const ranking = numerators.map((value, index) => ({ index, remainder: value % denominator }));
  ranking.sort((a, b) => a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1);
  for (const { index } of ranking) {
    if (remaining === 0n) break;
    parts[index]++;
    remaining--;
  }
  return parts;
}

export function calculatePosSettlement(lines, discountPercent = 0) {
  if (nonnegative(discountPercent, 'discount') > 100) throw new RangeError('Discount exceeds 100%');
  const discount = decimal(discountPercent);
  let pricePlaces = 0, ratePlaces = discount.places;
  const components = lines.map(line => {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 0) throw new RangeError('Invalid item quantity');
    const component = (price, rate, count) => {
      const amount = decimal(price);
      const tax = decimal(rate);
      pricePlaces = Math.max(pricePlaces, amount.places);
      ratePlaces = Math.max(ratePlaces, tax.places);
      return { amount, tax, count: BigInt(count) * BigInt(line.quantity) };
    };
    const parts = [component(line.baseUnitPrice, line.taxRate, 1)];
    for (const addOn of line.addOns || []) {
      // Canonical add-on snapshots include the original unit price and count.
      // Their precomputed totalPrice can already contain a binary rounding tail.
      if (addOn.unitPrice != null && Number.isSafeInteger(addOn.quantity) && addOn.quantity > 0) {
        parts.push(component(addOn.unitPrice, addOn.taxRate, addOn.quantity));
      } else {
        parts.push(component(addOn.totalPrice, addOn.taxRate, 1));
      }
    }
    return parts;
  });

  const priceScale = 10n ** BigInt(pricePlaces);
  const percentScale = 100n * 10n ** BigInt(ratePlaces);
  const discountUnits = scaleTo(discount, ratePlaces);
  const gross = [], tax = [];
  for (const parts of components) {
    let lineValue = 0n, lineTaxBasis = 0n;
    for (const part of parts) {
      const value = scaleTo(part.amount, pricePlaces) * part.count;
      lineValue += value;
      lineTaxBasis += value * scaleTo(part.tax, ratePlaces);
    }
    gross.push(lineValue * 100n);
    tax.push(lineTaxBasis * (percentScale - discountUnits) * 100n);
  }

  const subtotals = allocate(gross, priceScale);
  const discounts = allocate(subtotals.map(value => value * discountUnits), percentScale);
  const taxes = allocate(tax, priceScale * percentScale * percentScale);
  const sum = parts => parts.reduce((acc, value) => acc + value, 0n);
  const rupees = amount => safeInteger(amount) / 100;
  const subtotal = sum(subtotals), discountAmount = sum(discounts), gst = sum(taxes);
  const taxable = subtotal - discountAmount;
  return {
    subtotal: rupees(subtotal), discountAmount: rupees(discountAmount), taxableAmount: rupees(taxable),
    taxTotal: rupees(gst), grandTotal: rupees(taxable + gst), ...splitGstPaise(safeInteger(gst)),
    lines: subtotals.map((value, i) => ({
      lineSubtotal: rupees(value), lineDiscount: rupees(discounts[i]), lineTaxable: rupees(value - discounts[i]),
      lineTax: rupees(taxes[i]), lineTotal: rupees(value - discounts[i] + taxes[i]),
    })),
  };
}
