# Staff recovery and Add-ons retry

Staff Hosting `d2c2bf3a19989095` went live on 02 December 2026 at 13:15:48 IST, replacing `5c92eb70b152f2d2`. The guarded publisher verified all 3,883 paths, including 3,805 immutable predecessor paths. Customer Hosting is `7282dc18c8094d1c`.

The sealed Staff artifact includes expired managed-UPI recovery and identical Add-ons definition retries. A closed payment panel checks the original managed session. Its local guard clears only on verified capture tied to the original sale and draft. An exactly repeated Add-ons definition save adds zero audit rows. The composite source-test adjustment is included in the source snapshot.

The local release evidence covers frozen ₹174.825 recovery, ₹174.83 GST rounding, receipt/KOT/stock effects, mobile checkout and Print bill. Fresh production browser smoke reached Staff POS and Admin sign-in. Authenticated live navigation and till adoption are unverified. Severity ERROR or higher in the nine services during the recorded publication window totalled 0. Physical printing and provider-to-bank settlement remain unverified.

The candidate and the retained recovery package passed local hash and simulated publication checks. Production rollback was unused. The predecessor shell can be restored with the verified recovery package while retaining forward assets. [Source, build and archive hashes](provenance.json)

## Build entry

Use Node 22 and install the snapshot's locked dependencies with `npm ci --prefix releases/pos-20261202-staff-recovery/staff` from the repository root. Run `npm run dev:staff` with the isolated local Firebase emulators, or `npm run build:staff` to reproduce the production frontend. [Development guide](../../DEVELOPMENT.md)

The Staff-only source snapshot contains its existing build dependencies. For deployed Functions, use the independently mapped sources under [the prior release](../pos-20261202-print-bill/backend-provenance.json). The five recipe-substitution candidates remain on the development branch. [Customer ordering source](../ordering-20261104-7282dc18c8094d1c/README.md)

| Function | Live revision |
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

[14-area release QA](RELEASE-QA.md)
