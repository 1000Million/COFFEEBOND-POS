# Staff POS pre-payment guest bill

Staff Hosting moved from `c5ed8b8a89430c6a` to **`5c92eb70b152f2d2`** on 02 December 2026 at 00:53:32 IST. Customer Hosting stayed at `7282dc18c8094d1c`. No live sale, provider collection, physical print, menu write or journal reset was performed. The publication required no billing pause.

TypeScript, the repository lint command, production build and seven focused tests passed. A second TypeScript check passed on Node 20. The source snapshot independently rebuilt all 102 Staff output files byte-for-byte. The signed offline fixture verified seven behaviors including unchanged journal effects and the ordinary-Chrome restart restriction. Live public smoke reached sign-in at four POS widths and on the Admin route. New uncaught browser errors: 0. ERROR-or-higher entries across the nine services in the bounded release window: 0. Authenticated POS behavior was exercised in isolated fixtures. Authenticated production navigation, actual till adoption, physical output and provider-to-bank settlement remain unverified.

## Reproducing the Staff build

Use the `staff/` source, its locked npm dependencies and Node 22. From this release directory run `mkdir -p evidence release-qualification`, then `node tools/build-general-staff.mjs candidate`. The driver reads the pinned public Firebase browser configuration and writes the active build under `release-qualification/production-build/`. [Active build and source hashes](staff-provenance.json) · [Published identity and package hashes](release.json)

The guarded publisher read back all 3,807 paths. The archive retains 3,728 immutable predecessor paths and adds 77 assets. At existing paths the updated files were `index.html` and `sw.js`. Both the forward and recovery dependency closures passed. The recovery archive restores the preceding shell while retaining the new client’s cached asset references. Recovery was qualified locally and by preflight. Production recovery was not invoked.

## Source mappings

The frontend tree contains module dependencies of the Staff build. For a deployed Function, use its separate `backend/<function>/` source tree and immutable source-generation mapping. Private environment inputs remain with the release operator. [Backend mappings](backend-provenance.json) · [Customer source](../ordering-20261104-7282dc18c8094d1c/README.md)

| Function | Unchanged live revision |
|---|---|
| authorizePosAddOns | `authorizeposaddons-00011-dad` |
| cancelPosRazorpaySession | `cancelposrazorpaysession-00004-zir` |
| commitPosCheckout | `commitposcheckout-00004-wiq` |
| createPosRazorpaySession | `createposrazorpaysession-00005-suv` |
| getPosRazorpayStatus | `getposrazorpaystatus-00005-zez` |
| offlineCash | `offlinecash-00004-pem` |
| posRazorpayWebhook | `posrazorpaywebhook-00005-var` |
| settlePosCheckout | `settleposcheckout-00002-vuh` |
| tableService | `tableservice-00006-vav` |

## Feature changes

| Feature file under `staff/` | Purpose |
|---|---|
| `frontend/components/pos/ReceiptModal.tsx` | Render and print the unpaid review separately from the paid receipt. |
| `frontend/lib/pos/guestBill.ts` | Build the quote with shared pricing and retain its digest for the same reviewed basket. |
| `frontend/lib/pos/posOrderLifecycle.ts` | Define a separate unpaid snapshot that excludes paid status, invoice number and payment details. |
| `frontend/lib/pos/printReceiptElement.ts` | Handle the browser print window, cancellation, blocked popup and print exceptions. |
| `frontend/lib/pos/watchGuestBillSources.ts` | Watch the relevant store prices, add-ons and GST before payment. |
| `frontend/pages/pos/POSHome.tsx` | Expose Print bill before tender and require re-review of an edited quote across service-mode changes, restored drafts and holds. |
| `frontend/pages/pos/POSMobile.css` | Fit the guest-bill and revised-review controls into the mobile Current sale and Payment screens. |
| `scripts/test-guest-bill-print.mjs` | Check the unpaid renderer, quote, print boundary and restored review identity. |

## Release qualification

| Area | Expected | Actual | Status | Evidence | Remaining action |
|---|---|---|---|---|---|
| 1. Authentication and roles | Respect assigned stores and discounts | Authorized fixture roles passed. Both live routes reached sign-in in a fresh browser. | PARTIAL | Role fixture and live route smoke | Confirm authenticated navigation on an idle live till. |
| 2. Stores and products | Price authorized products and add-ons | Store scope, add-on prices and catalog repricing passed. | PASS | Signed-in browser and add-on fixtures | None. |
| 3. Cash, UPI and split | Collect the accepted amount once | Cash, manual UPI and split matched the reviewed and paid receipts. Ordinary Cash checkout also passed. | PASS | Tender and retry fixtures | None. |
| 4. Discounts and review | Require review after a change | Store and role caps passed. The edited bill stayed guarded through a mode switch, reload, hold/recall and a second signed-in tab. | PASS | Original failures and corrected retained-basket runs | None. |
| 5. Hold, recall and delete | Keep the basket and existing draft lifecycle | A held bill recalled its reviewed amount. An independent new basket checked out normally. Existing draft/deletion guards were reused. | PARTIAL | Retained-basket and prior draft qualification | Confirm saved work on each idle till after adoption. |
| 6. KOT and routing | Guest printing sends zero KOTs | Print and reprint had zero effects. Eventual checkout and retry kept one set of KOTs. | PARTIAL | Emulator counters and unchanged routing scope | Confirm paper routing at the physical station. |
| 7. Customer acceptance | Preserve payment-first and fulfillment | Customer source and served bytes matched the prior qualified release. Acceptance and rejection coverage was reused. | PASS | Customer provenance and prior fulfillment fixtures | None. |
| 8. Stock and void | Consume only at accepted sale | Guest printing, cancel and failure preserved stock. Settlement retries preserved original movements. Existing void evidence retained. | PASS | Financial emulator and prior void qualification | None. |
| 9. Reports, GST and summaries | Reconcile ₹174.83 and original historical values | ₹166.50 taxable, ₹8.33 GST, ₹4.16 CGST and ₹4.17 SGST reconciled. Historical ₹174.825 kept its frozen amount and original reference. | PASS | Receipt, saved payment, report and historical recovery fixtures | None. |
| 10. Permissions and deployment scope | Preserve security controls and customer service | Readback matched all nine Functions, customer Hosting, Firestore rules and indexes. Only Staff Hosting was published. | PASS | Pre/post control-plane comparison | None. |
| 11. Managed payments | Prevent a second collection during uncertainty | Closing an expired panel reproduced INVALID_RECOVERY_REQUEST on both versions. The original remained guarded. Late capture and duplicate webhook retries settled once. | PARTIAL | Baseline/candidate provider emulator comparison | Track the inherited panel diagnostic and verify bank settlement separately. |
| 12. Customer mobile ordering | Preserve the live customer PWA | All 31 active build files reproduced and all 44 published files matched. No customer order or OTP was submitted. | PARTIAL | Fresh customer build, live asset reads and prior mobile fixtures | Physical handset, SMS and fulfillment checks remain open. |
| 13. Availability and menu | Protect current assortment and recipes | Selected Iced Cappuccino and Sector 51 policy records matched before and after. Existing add-on fixtures passed. | PARTIAL | Scoped live record hashes and add-on qualification | Physical assortment and kitchen validation remain open. |
| 14. Receipts and printing | Clearly identify unpaid review and reconcile the paid copy | Unpaid label, GST/no-GST displays, 360/390/430/1280 px layouts and print cancellation/failure passed in the browser. | PARTIAL | Renderer, responsive Chrome runs and captured print document | Verify legibility and paper output on the intended café printer. |

## Store update

The four operating stores may continue billing. On an idle online till, finish any checkout, resolve pending payment by its original reference and sync outstanding offline work. Choose **Refresh** when Staff displays **A new version is available**. On a populated Takeaway or Delivery cart, check **Print bill** before selecting tender. Keep Sector 51 closed to new billing and preserve its journal and enrollment. Individual till adoption requires an operator check.
