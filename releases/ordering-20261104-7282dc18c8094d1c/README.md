# Customer ordering source for Hosting 7282dc18c8094d1c

The November 4 customer release at order.coffeebond.in uses the source in `customer/` and its shared module in `function/`. Firebase Hosting identifies this release as `sites/coffee-bond-order/channels/live/releases/1793763220053000`. The guest-bill publication on December 2 targeted Staff only.

The [provenance manifest](provenance.json) records 240 source files, the private build environment fingerprint, 31 active build outputs and the 44-file publication including retained chunks. The release check reproduced all 31 active output files byte-for-byte from these sources with the locked dependencies and the verified original production browser configuration.

From `customer/`, install the locked dependencies with `npm ci`, supply the authorized production Vite browser configuration, and run `npx vite build --config vite.customer.config.ts`. The build creates `dist-customer/`. The functions and policy modules within this source tree belong to the original build workspace. The Hosting mapping certifies the customer frontend. Deployment identities for independently released Staff services are recorded separately.
