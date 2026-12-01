'use strict';

const { randomUUID } = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');

const CODES = new Set(['invalid-argument', 'unauthenticated', 'permission-denied', 'not-found', 'already-exists', 'failed-precondition', 'aborted', 'deadline-exceeded', 'resource-exhausted', 'unavailable', 'internal']);
// Only literal, reviewed validation messages receive a specific public reason.
// Never forward an exception message, request, provider response or user data.
const REASONS = new Map([
  ['POS updated — refresh required. Keep this basket and any pending checkout reference.', 'POS_REFRESH_REQUIRED'],
  ['This checkout is already saved. Recover its original sale.', 'CHECKOUT_ALREADY_SAVED'],
  ['Unsupported checkout request fields.', 'UNSUPPORTED_CHECKOUT_FIELDS'],
  ['Checkout identity and order type are required.', 'INVALID_CHECKOUT_IDENTITY'],
  ['The POS financial authorization was not found.', 'AUTHORIZATION_NOT_FOUND'],
  ['The POS financial authorization does not match this checkout.', 'AUTHORIZATION_SCOPE_MISMATCH'],
  ['The checkout financial snapshot does not match the server-authorized sale.', 'FINANCIAL_SNAPSHOT_MISMATCH'],
  ['The POS financial authorization is expired or already used.', 'AUTHORIZATION_UNAVAILABLE'],
  ['This checkout requires the current financial authorization client.', 'FINANCIAL_CLIENT_VERSION_REQUIRED'],
  ['This checkout identity has been retired.', 'CHECKOUT_RETIRED'],
  ['Invalid recovery request.', 'INVALID_RECOVERY_REQUEST'],
  ['Recovery requires the original checkout identity.', 'INVALID_RECOVERY_IDENTITY'],
  ['Admin review is required to retire a checkout.', 'ADMIN_REVIEW_REQUIRED'],
  ['Only the original staff member can retire this checkout.', 'ORIGINAL_STAFF_REQUIRED'],
  ['Active assigned staff and store are required.', 'STAFF_STORE_ACCESS_REQUIRED'],
  ['Split payment must equal the canonical total.', 'SPLIT_TOTAL_MISMATCH'],
  ['Unsupported counter payment method.', 'UNSUPPORTED_COUNTER_TENDER'],
  ['Unsupported counter payment row.', 'UNSUPPORTED_COUNTER_TENDER'],
  ['Invalid checkout text.', 'CHECKOUT_TEXT_INVALID'],
  ['Enter a valid Indian mobile number.', 'CUSTOMER_PHONE_INVALID'],
  ['Financial authorization has no canonical request.', 'AUTH_CANONICAL_REQUEST_MISSING'],
  ['Canonical prices, eligibility or selections changed. Refresh this checkout safely before retrying.', 'CANONICAL_CART_CHANGED'],
  ['Derived checkout effect identities collide. No sale was committed.', 'EFFECT_IDENTITY_COLLISION'],
  ['The completed checkout could not be read. Keep its original identity for recovery.', 'SAVED_RESULT_UNAVAILABLE'],
  ['Staff sign-in is required.', 'STAFF_SIGN_IN_REQUIRED'],
  ['Complimentary checkout requires a positive menu value.', 'COMP_VALUE_REQUIRED'],
  ['Complimentary checkout requires its verified customer and reason.', 'COMP_DETAILS_REQUIRED'],
  ['Unexpected complimentary fields.', 'COMP_FIELDS_UNEXPECTED'],
  ['Checkout retry conflict: the saved sale has a different checkout identity or content.', 'CHECKOUT_RETRY_CONFLICT'],
  ['The selected store is not active for POS checkout.', 'STORE_INACTIVE'],
  ['This staff account cannot consume inventory at the configured store.', 'INVENTORY_SCOPE_REQUIRED'],
  ['The order sequence requires review.', 'COUNTER_INVALID'],
  ['The inventory configuration requires review before this sale can be committed.', 'INVENTORY_CONFIG_REVIEW_REQUIRED'],
  ['Complimentary phone verification is expired, used, or does not match this sale.', 'COMP_VERIFICATION_UNAVAILABLE'],
  ['Store GST settings require Admin review.', 'STORE_GST_REVIEW_REQUIRED'],
  ['Store GST changed. Review the basket before starting a new payment.', 'STORE_GST_CHANGED'],
  ['Store legal/GST source requires Admin review.', 'STORE_GST_SOURCE_INVALID'],
  ['Store legal/GST source is unavailable or chained.', 'STORE_GST_SOURCE_UNAVAILABLE'],
  ['Store and order references are required.', 'AUTH_STORE_ORDER_REQUIRED'],
  ['Active staff profile is required.', 'STAFF_PROFILE_REQUIRED'],
  ['This staff account cannot authorize add-ons at the selected store.', 'AUTH_STORE_SCOPE_REQUIRED'],
  ['The selected store is not active.', 'STORE_INACTIVE'],
  ['One or more selected add-ons are invalid.', 'ADD_ON_SELECTION_INVALID'],
  ['One or more selected add-on quantities are invalid.', 'ADD_ON_QUANTITY_INVALID'],
  ['Please submit between 1 and 30 cart items.', 'CART_ITEM_COUNT_INVALID'],
  ['One or more cart items are invalid.', 'CART_ITEM_INVALID'],
  ['One or more products are no longer available.', 'PRODUCT_UNAVAILABLE'],
  ['One or more product references changed.', 'PRODUCT_REFERENCE_CHANGED'],
  ['One or more product references changed. Refresh the menu and try again.', 'PRODUCT_REFERENCE_CHANGED'],
  ['One or more products are no longer available at this store.', 'PRODUCT_STORE_UNAVAILABLE'],
  ['Add-ons are not available for this product.', 'PRODUCT_ADD_ON_UNAVAILABLE'],
  ['Beverage add-ons are not available for this product category.', 'CATEGORY_ADD_ON_UNAVAILABLE'],
  ['One or more selected add-on groups do not belong to this product.', 'ADD_ON_GROUP_MISMATCH'],
  ['One or more selected add-on options are not enabled for this product.', 'ADD_ON_OPTION_MISMATCH'],
  ['Add-on options are not enabled for this product.', 'ADD_ON_OPTIONS_DISABLED'],
  ['One or more selected add-on groups are inactive.', 'ADD_ON_GROUP_INACTIVE'],
  ['An exact-distinct add-on group is not configured with one exact selection count.', 'ADD_ON_GROUP_CONFIGURATION_INVALID'],
  ['Exact-distinct choices cannot repeat one option as a quantity.', 'ADD_ON_DISTINCT_QUANTITY_INVALID'],
  ['One or more selected add-on options are inactive or unavailable.', 'ADD_ON_OPTION_UNAVAILABLE'],
  ['Unsupported checkout role.', 'FINANCIAL_ROLE_INVALID'],
  ['Canonical cart is required.', 'CANONICAL_CART_REQUIRED'],
  ['Canonical item membership mismatch.', 'CANONICAL_MEMBERSHIP_MISMATCH'],
  ['Canonical item identity mismatch.', 'CANONICAL_IDENTITY_MISMATCH'],
  ['Invalid canonical quantity.', 'CANONICAL_QUANTITY_INVALID'],
  ['Invalid canonical add-ons.', 'CANONICAL_ADD_ON_INVALID'],
  ['Canonical add-on sum mismatch.', 'CANONICAL_ADD_ON_SUM_MISMATCH'],
  ['Split payment needs 1–30 tender rows.', 'SPLIT_ROWS_REQUIRED'],
  ['Unexpected split payment rows.', 'SPLIT_ROWS_UNEXPECTED'],
  ['Complimentary checkout cannot include payments.', 'COMP_PAYMENTS_UNEXPECTED'],
  ['Derived payment identity collision.', 'PAYMENT_IDENTITY_COLLISION'],
]);
// These labels and role limits are fixed server vocabulary, never request text.
for (const limit of [10, 20, 100]) REASONS.set(`Discount exceeds the ${limit}% limit for this role.`, 'DISCOUNT_LIMIT_EXCEEDED');
for (const label of ['authorization reference', 'order reference', 'product reference', 'add-on group reference', 'component reference', 'store reference', 'complimentary authorization', 'order item reference', 'document reference']) REASONS.set(`Invalid ${label}.`, 'CHECKOUT_REFERENCE_INVALID');
for (const label of ['discount percentage', 'canonical base price', 'canonical add-on total', 'canonical tax rate', 'canonical add-on price', 'canonical add-on tax', 'calculated amount', 'split payment amount']) REASONS.set(`Invalid ${label}.`, 'FINANCIAL_VALUE_INVALID');
const MESSAGES = {
  'invalid-argument': 'Checkout validation failed.',
  unauthenticated: 'Staff sign-in is required.',
  'permission-denied': 'This staff account cannot perform this checkout operation.',
  'failed-precondition': 'Checkout requires review. Keep the original reference.',
  'already-exists': 'Checkout identity requires review. Keep the original reference.',
};

async function withCheckoutDiagnostics(stage, operation) {
  try { return await operation(); }
  catch (error) {
    const code = CODES.has(error?.code) ? error.code : 'internal';
    const diagnosticId = randomUUID();
    const knownReason = REASONS.get(error?.message);
    const reasonCode = knownReason || (code === 'invalid-argument' ? 'CHECKOUT_VALIDATION_FAILED' : 'CHECKOUT_OPERATION_FAILED');
    logger.write({ severity: 'ERROR', message: 'pos_checkout_diagnostic', code, diagnosticId, stage, reasonCode });
    // Exact membership in the static allow-list is required to reveal a message.
    const publicMessage = knownReason ? error.message : MESSAGES[code] || 'Checkout could not be confirmed. Keep the original reference.';
    throw new HttpsError(code, publicMessage, { code, diagnosticId, reasonCode });
  }
}

module.exports = { withCheckoutDiagnostics };
