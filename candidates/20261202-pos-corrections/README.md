# December 2 POS development candidate

The release snapshots under `releases/` remain the source of record for current production. This overlay starts from Staff `5c92eb70b152f2d2` and the independently pinned Function revisions recorded in those snapshots. The candidate manifest identifies every changed production-source member and archive hash.

Use Node 22 to materialize the candidate into a new directory.

```sh
node candidates/20261202-pos-corrections/materialize.mjs /path/to/new-pos-candidate
node --test candidates/20261202-pos-corrections/recipe.test.cjs
cd /path/to/new-pos-candidate
npm ci --prefix staff
npm --prefix staff run lint
node tools/build-general-staff.mjs candidate
```

See the repository's development guide for running isolated loopback Firebase emulators. The build artifacts are local, under `release-qualification/production-build`.

## Staff recovery and Add-ons

The callable client omits an absent manual recovery binding. Firebase serializes an undefined value in an object to null, which violated the existing recovery validator. Managed attempts check the provider using the deterministic session ID derived from the stored original checkout key. Uncertain statuses retain the original guard. To retire a successfully captured local guard the till verifies the original staff, store, basket, order, hash, session and captured tender, then uses the existing guarded draft clearing transaction. No callable, authentication or payment state machine change is required for this Staff fix.

## Product-specific recipe substitutions

Each reviewed finished good can have `recipeSubstitutions` entries bound to an existing group/option and explicit store IDs. Each rule selects one alternative and removes exact existing raw or prep BOM rows by type, code, UOM and per-serving quantity. Positive measured raw-stock rows supply the liquid and any foam raw dose. An unchanged foam line stays in the recipe when the owner approves retaining it. The configured replacement option cannot also have a positive modifier inventory mapping. Other additive modifiers and standalone SKUs retain their own consumption.

Canonical checkout resolves the recipe from server records. The manual checkout binds it to the authorization and rejects unreviewed drift before a new commitment. Managed payment creation saves the effective BOM in the original session. A sent table round and an accepted offline lease use their original snapshot. The corrected legacy offline reader is the source baseline for the amended offline package. Configured substitutions require a complete inventory plan.

First-time product assignment and standalone item links use the deployed audited Add-ons tools. The candidate treats an exact definition retry as a no-op and still rejects conflicting edits. This candidate carries no café recipe, price or live menu changes. Approve exact per-serve recipes and store scope separately. Before enabling an option in a shared menu, verify the customer menu and inventory path understands the rule or limit the option to the qualified Staff surfaces.

The Staff recovery and Add-ons retry corrections can be released independently of the recipe Functions. The five inventory packages are a coordinated candidate and need a separate qualification and release decision. Once a recipe is active, deactivation and signed journal reconciliation precede any rollback to an older reader.
