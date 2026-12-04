# Settlement QA

The separate settlement Function is `settleposcheckout-00002-vuh`. Its deployed revision did not change in the beverage release. Source reviewed from `releases/pos-20261202-print-bill/backend/settlePosCheckout/posCheckoutSettlement.js`. No payment or settlement was created for this task.

The callable validates order/operation IDs, allowed tender types, positive amounts, cash received/change, active staff permissions and store eligibility. It accepts eligible completed unpaid/partial manual orders and excludes table sessions, complimentary sales and Razorpay-managed payments. It validates saved line and order financials, including the canonical authorization membership and totals. Tender allocation must equal the saved outstanding amount.

Payment documents use deterministic IDs derived from original order and operation identities. The Firestore transaction writes payment rows, updates the original order and records the request hash and result under the operation ID. A retry with the identical request returns that result. A reused operation ID with different content or ownership is rejected. This supplies callback-loss recovery by retrying the same operation and reading the original order/operation record. The Function does not verify Razorpay provider capture or bank settlement.

| Test | Expected | Actual | Status | Evidence |
|---|---|---|---|---|
| Lifecycle, staff/store authorization and amount checks | Reject ineligible orders and inconsistent amounts | Verified by source review; production revision unchanged | PASS | Deployed source and revision record |
| Same-operation retry and changed-request rejection | Return prior result once, reject mismatched payload | Deterministic payment IDs, request hash and operation record are present | PASS | Deployed source review |
| Callback-loss recovery | Retry original operation without a second payment | Transactional operation record supports recovery; no live settlement invoked | PARTIAL | Source review only |
| Razorpay provider/bank reconciliation | Reconcile actual collection evidence | Not exercised. No configured provider sandbox evidence was available in this task | NOT TESTED | No test account/settlement evidence |

Safest follow-up is an emulator or authorized sandbox fixture for success, lost-response retry, changed-payload rejection and original-reference readback. No live payment is needed.
