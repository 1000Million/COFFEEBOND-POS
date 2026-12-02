# Staff beverage configuration

Staff Hosting `8431f4def5d82e10` went live on 02 December 2026 at 14:47:06 IST, replacing `d2c2bf3a19989095`. The publisher verified all 3,960 paths, including 3,881 immutable predecessor paths. Customer Hosting is `7282dc18c8094d1c`.

Staff Admin can configure store-scoped additive and replacement options with a milk and foam recipe editor and an effective BOM preview. Add-ons → Sell individually previews the linked item's price, serving BOM, GST and KOT routing. Proposed menu configuration remains dormant. The Iced Cappuccino price is ₹250 and its existing BOM remains empty.

Signed-in production Admin verified the Staff options controls and the standalone price, serving BOM, GST and KOT preview without saving. The live Iced Cappuccino preview required approved inventory inputs. The full effective BOM preview passed with measured synthetic inputs. Cloud Run startup and 100% ready-revision traffic passed for all nine checked services. Four customer Functions, the public menu, Firestore rules and indexes and the Sector 51 policy metadata matched their predecessors. The bounded Cloud Run log check returned zero ERROR-or-higher entries. The authenticated store picker showed document overflow at two narrow Computer widths. The store-picker layout is unchanged from the predecessor.

The forward and compatible rollback manifests are recorded below. Restore the retained predecessor Staff shell first if required. Keep readers compatible with outstanding originals, including historical ₹174.825 receipts. The fallback offlineCash archive is the corrected `9e5c5ff9…` reader. Software deployment requested no till pause. The prior observed time for the full forward or recovery sequence was approximately 12 minutes each before final checks.

[Software release manifest](RELEASE-MANIFEST.json) · [Staff build provenance](provenance.json) · [Function file hashes and revisions](backend-provenance.json) · [14-area QA](RELEASE-QA.md)

| Function | Previous revision | Verified live revision |
|---|---|---|
| `getPosRazorpayStatus` | `getposrazorpaystatus-00005-zez` | `getposrazorpaystatus-00006-kek` |
| `cancelPosRazorpaySession` | `cancelposrazorpaysession-00004-zir` | `cancelposrazorpaysession-00005-sup` |
| `posRazorpayWebhook` | `posrazorpaywebhook-00005-var` | `posrazorpaywebhook-00006-jes` |
| `createPosRazorpaySession` | `createposrazorpaysession-00005-suv` | `createposrazorpaysession-00006-dex` |
| `authorizePosAddOns` | `authorizeposaddons-00011-dad` | `authorizeposaddons-00012-qaw` |
| `commitPosCheckout` | `commitposcheckout-00004-wiq` | `commitposcheckout-00005-hug` |
| `tableService` | `tableservice-00006-vav` | `tableservice-00007-nid` |
| `offlineCash` | `offlinecash-00004-pem` | `offlinecash-00005-gun` |
| `settlePosCheckout` | `settleposcheckout-00002-vuh` | `settleposcheckout-00002-vuh` |
