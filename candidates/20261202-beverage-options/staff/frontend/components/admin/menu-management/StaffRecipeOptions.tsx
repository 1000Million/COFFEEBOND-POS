import { useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useAuth } from '../../../contexts/AuthContext';
import type { AddOnGroup, FinishedGood } from '../../../types/menu-management';
import { saveStaffRecipeOption } from '../../../lib/saveStaffRecipeOptions';
import { foamInstruction, previewStaffRecipe, recipeRow, recipeRowKey,
  type FoamTreatment, type RecipeSubstitution, type ReplacementInput } from '../../../lib/staffRecipeOptions';

type Ingredient = { code: string; name: string; uom: string };
type StoreChoice = { id: string; name: string };
type Dose = { ingredient: string; amount: string; usage: 'MILK' | 'FOAM' };
const field = 'block min-h-11 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm';
const button = 'min-h-11 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-bold disabled:opacity-50';
const newDose = (): Dose => ({ ingredient: '', amount: '', usage: 'MILK' });

export default function StaffRecipeOptions({ product, onClose, onSaved }: {
  product: FinishedGood; onClose: () => void; onSaved: () => void;
}) {
  const { staffProfile } = useAuth();
  const [groups, setGroups] = useState<AddOnGroup[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [stores, setStores] = useState<StoreChoice[]>([]);
  const [groupId, setGroup] = useState('');
  const [optionId, setOption] = useState('');
  const [storeIds, setStoresForOption] = useState<string[]>([]);
  const [mode, setMode] = useState<'ADD' | 'REPLACE'>('ADD');
  const [treatment, setTreatment] = useState<FoamTreatment | ''>('');
  const [milk, setMilk] = useState<string[]>([]);
  const [foam, setFoam] = useState<string[]>([]);
  const [doses, setDoses] = useState<Dose[]>([newDose()]);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [remove, setRemove] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (staffProfile?.role !== 'ADMIN' || staffProfile.isActive !== true) return;
    Promise.all(['addOnGroups', 'rawIngredients', 'stores'].map(name => getDocs(collection(db, name))))
      .then(([g, i, s]) => {
        if (!active) return;
        const groupMap = g.docs.map(d => ({ ...d.data(), id: d.id }) as AddOnGroup);
        const savedKeys = new Set((product.staffAddOnAssignments || []).map(entry => entry.groupId));
        setGroups(groupMap.filter(item => savedKeys.has(item.id || '') || (item.isActive && !item.isRequired
          && (item.minimumSelections || 0) === 0 && item.purpose !== 'COMPOSITE_CHOICE' && item.selectionMode !== 'EXACT_DISTINCT')));
        setIngredients(i.docs.flatMap(d => {
          const value = d.data();
          return value.isActive === true && d.id === value.code && value.usageUOM
            ? [{ code: d.id, name: value.name || d.id, uom: String(value.usageUOM).toUpperCase() }] : [];
        }).sort((a, b) => a.name.localeCompare(b.name)));
        setStores(s.docs.flatMap(d => {
          const value = d.data();
          return value.isActive === true && value.posEnabled !== false && product.availableStoreIds?.includes(d.id)
            ? [{ id: d.id, name: value.name || d.id }] : [];
        }));
      }).catch(() => active && setError('Could not load the current menu and inventory configuration.'));
    return () => { active = false; };
  }, [product, staffProfile?.role, staffProfile?.isActive]);

  function selectOption(group: string, option: string) {
    setGroup(group);
    setOption(option);
    const existing = product.staffAddOnAssignments?.find(value => value.groupId === group && value.optionId === option);
    const rule = product.recipeSubstitutions?.find(value => value.groupId === group && value.optionId === option);
    const foamKeys = rule?.foamRows.map(recipeRowKey) || [];
    setStoresForOption(existing?.storeIds || []);
    setMode(rule ? 'REPLACE' : 'ADD');
    setTreatment(rule?.foamTreatment || '');
    setFoam(foamKeys);
    setMilk(rule?.remove.map(recipeRowKey).filter(key => !foamKeys.includes(key)) || []);
    setDoses(rule?.add.map(row => ({ ingredient: row.componentCode, amount: String(row.quantity), usage: row.usage })) || [newDose()]);
    setRemove(false);
    setReviewed(false);
    setError('');
  }

  function build() {
    if (!groupId || !optionId) throw Error('Select an add-on group and option.');
    const assignment = { groupId, optionId, storeIds, inventoryTreatment: mode === 'REPLACE' ? 'REPLACEMENT' as const : 'ADDITIVE' as const };
    const group = groups.find(value => value.id === groupId);
    if (remove) return { assignment, group };
    let replacement: RecipeSubstitution | undefined;
    if (mode === 'REPLACE') {
      if (!treatment) throw Error('Select a foam treatment.');
      const foamRows = (product.bom || []).filter(row => foam.includes(recipeRowKey(row))).map(recipeRow);
      const removeRows = (product.bom || []).filter(row => milk.includes(recipeRowKey(row))
        || (treatment !== 'RETAIN' && foam.includes(recipeRowKey(row)))).map(recipeRow);
      const add = doses.map((dose): ReplacementInput => {
        const item = ingredients.find(value => value.code === dose.ingredient);
        if (!item) throw Error('Select an active inventory ingredient for each dose.');
        return { componentType: 'RAW_INGREDIENT', componentCode: item.code, componentName: item.name,
          quantity: Number(dose.amount), uom: item.uom, usage: dose.usage };
      });
      replacement = { ...assignment, foamTreatment: treatment, foamRows, remove: removeRows, add };
    }
    const preview = previewStaffRecipe(product, assignment, group, replacement);
    return { assignment, group, replacement, preview };
  }

  const saved = product.staffAddOnAssignments?.some(a => a.groupId === groupId && a.optionId === optionId);
  const draft = reviewed ? build() : null;
  if (staffProfile?.role !== 'ADMIN' || staffProfile.isActive !== true) return null;
  const toggle = (current: string[], key: string) => current.includes(key) ? current.filter(value => value !== key) : [...current, key];
  const changeDose = (index: number, patch: Partial<Dose>) => setDoses(current => current.map((dose, i) => i === index ? { ...dose, ...patch } : dose));
  const selectedGroup = groups.find(value => value.id === groupId);

  const review = () => {
    try { build(); setReviewed(true); setError(''); }
    catch (error) { setError(error instanceof Error ? error.message : 'The option could not be reviewed.'); }
  };
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const { assignment, group, replacement } = build();
      await saveStaffRecipeOption(db, { reviewedProduct: product, reviewedGroup: group, assignment, replacement,
        remove, reason, actor: { uid: staffProfile.uid, name: staffProfile.name || 'Admin' } });
      onSaved();
    } catch (error) { setError(error instanceof Error ? error.message : 'The option could not be saved.'); }
    finally { setBusy(false); }
  };

  return <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
    <section role="dialog" aria-modal="true" aria-labelledby="staff-recipe-heading" className="max-h-[95dvh] w-full max-w-2xl overflow-auto rounded-t-2xl bg-white p-4 sm:rounded-2xl sm:p-6">
      <header className="flex items-start justify-between gap-3">
        <div><h2 id="staff-recipe-heading" className="text-xl font-black">Staff beverage options</h2>
          <p className="text-sm text-neutral-600">{product.displayName || product.name} · {product.code}</p></div>
        <button type="button" onClick={onClose} className={button} disabled={busy}>Close</button>
      </header>
      <p className="my-3 text-sm text-neutral-600">Edit the base BOM in Finished Goods. Staff options appear at the selected stores. Review the measured recipe before saving.</p>
      <fieldset disabled={reviewed || busy} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Add-on group<select className={field} value={groupId} onChange={e => selectOption(e.target.value, '')}>
            <option value="">Choose a group</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select></label>
          <label>Modifier<select className={field} value={optionId} onChange={e => selectOption(groupId, e.target.value)}>
            <option value="">Choose a modifier</option>{selectedGroup?.options.filter(option => option.isActive ||
              product.staffAddOnAssignments?.some(a => a.groupId === groupId && a.optionId === option.id))
              .map(option => <option key={option.id} value={option.id}>{option.name} · ₹{option.price}</option>)}
          </select></label>
        </div>
        {saved && <label className="flex gap-2"><input type="checkbox" checked={remove} onChange={e => setRemove(e.target.checked)} /> Remove this Staff option</label>}
        {!remove && <>
          <fieldset><legend className="font-bold">Available at</legend>
            <div className="grid gap-2 sm:grid-cols-2">{stores.map(store => <label key={store.id} className="flex min-h-9 items-center gap-2">
              <input type="checkbox" checked={storeIds.includes(store.id)} onChange={() => setStoresForOption(toggle(storeIds, store.id))} />{store.name}
            </label>)}</div>
          </fieldset>
          <label>Stock treatment<select className={field} value={mode} onChange={e => setMode(e.target.value === 'REPLACE' ? 'REPLACE' : 'ADD')}>
            <option value="ADD">Add the modifier’s inventory dose</option><option value="REPLACE">Replace milk and review foam</option>
          </select></label>
          {mode === 'REPLACE' && <>
            <fieldset className="rounded-lg border p-3"><legend className="font-bold">Base BOM rows</legend>
              {(product.bom || []).filter(row => ['RAW_INGREDIENT','PREP_ITEM'].includes(row.componentType)).map((row, index) => {
                const key = recipeRowKey(row);
                return <div key={index} className="flex flex-col flex-wrap gap-x-4 border-b py-2 sm:flex-row">
                  <span className="text-sm">{row.componentName || row.componentCode} · {row.quantity} {row.uom}</span>
                  <label className="text-sm"><input type="checkbox" checked={milk.includes(key)} disabled={foam.includes(key)}
                    onChange={() => setMilk(toggle(milk,key))} /> Remove liquid milk</label>
                  <label className="text-sm"><input type="checkbox" checked={foam.includes(key)} disabled={milk.includes(key)}
                    onChange={() => setFoam(toggle(foam,key))} /> Dairy foam</label>
                </div>;
              })}
              {!product.bom?.length && <p className="text-sm text-neutral-600">Save the approved base BOM first.</p>}
            </fieldset>
            <label>Foam treatment<select className={field} value={treatment} onChange={e => setTreatment(e.target.value as FoamTreatment)}>
              <option value="">Choose explicitly</option><option value="RETAIN">Retain dairy foam</option><option value="OMIT">Omit dairy foam</option><option value="REPLACE">Replace dairy foam</option>
            </select></label>
            <fieldset className="space-y-2"><legend className="font-bold">Approved raw-stock doses per drink</legend>
              {doses.map((dose, index) => <div key={index} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-4">
                <label className="sm:col-span-2">Ingredient {index + 1}<select className={field} value={dose.ingredient} onChange={e => changeDose(index, { ingredient: e.target.value })}>
                  <option value="">Choose ingredient</option>{ingredients.map(item => <option key={item.code} value={item.code}>{item.name} · {item.uom}</option>)}
                </select></label>
                <label>Quantity<input className={field} type="number" min="0" step="any" value={dose.amount} onChange={e => changeDose(index, { amount: e.target.value })} /></label>
                <label>Used for<select className={field} value={dose.usage} onChange={e => changeDose(index, { usage: e.target.value === 'FOAM' ? 'FOAM' : 'MILK' })}>
                  <option value="MILK">Liquid milk</option><option value="FOAM">Replacement foam</option></select></label>
                {doses.length > 1 && <button type="button" className={button} onClick={() => setDoses(doses.filter((_, i) => i !== index))}>Remove dose {index + 1}</button>}
              </div>)}
              <button type="button" className={button} onClick={() => setDoses([...doses, newDose()])}>Add dose</button>
            </fieldset>
          </>}
        </>}
      </fieldset>
      {renderRecipePreview(draft, remove)}
      <label className="my-3 block">Approval reference or change reason<input className={field} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></label>
      {error && <p role="alert" className="my-2 text-sm font-semibold text-red-800">{error}</p>}
      <footer className="flex flex-wrap justify-end gap-2">
        {reviewed ? <>
          <button type="button" className={button} onClick={() => setReviewed(false)} disabled={busy}>Edit</button>
          <button type="button" className={button+' bg-[#4a3026] text-white'} onClick={() => void save()} disabled={busy || !reason.trim()}>Confirm Staff option</button>
        </> : <button type="button" className={button+' bg-[#4a3026] text-white'} onClick={review}>Preview consumption</button>}
      </footer>
    </section>
  </div>;
}

function renderRecipePreview(draft: { preview?: ReturnType<typeof previewStaffRecipe>; replacement?: RecipeSubstitution } | null, remove: boolean) {
  if (!draft) return null;
  if (remove) return <p className="my-2 rounded-lg bg-stone-100 p-3">Remove the Staff-only assignment and its recipe rule.</p>;
  const preview = draft.preview!;
  return <div className="my-2 space-y-2 rounded-lg bg-stone-100 p-3 text-sm" aria-label="Effective consumption">
    <p className="font-bold">Effective consumption per drink · {preview.option.name} +₹{preview.option.price}</p>
    {draft.replacement && <p>{foamInstruction(draft.replacement.foamTreatment)}</p>}
    <ul className="list-disc pl-5">{preview.bom.map((row, index) =>
      <li key={index}>{row.componentName || row.componentCode} · {row.quantity} {row.uom}</li>)}
      {preview.added.map(item => <li key={item}>{item}</li>)}</ul>
  </div>;
}
