'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { effectiveRecipe, withEffectiveRecipe } = require('./backend/authorizePosAddOns/recipeSubstitution.cjs');

const raw = (componentCode, quantity) => ({ componentType: 'RAW_INGREDIENT', componentCode, uom: 'ML', quantity });
const dairy = raw('FIXTURE_DAIRY', 100);
const foam = { ...raw('FIXTURE_DAIRY_FOAM', 50), componentType: 'PREP_ITEM' };
const espresso = raw('FIXTURE_ESPRESSO', 38);
const oat = raw('FIXTURE_OAT', 135);
const store = 'FIXTURE_STORE';
const choice = optionId => ({ groupId: 'FIXTURE_OPTIONS', optionId, quantity: 1 });
const oatChoice = choice('OAT');
const almondChoice = choice('ALMOND');
const product = {
  itemType: 'MADE_TO_ORDER',
  productionMode: 'MADE_TO_ORDER',
  bom: [espresso, dairy, foam],
  recipeSubstitutions: [
    { groupId: oatChoice.groupId, optionId: oatChoice.optionId, storeIds: [store], remove: [dairy, foam], add: [oat] },
    { groupId: almondChoice.groupId, optionId: almondChoice.optionId, storeIds: [store], remove: [dairy], add: [raw('FIXTURE_ALMOND', 120)] },
  ],
};

test('one substitution replaces exact liquid and prep-foam rows', () => {
  const resolved = effectiveRecipe(product, [oatChoice, choice('EXTRA_FOAM')], store);
  assert.deepEqual(resolved.map(row => [row.componentCode, row.quantity]), [['FIXTURE_ESPRESSO', 38], ['FIXTURE_OAT', 135]]);
  assert.equal(withEffectiveRecipe(product, resolved).requiresCompleteBom, true);
  assert.deepEqual(product.bom, [espresso, dairy, foam]);
});

test('the recipe may explicitly retain foam, and ordinary and standalone products keep their BOM', () => {
  assert(effectiveRecipe(product, [almondChoice], store).includes(foam));
  for (const p of [product, { bom: [oat] }]) {
    assert.equal(effectiveRecipe(p, [choice('EXTRA_FOAM')], store), undefined);
    assert.equal(withEffectiveRecipe(p, undefined), p);
  }
});

test('conflicting, out-of-store, double-mapped and stale recipes fail closed', () => {
  const cases = [
    [product, [oatChoice, almondChoice], store],
    [product, [{ ...oatChoice, quantity: 2 }], store],
    [product, [{ ...oatChoice, inventoryTrackingStatus: 'CONFIGURED' }], store],
    [product, [oatChoice], 'OTHER_STORE'],
    [{ ...product, bom: [espresso, raw(dairy.componentCode, 105), foam] }, [oatChoice], store],
    [{ ...product, bom: [espresso, dairy, dairy, foam] }, [oatChoice], store],
    [{ ...product, bom: [] }, [oatChoice], store],
  ];
  for (const args of cases) assert.throws(() => effectiveRecipe(...args), /reviewed product recipe/);
});
