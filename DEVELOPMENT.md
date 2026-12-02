# Coffee Bond development and builds

Use Node 22. The root frontend and Firebase files are the historical July tree. Use the source snapshots below for the deployed applications. Create a branch or local candidate for implementation work.

| Surface | Source | Local development | Build |
|---|---|---|---|
| Staff | `releases/pos-20261202-staff-recovery/staff` | `npm run dev:staff` at `http://127.0.0.1:3000/pos` | `npm run build:staff` |
| Customer ordering | `releases/ordering-20261104-7282dc18c8094d1c/customer` | `npm run dev:customer` at `http://127.0.0.1:3001/index-customer.html` | `npm run build:customer` |

Install each app's locked dependencies first.

```sh
npm ci --prefix releases/pos-20261202-staff-recovery/staff
npm ci --prefix releases/ordering-20261104-7282dc18c8094d1c/customer
npm run lint
```

Root `npm run dev` and `npm run build` select Staff. Both dev commands use the `demo-coffee-bond-offline` client project and loopback Firebase emulators. Use isolated fixture data and the emulator ports 9099 (Auth), 8080 (Firestore), 5001 (Functions), and 9199 (Storage). The frontend command does not start the emulators or install a backend.

Staff production build reads the pinned public browser configuration and emits to `releases/pos-20261202-staff-recovery/release-qualification/production-build`. For a byte-identical customer build, supply the authorized original production browser configuration via the customer snapshot's local `.env`. The customer artifact is `dist-customer` under its source directory. [Customer build provenance](releases/ordering-20261104-7282dc18c8094d1c/provenance.json)

The root Hosting deployment and preview commands exit with a release-procedure reference. Production publication uses the exact qualified manifest and retained assets after a separate release decision. Use the standalone Function source and provenance for each service. [Current production source and service mappings](CURRENT_PRODUCTION_SOURCE.md)
