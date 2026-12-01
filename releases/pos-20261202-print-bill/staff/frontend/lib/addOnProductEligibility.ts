// Same POS catalog exclusions enforced by authorizePosAddOns.isHardExcludedProduct.
// Keep these separate from category defaults: explicit assignments work for eligible beverages.
const excludedCodes = new Set([
  'HOUSE_BLEND_BEANS_250G', 'ALMONDS', 'MUSHROOM_MELT', 'BUTTER_COOKIE', 'COOKIEE',
  'AMERICANO', 'PANEER_SANDWICH', 'BUTTER_CROISSANT', 'V_C_BURST', 'ORANGE_ESPRESSO_TONIC',
  'DOUBLE_CHOCOLATE_COOKIE', 'ALMOND_CROISSANT',
]);

export function posExcludesAddOns(product: { code?: string }) {
  return excludedCodes.has(String(product.code || '').trim().replace(/\s+/g,' ').slice(0,80).toUpperCase());
}
