# Beverage owner and head barista approval

## Verified inputs

The read-only catalog snapshot recorded Iced Cappuccino at ₹250, GST rate 5%, and an empty BOM. Hot Cappuccino is recorded at ₹225 with 36 mL Double Ristretto Espresso Component, 150 mL Steamed Milk 180ml, one 8 oz paper cup and one lid. These hot recipe rows and the SOP notes are references only. They do not approve an iced recipe. The SOP notes 38 g extraction reference, 100 mL cold milk and 50 mL foam, but approved stock keys, units, yields and measured iced portions are missing. Temperature, ice, serving size and packaging applicability need recipe-card confirmation.

The current beverage group has 12 options. Almond Milk ₹60, Oat Milk ₹50, Soy Milk ₹50, Cold Foam ₹75, Milk on Side ₹50, Hazelnut Flavour ₹75, Caramel Flavour ₹75, Smoked Jaggery Flavour ₹75, Vanilla Flavour ₹75, Honey & Cinnamon ₹75, Vanilla Ice Cream (2 Scoops) ₹140 and Mocha ₹75. Current option prices do not approve assignment to beverages or standalone sale.

## Store scope decisions

| Store | Beverage configuration | Modifiers | Standalone products | Approval |
|---|---|---|---|---|
| Golden I | Pending | Pending | Pending | Owner and head barista approval required |
| Noida Sector 29 | Pending | Pending | Pending | Owner and head barista approval required |
| Uday Park | Pending | Pending | Pending | Owner and head barista approval required |
| The Tasting Room by Coffee Bond | Pending, confirm current product and inventory records | Pending | Pending | Owner and head barista approval required |
| Noida Sector 51 | Excluded while closed | Excluded | Excluded | No activation |

The bounded production projection found four active POS store records, including Sector 51, and did not include a Tasting Room record. Confirm the Tasting Room’s canonical store and product/inventory records before assigning anything there.

## Decisions required

- Measured base recipes for each beverage, including serving size, coffee dose, extraction, milk type and quantity, other ingredients, ice, temperature, preparation method and packaging.
- For each eligible beverage, milk treatment, foam profile and quantity, and whether foam is retained, omitted or replaced.
- Modifier assortment, eligible beverages, exact stores, price treatment and measured inventory consumption.
- Store scope for each recipe and modifier.
- Standalone product identity, serving size, existing or new SKU, price, GST treatment, serving BOM, ingredient quantities, Barista routing and store availability.

The live preview requires an active inventory mapping and measured quantity. The local isolated effective BOM fixture passed. No value in this document approves or activates configuration. The full owner question list remains in [APPROVAL-SHEET.csv](APPROVAL-SHEET.csv).
