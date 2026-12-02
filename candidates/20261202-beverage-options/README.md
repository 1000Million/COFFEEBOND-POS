# Staff beverage options release candidate

This candidate starts from live Staff `d2c2bf3a19989095` and the independently verified Function packages recorded in the [release manifest](manifest.json).

## Admin and cashier workflow

Open **Menu Management → Sellable Items → Staff options**. Select an existing optional group and modifier, choose stores and choose additive or replacement treatment. Set the exact base BOM in the existing Finished Goods editor. The replacement editor selects the existing liquid and foam rows and approved raw usage units. It requires an explicit decision to retain, omit or replace dairy foam. Preview the effective BOM, then confirm with the approval reference or change reason. The audited transaction rechecks the original recipe, group, raw masters and stores. Reapplying the same assignment is a no-op.

Use **Menu Management → Add-ons → Sell individually** to link or create a standalone Finished Good. Its own editor controls price, description, serving BOM, applicable stores, GST and station. The link preview shows separate serving inventory and pricing. The POS sells the product itself. A linked modifier on a parent never creates a second sale line.

At the POS, a configured milk replacement can be selected once. Switching alternatives retains compatible flavours and additive options. The foam instruction appears in the picker and on the saved line and KOT.

## Source and activation

Run with Node 22.

```sh
node candidates/20261202-beverage-options/materialize.mjs /path/to/new-beverage-candidate
npm ci --prefix /path/to/new-beverage-candidate/staff
npm --prefix /path/to/new-beverage-candidate/staff run lint
cd /path/to/new-beverage-candidate
node tools/build-general-staff.mjs candidate
```

The materializer validates all changed members and copies inputs to a new directory. Functions stay independently versioned. The release adds inventory handling to eight Function packages, including three capture finalizers. Payment state, signed journal inputs and public customer assignment contracts are preserved.

Staff-only assignments are outside the public catalog and the public checkout's allowed options. The normal shared assignment editor prevents promoting a Staff-only option. Recipe replacements support approved raw-stock doses, including a measured raw dose for replacement foam. A base prep row can be removed or retained as approved.

Deploy software with all proposed recipe data inactive. Apply approved records only after the relevant clients and backend are verified. When rolling back an activated recipe, first withdraw the option from new sales and retain the compatible readers until original references and signed leases have been reconciled. Recipe, price, serving and store decisions need separate approval.
