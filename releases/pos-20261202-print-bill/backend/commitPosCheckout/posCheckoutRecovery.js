'use strict';

const { HttpsError } = require('firebase-functions/v2/https');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { isAuthorizedStaffProfile } = require('./complimentaryAuthorizationPolicy');
const { FINANCIAL_VERSION, contentDigest, documentId, sanitizeId } = require('./posCheckoutFinancials');

const RETIREMENTS = 'posCheckoutRetirements';
const AUDIT = 'posCheckoutRecoveryAudit';
const RECOVERY_VERSION = 1;
const MAX_AUTHORIZATIONS = 100;
const PROVIDER = 'SERVER_CANONICAL_ADD_ONS';
const OWNERSHIP_KEYS = ['version', 'staffUid', 'storeId', 'orderId', 'authorizationId', 'basketIdentity', 'basketFingerprint', 'sourceVersionHash'];
const fail = (code, message) => { throw new HttpsError(code, message); };
const uncertain = (orderId, reasonCode) => ({ status: 'UNCERTAIN', orderId, reasonCode });
function retirementRef(db, orderId) { return db.collection(RETIREMENTS).doc(orderId); }
function safeId(value) { try { return documentId(value); } catch { fail('invalid-argument', 'Invalid recovery request.'); } }
function exactId(value, maximum = 480) {
  return typeof value === 'string' && value.length > 0 && value.length <= maximum && value === value.trim()
    && !value.includes('/') && value !== '.' && value !== '..';
}
function validRecoveryBinding(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === OWNERSHIP_KEYS.length && OWNERSHIP_KEYS.every(key => Object.hasOwn(value, key))
    && value.version === RECOVERY_VERSION && ['staffUid', 'storeId', 'orderId', 'authorizationId'].every(key => exactId(value[key]))
    && typeof value.basketIdentity === 'string' && value.basketIdentity.length > 0 && value.basketIdentity.length <= 300000
    && ['basketFingerprint', 'sourceVersionHash'].every(key => typeof value[key] === 'string' && /^[a-f0-9]{64}$/.test(value[key]));
}
function normalizeRecoveryRequest(value) {
  const keys = ['operation', 'orderId', 'storeId', 'idempotencyKey', 'payloadHash', 'previousPayloadHashes', 'recoveryBinding', 'reason', 'resolution'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))
    || !['RECOVERY_STATUS', 'RETIRE_PENDING'].includes(value.operation)) fail('invalid-argument', 'Invalid recovery request.');
  const orderId = safeId(value.orderId);
  const idempotencyKey = safeId(value.idempotencyKey);
  if (idempotencyKey.length > 120 || sanitizeId(idempotencyKey, 120) !== idempotencyKey || orderId !== sanitizeId(`POS_${idempotencyKey}`, 180)) fail('invalid-argument', 'Recovery requires the original checkout identity.');
  const validHash = hash => typeof hash === 'string' && hash.length > 0 && hash.length <= 200 && hash === hash.trim();
  if (!validHash(value.payloadHash) || value.previousPayloadHashes !== undefined && (!Array.isArray(value.previousPayloadHashes) || value.previousPayloadHashes.length > 10 || value.previousPayloadHashes.some(hash => !validHash(hash)))) fail('invalid-argument', 'Invalid recovery request.');
  if (value.recoveryBinding !== undefined && !validRecoveryBinding(value.recoveryBinding)) fail('invalid-argument', 'Invalid recovery request.');
  const input = { operation: value.operation, orderId, storeId: safeId(value.storeId), idempotencyKey, payloadHash: value.payloadHash, payloadHashes: [...new Set([value.payloadHash, ...(value.previousPayloadHashes || [])])],
    ...(value.recoveryBinding !== undefined ? { recoveryBinding: value.recoveryBinding } : {}) };
  if (value.operation === 'RECOVERY_STATUS') {
    if (value.reason !== undefined || value.resolution !== undefined) fail('invalid-argument', 'Invalid recovery request.');
    return input;
  }
  // Recovery records contain a reviewed reason code, never free text or customer details.
  if (!['REVIEWED_NO_PAYMENT', 'VERIFIED_PAID_REPLACEMENT'].includes(value.reason)
    || !value.resolution || typeof value.resolution !== 'object' || Array.isArray(value.resolution)) fail('invalid-argument', 'Invalid recovery request.');
  const { kind, replacementOrderId } = value.resolution;
  if (Object.keys(value.resolution).some(key => !['kind', 'replacementOrderId'].includes(key))
    || !['NO_PAYMENT_REVIEWED', 'PAID_REPLACEMENT'].includes(kind)
    || kind === 'NO_PAYMENT_REVIEWED' && (replacementOrderId !== undefined || value.reason !== 'REVIEWED_NO_PAYMENT')
    || kind === 'PAID_REPLACEMENT' && value.reason !== 'VERIFIED_PAID_REPLACEMENT') fail('invalid-argument', 'Invalid recovery request.');
  if (kind === 'PAID_REPLACEMENT' && safeId(replacementOrderId) === orderId) fail('invalid-argument', 'Invalid recovery request.');
  return { ...input, reason: value.reason, resolution: { kind, ...(kind === 'PAID_REPLACEMENT' ? { replacementOrderId: safeId(replacementOrderId) } : {}) } };
}

function validManualAuthorization(authorization, orderId) {
  return authorization?.provider === PROVIDER && authorization.orderId === orderId
    && !authorization.sourceOnlineOrderId && authorization.financials?.version === FINANCIAL_VERSION
    && typeof authorization.staffUid === 'string' && !!authorization.staffUid
    && typeof authorization.storeId === 'string' && !!authorization.storeId
    && !!authorization.canonicalItems && !!authorization.financialRequest;
}
function authorizationVersionHash(authorization) {
  return contentDigest({ financials: authorization.financials, canonicalItems: authorization.canonicalItems, financialRequest: authorization.financialRequest });
}
// Selection identity excludes presentation, prices, customer data and random line IDs.
// Sorting preserves duplicate rows: two identical lines are never collapsed into one.
function basketSelectionIdentity(items, savedItems = false) {
  const rows = savedItems ? items : items && typeof items === 'object' && !Array.isArray(items) ? Object.values(items) : null;
  if (!Array.isArray(rows) || !rows.length || rows.length > 30) return null;
  const compare = (left, right) => { const a = JSON.stringify(left); const b = JSON.stringify(right); return a < b ? -1 : a > b ? 1 : 0; };
  const selections = [];
  for (const row of rows) {
    const menuItemId = savedItems ? row?.menuItemId : row?.parentProductId;
    if (!exactId(menuItemId, 120) || !Number.isInteger(row?.quantity) || row.quantity < 1 || row.quantity > 20
      || !Array.isArray(row.addOns) || row.addOns.length > 40) return null;
    const addOns = [];
    for (const addOn of row.addOns) {
      if (!exactId(addOn?.groupId, 80) || !exactId(addOn?.optionId, 80) || !Number.isInteger(addOn?.quantity) || addOn.quantity < 1 || addOn.quantity > 20) return null;
      addOns.push({ groupId: addOn.groupId, optionId: addOn.optionId, quantity: addOn.quantity });
    }
    selections.push({ menuItemId, quantity: row.quantity, addOns: addOns.sort(compare) });
  }
  return JSON.stringify(selections.sort(compare));
}
function checkoutRecoveryBinding(authorizationId, authorization) {
  if (!exactId(authorizationId) || !validManualAuthorization(authorization, authorization?.orderId)) return null;
  const basketIdentity = basketSelectionIdentity(authorization.canonicalItems);
  if (!basketIdentity) return null;
  const binding = { version: RECOVERY_VERSION, staffUid: authorization.staffUid, storeId: authorization.storeId, orderId: authorization.orderId, authorizationId,
    basketIdentity, basketFingerprint: createHash('sha256').update(basketIdentity).digest('hex'), sourceVersionHash: authorizationVersionHash(authorization) };
  return validRecoveryBinding(binding) ? binding : null;
}
// Protocol membership is verified against authenticated scope and canonical server
// selections, then persisted on the existing authorization. It is not a UI version flag.
const CHECKOUT_CONTEXT_KEYS = ['version', 'staffUid', 'storeId', 'originalOrderId', 'idempotencyKey', 'basketIdentity'];
const POS_REFRESH_REQUIRED = 'POS updated — refresh required. Keep this basket and any pending checkout reference.';
function verifiedCheckoutContext(value, { staffUid, storeId, orderId, canonicalItems }) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== CHECKOUT_CONTEXT_KEYS.length || !CHECKOUT_CONTEXT_KEYS.every(key => Object.hasOwn(value, key))
    || value.version !== 1 || value.staffUid !== staffUid || value.storeId !== storeId || value.originalOrderId !== orderId
    || !exactId(value.idempotencyKey, 120) || sanitizeId(value.idempotencyKey, 120) !== value.idempotencyKey
    || orderId !== sanitizeId(`POS_${value.idempotencyKey}`, 180)
    || typeof value.basketIdentity !== 'string' || !value.basketIdentity.length || value.basketIdentity.length > 300000
    || canonicalItems && value.basketIdentity !== basketSelectionIdentity(canonicalItems)) fail('failed-precondition', POS_REFRESH_REQUIRED);
  return Object.fromEntries(CHECKOUT_CONTEXT_KEYS.map(key => [key, value[key]]));
}
function assertCheckoutCommitContext(input, authorization, staffUid) {
  const context = verifiedCheckoutContext(input.checkoutContext, { staffUid, storeId: authorization.storeId, orderId: input.orderId, canonicalItems: authorization.canonicalItems });
  const binding = checkoutRecoveryBinding(input.authorizationId, authorization);
  if (context.idempotencyKey !== input.idempotencyKey || !isDeepStrictEqual(context, authorization.checkoutContext)
    || !validRecoveryBinding(input.recoveryBinding) || !binding || !isDeepStrictEqual(input.recoveryBinding, binding)) fail('failed-precondition', POS_REFRESH_REQUIRED);
}
function retirementBindingDigest({ orderId, idempotencyKey, payloadHashes, staffUid, storeId, recoveryBinding }) {
  return contentDigest({ orderId, idempotencyKey, payloadHashes: [...payloadHashes].sort(), staffUid, storeId, recoveryBinding });
}

// A bounded complete snapshot is required. No amount/time matching or inferred payment.
async function verifiedSavedSale({ transaction, db, snapshot, scope, input, paidReplacement = false, expectedBinding }) {
  if (!snapshot.exists) return null;
  const order = snapshot.data();
  if (order.source !== 'POS' || order.status !== 'COMPLETED' || order.createdByUserId !== scope.staffUid || order.storeId !== scope.storeId
    || order.financialAuthorizationVersion !== FINANCIAL_VERSION || !order.addOnAuthorizationId
    || !order.clientCheckoutIdempotencyKey || !order.checkoutPayloadHash || !order.checkoutContentDigest
    || order.tableSessionId || order.onlineOrderId || order.paymentProvider || order.paymentMethod === 'RAZORPAY'
    || !paidReplacement && (order.clientCheckoutIdempotencyKey !== input.idempotencyKey || !input.payloadHashes.includes(order.checkoutPayloadHash))) return null;
  const [authorizationSnapshot, items, payments] = await Promise.all([
    transaction.get(db.collection('posAddOnAuthorizations').doc(safeId(order.addOnAuthorizationId))),
    transaction.get(snapshot.ref.collection('items').limit(31)), transaction.get(snapshot.ref.collection('payments').limit(31)),
  ]);
  const authorization = authorizationSnapshot.exists ? authorizationSnapshot.data() : null;
  const plan = authorization?.financials;
  if (!validManualAuthorization(authorization, snapshot.id) || authorization.used !== true || authorization.recoveryDisposition
    || authorization.staffUid !== scope.staffUid || authorization.storeId !== scope.storeId
    || items.size > 30 || payments.size > 30 || !Array.isArray(plan.itemIds) || !Array.isArray(plan.paymentIds)
    || !isDeepStrictEqual(order.financialItemIds, plan.itemIds) || !isDeepStrictEqual(order.financialPaymentIds, plan.paymentIds)
    || !isDeepStrictEqual([...items.docs.map(doc => doc.id)].sort(), [...plan.itemIds].sort())
    || !isDeepStrictEqual([...payments.docs.map(doc => doc.id)].sort(), [...plan.paymentIds].sort())) return null;
  if (!plan.itemIds.length || new Set(plan.itemIds).size !== plan.itemIds.length || new Set(plan.paymentIds).size !== plan.paymentIds.length) return null;
  const savedBinding = checkoutRecoveryBinding(authorizationSnapshot.id, authorization);
  const savedBasketIdentity = basketSelectionIdentity(items.docs.map(item => item.data()), true);
  if (!savedBinding || savedBasketIdentity !== savedBinding.basketIdentity
    || expectedBinding && savedBasketIdentity !== expectedBinding.basketIdentity) return null;
  for (const key of ['subtotal', 'discountPercent', 'discountAmount', 'taxableAmount', 'taxTotal', 'gstTotal', 'grandTotal', 'paymentStatus', 'paymentMethod', 'commercialStatus']) if (order[key] !== plan[key]) return null;
  for (const key of ['subtotal', 'discountPercent', 'discountAmount', 'taxableAmount', 'taxTotal', 'gstTotal', 'grandTotal']) if (!Number.isFinite(plan[key]) || plan[key] < 0) return null;
  if (order.discountTotal !== plan.discountAmount || order.discount !== plan.discountAmount || (order.isSplitPayment === true) !== plan.isSplitPayment) return null;
  for (const item of items.docs) for (const key of ['lineSubtotal', 'lineDiscount', 'lineTaxable', 'lineTax', 'lineTotal']) if (!plan.lines?.[item.id] || !Number.isFinite(plan.lines[item.id][key]) || plan.lines[item.id][key] < 0 || item.data()[key] !== plan.lines[item.id][key]) return null;
  for (const payment of payments.docs) {
    const row = payment.data(); const expected = plan.payments?.[payment.id];
    if (!expected || row.provider || row.verifiedServerSide || !Number.isFinite(row.amount) || row.amount < 0 || ['method', 'amount', 'paymentIndex'].some(key => row[key] !== expected[key])) return null;
  }
  if (paidReplacement && (plan.paymentStatus !== 'PAID' || plan.commercialStatus === 'COMPLIMENTARY' || plan.paymentMethod === 'COMPLIMENTARY' || !Number.isFinite(plan.grandTotal) || plan.grandTotal <= 0
    || !payments.size || payments.docs.some(doc => !['CASH', 'UPI', 'CARD', 'SWIGGY', 'ZOMATO', 'CREDIT'].includes(doc.data().method)))) return null;
  return { savedOrder: { id: snapshot.id, ...order }, savedItems: plan.itemIds.map(id => ({ id, ...items.docs.find(doc => doc.id === id).data() })), savedPayments: plan.paymentIds.map(id => ({ id, ...payments.docs.find(doc => doc.id === id).data() })), existingOrderId: snapshot.id,
    recoveryBinding: expectedBinding || savedBinding };
}

async function effectSnapshots({ transaction, db, orderId, idempotencyKey }) {
  const orderRef = db.collection('orders').doc(orderId);
  const queries = [orderRef.collection('items'), orderRef.collection('payments'),
    db.collection('kotItems').where('orderId', '==', orderId),
    db.collection('stockMovements').where('orderId', '==', orderId), db.collection('stockMovements').where('referenceId', '==', orderId),
    db.collection('pendingInventoryConsumption').where('orderId', '==', orderId),
    db.collection('posRazorpaySessions').where('orderId', '==', orderId),
    db.collection('reportingFactsV1').where('sourceId', '==', orderId)];
  const snapshots = await Promise.all(queries.map(query => transaction.get(query.limit(1))));
  const factId = createHash('sha256').update(JSON.stringify(['order', orderId])).digest('hex');
  const directFact = await transaction.get(db.collection('reportingFactsV1').doc(factId));
  // The current POS provider derives this reference solely from the original nonce.
  const sessionId = `POSRZP_${createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 48).toUpperCase()}`;
  const deterministicSession = await transaction.get(db.collection('posRazorpaySessions').doc(sessionId));
  return { any: snapshots.some(snapshot => !snapshot.empty) || directFact.exists || deterministicSession.exists,
    razorpay: !snapshots[6].empty || deterministicSession.exists };
}

async function recoverPendingCheckout({ admin, db, request }) {
  const uid = request.auth?.uid;
  if (!uid) fail('unauthenticated', 'Staff sign-in is required.');
  const input = normalizeRecoveryRequest(request.data);
  return db.runTransaction(async transaction => {
    const markerRef = retirementRef(db, input.orderId); const auditRef = db.collection(AUDIT).doc(input.orderId);
    const [staffSnapshot, order, marker, audit, authorizations] = await Promise.all([
      transaction.get(db.collection('users').doc(uid)), transaction.get(db.collection('orders').doc(input.orderId)), transaction.get(markerRef), transaction.get(auditRef),
      transaction.get(db.collection('posAddOnAuthorizations').where('orderId', '==', input.orderId).limit(MAX_AUTHORIZATIONS + 1)),
    ]);
    const profile = staffSnapshot.exists ? staffSnapshot.data() : null;
    if (!profile || profile.isActive !== true || !['ADMIN', 'STORE_MANAGER', 'CASHIER'].includes(profile.role)) fail('permission-denied', 'Active assigned staff and store are required.');
    if (input.operation === 'RETIRE_PENDING' && profile.role !== 'ADMIN') fail('permission-denied', 'Admin review is required to retire a checkout.');
    if (authorizations.empty || authorizations.size > MAX_AUTHORIZATIONS) return uncertain(input.orderId, authorizations.empty ? 'NO_AUTHORIZATION_EVIDENCE' : 'AUTHORIZATION_LIMIT_EXCEEDED');
    const rows = authorizations.docs.map(snapshot => ({ id: snapshot.id, ref: snapshot.ref, data: snapshot.data() }));
    const scope = rows[0].data;
    if (rows.some(row => !validManualAuthorization(row.data, input.orderId) || row.data.staffUid !== scope.staffUid || row.data.storeId !== scope.storeId)) return uncertain(input.orderId, 'AUTHORIZATION_SCOPE_UNCERTAIN');
    if (scope.storeId !== input.storeId) return uncertain(input.orderId, 'AUTHORIZATION_SCOPE_UNCERTAIN');
    if (!isAuthorizedStaffProfile(profile, scope.storeId)) fail('permission-denied', 'Active assigned staff and store are required.');
    if (profile.role !== 'ADMIN' && uid !== scope.staffUid) fail('permission-denied', 'Active assigned staff and store are required.');
    // Admin review never transfers the original staff member's checkout ownership.
    if (input.operation === 'RETIRE_PENDING' && uid !== scope.staffUid) fail('permission-denied', 'Only the original staff member can retire this checkout.');
    if (input.operation === 'RETIRE_PENDING' && !input.recoveryBinding) return uncertain(input.orderId, 'OWNERSHIP_REQUIRED');
    let selectedBinding;
    if (input.recoveryBinding) {
      const selected = rows.find(row => row.id === input.recoveryBinding.authorizationId);
      selectedBinding = selected && checkoutRecoveryBinding(selected.id, selected.data);
      if (!selectedBinding || !isDeepStrictEqual(selectedBinding, input.recoveryBinding)) return uncertain(input.orderId, 'OWNERSHIP_MISMATCH');
    } else if (rows.length === 1) {
      selectedBinding = checkoutRecoveryBinding(rows[0].id, rows[0].data);
    }
    const store = await transaction.get(db.collection('stores').doc(safeId(scope.storeId)));
    if (!store.exists) return uncertain(input.orderId, 'STORE_EVIDENCE_UNAVAILABLE');
    if (order.exists) {
      if (marker.exists || audit.exists) return uncertain(input.orderId, 'RETIRED_IDENTITY_HAS_SALE');
      const saved = await verifiedSavedSale({ transaction, db, snapshot: order, scope, input, expectedBinding: input.recoveryBinding ? selectedBinding : undefined });
      return saved ? { status: 'COMMITTED', storeId: scope.storeId, staffUid: scope.staffUid, ...saved } : uncertain(input.orderId, 'SAVED_ORDER_REQUIRES_REVIEW');
    }
    const effects = await effectSnapshots({ transaction, db, orderId: input.orderId, idempotencyKey: input.idempotencyKey });
    if (effects.any) return uncertain(input.orderId, effects.razorpay ? 'PROVIDER_SESSION_PRESENT' : 'PARTIAL_EFFECTS_PRESENT');
    if (marker.exists || audit.exists) {
      const saved = marker.exists ? marker.data() : null; const record = audit.exists ? audit.data() : null;
      const retiredAuthorization = rows.find(row => row.id === saved?.recoveryBinding?.authorizationId);
      const retiredBinding = retiredAuthorization && checkoutRecoveryBinding(retiredAuthorization.id, retiredAuthorization.data);
      const knownHashes = saved?.payloadHashes;
      const validKnownHashes = Array.isArray(knownHashes) && knownHashes.length > 0 && knownHashes.length <= 11 && new Set(knownHashes).size === knownHashes.length
        && knownHashes.every(hash => typeof hash === 'string' && hash.length > 0 && hash.length <= 200 && hash === hash.trim());
      const expectedBindingDigest = validKnownHashes ? retirementBindingDigest({ ...input, payloadHashes: knownHashes, staffUid: scope.staffUid, storeId: scope.storeId, recoveryBinding: retiredBinding }) : null;
      if (!saved || !record || !validKnownHashes || input.payloadHashes.some(hash => !knownHashes.includes(hash))
        || !retiredBinding || !isDeepStrictEqual(saved.recoveryBinding, retiredBinding)
        || input.recoveryBinding && !isDeepStrictEqual(input.recoveryBinding, retiredBinding)
        || saved.version !== RECOVERY_VERSION || saved.orderId !== input.orderId || saved.idempotencyKey !== input.idempotencyKey || !knownHashes.includes(saved.payloadHash)
        || saved.staffUid !== scope.staffUid || saved.storeId !== scope.storeId || saved.retirementId !== input.orderId || record.retirementId !== saved.retirementId
        || record.bindingDigest !== saved.bindingDigest || saved.bindingDigest !== expectedBindingDigest || !Array.isArray(record.authorizations)
        || ['version', 'orderId', 'idempotencyKey', 'payloadHash', 'payloadHashes', 'staffUid', 'storeId', 'recoveryBinding', 'actorUid', 'actorRole', 'reason', 'resolutionKind', 'replacementOrderId'].some(key => !isDeepStrictEqual(saved[key], record[key]))
        || saved.actorRole !== 'ADMIN' || saved.actorUid !== scope.staffUid || !['NO_PAYMENT_REVIEWED', 'PAID_REPLACEMENT'].includes(saved.resolutionKind)
        || !isDeepStrictEqual(record.authorizations.map(row => row.id).sort(), rows.map(row => row.id).sort())
        || rows.some(row => { const previous = record.authorizations.find(entry => entry.id === row.id); return previous?.previousUsed !== false || previous.financialVersion !== row.data.financials.version || previous.versionHash !== authorizationVersionHash(row.data); })
        || rows.some(row => row.data.used !== true || row.data.recoveryDisposition !== 'RETIRED_WITHOUT_SALE' || row.data.recoveryRetirementId !== saved.retirementId)) return uncertain(input.orderId, 'RETIREMENT_EVIDENCE_UNCERTAIN');
      return { status: 'DISMISSED', orderId: input.orderId, storeId: scope.storeId, staffUid: scope.staffUid, recoveryBinding: retiredBinding, retirementId: saved.retirementId, resolutionKind: saved.resolutionKind, ...(saved.replacementOrderId ? { replacementOrderId: saved.replacementOrderId } : {}) };
    }
    if (rows.some(row => row.data.used !== false)) return uncertain(input.orderId, 'AUTHORIZATION_USE_UNCERTAIN');
    if (input.operation === 'RECOVERY_STATUS') return { status: 'REVIEW_REQUIRED', orderId: input.orderId, storeId: scope.storeId, staffUid: scope.staffUid, ...(selectedBinding ? { recoveryBinding: selectedBinding } : {}) };
    if (input.resolution.kind === 'PAID_REPLACEMENT') {
      const replacement = await transaction.get(db.collection('orders').doc(input.resolution.replacementOrderId));
      const savedReplacement = await verifiedSavedSale({ transaction, db, snapshot: replacement, scope, input, paidReplacement: true, expectedBinding: selectedBinding });
      if (!savedReplacement) return uncertain(input.orderId, 'REPLACEMENT_NOT_VERIFIED');
    }
    const timestamp = admin.firestore.FieldValue.serverTimestamp();
    const bindingDigest = retirementBindingDigest({ ...input, staffUid: scope.staffUid, storeId: scope.storeId, recoveryBinding: selectedBinding });
    const record = { version: RECOVERY_VERSION, retirementId: input.orderId, orderId: input.orderId, idempotencyKey: input.idempotencyKey, payloadHash: input.payloadHash,
      payloadHashes: input.payloadHashes, bindingDigest, recoveryBinding: selectedBinding, staffUid: scope.staffUid, storeId: scope.storeId, actorUid: uid, actorRole: profile.role, reason: input.reason,
      resolutionKind: input.resolution.kind, ...(input.resolution.replacementOrderId ? { replacementOrderId: input.resolution.replacementOrderId } : {}), createdAt: timestamp };
    // All reads precede writes. Updating every matching authorization conflicts with
    // the original manual writer's transaction; its retry sees used=true and refuses.
    for (const row of rows) transaction.update(row.ref, { used: true, recoveryDisposition: 'RETIRED_WITHOUT_SALE', recoveryRetirementId: input.orderId, recoveryRetiredAt: timestamp });
    transaction.create(markerRef, record);
    transaction.create(auditRef, { ...record, authorizations: rows.map(row => ({ id: row.id, previousUsed: row.data.used, previousUsedAt: row.data.usedAt || null, previousOrderNumber: row.data.orderNumber || null, previousRecoveryDisposition: row.data.recoveryDisposition || null, financialVersion: row.data.financials.version, versionHash: authorizationVersionHash(row.data) })) });
    return { status: 'DISMISSED', orderId: input.orderId, storeId: scope.storeId, staffUid: scope.staffUid, recoveryBinding: selectedBinding, retirementId: input.orderId, resolutionKind: input.resolution.kind, ...(input.resolution.replacementOrderId ? { replacementOrderId: input.resolution.replacementOrderId } : {}) };
  });
}

module.exports = { POS_REFRESH_REQUIRED, verifiedCheckoutContext, assertCheckoutCommitContext, RETIREMENTS, AUDIT, RECOVERY_VERSION, MAX_AUTHORIZATIONS, retirementRef, checkoutRecoveryBinding, normalizeRecoveryRequest, recoverPendingCheckout, verifiedSavedSale };
