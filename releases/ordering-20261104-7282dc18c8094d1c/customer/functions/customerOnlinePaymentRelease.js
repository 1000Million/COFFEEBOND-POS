'use strict';

const { HttpsError } = require('firebase-functions/v2/https');
const policy = require('./policies/customerOnlinePaymentRelease.json');

// A reviewed release hold, not a GST-registration default or a legal-data verifier.
// Remove a store only after supplier verification and the other payment gates pass.
// Apply only to initiation; existing payment verification/recovery must remain live.
function assertCustomerOnlinePaymentAvailable(store) {
  if (!store || [store.id, store.code, store.storeCode].some(value => (
    policy.heldStoreIdentifiers.includes(String(value || '').trim())
  ))) {
    throw new HttpsError('failed-precondition', policy.customerMessage);
  }
}

module.exports = { assertCustomerOnlinePaymentAvailable };
