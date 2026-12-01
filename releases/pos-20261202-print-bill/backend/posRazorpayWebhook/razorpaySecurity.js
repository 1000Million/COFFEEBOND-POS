'use strict';
const { HttpsError } = require('firebase-functions/v2/https');
const { createHash } = require('node:crypto');
function paymentEnvironment(db, keyId, requiredMode, session) {
  const project = db.projectId;
  const mode = /^rzp_live_[A-Za-z0-9]+$/.test(keyId || '') ? 'LIVE'
    : /^rzp_test_[A-Za-z0-9]+$/.test(keyId || '') ? 'TEST' : null;
  const isolated = /^demo-[a-z0-9-]+$/.test(project || '')
    && /^(127\.0\.0\.1|localhost):[0-9]+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '');
  if (!mode || mode !== requiredMode || (!isolated && (project !== 'coffee-bond-pos' || mode !== 'LIVE'))) {
    throw new HttpsError('failed-precondition', 'Razorpay environment is not authorized for financial writes.');
  }
  const identity = { mode, keyFingerprint: createHash('sha256').update(keyId).digest('hex') };
  const saved = session?.paymentEnvironment;
  if (saved && (saved.mode !== identity.mode || saved.keyFingerprint !== identity.keyFingerprint)) {
    throw new HttpsError('failed-precondition', 'Razorpay session environment does not match the server identity.');
  }
  return identity;
}
// Re-read under the same transaction as the update: a delayed failure must not
// overwrite a concurrently committed successful payment or its saved order.
async function updateUnfinalizedSession(db, sessionRef, finalOrderRef, patch, expectedProviderOrderId) {
  return db.runTransaction(async tx => {
    const [s, o] = await Promise.all([tx.get(sessionRef), tx.get(finalOrderRef)]);
    if (!s.exists) return false;
    const current = s.data();
    if (o.exists || current.onlineOrderId || ['ORDER_CREATED', 'PAYMENT_CAPTURED'].includes(current.status)) return false;
    if (expectedProviderOrderId && current.razorpayOrderId !== expectedProviderOrderId) return false;
    tx.set(sessionRef, patch, { merge: true });
    return true;
  });
}
function assertRefundIdentity(refund, entity) {
  if (entity?.id !== refund.providerRefundId || entity?.payment_id !== refund.providerPaymentId
      || !Number.isSafeInteger(Number(entity?.amount)) || Number(entity.amount) !== Number(refund.amountPaise)
      || (entity.currency && entity.currency !== 'INR')) {
    throw new HttpsError('failed-precondition', 'Razorpay refund identity or amount does not match.');
  }
}
module.exports = { paymentEnvironment, updateUnfinalizedSession, assertRefundIdentity };
