import React, { useCallback, useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { db } from '../../../lib/firebase';
import { definitionVersion, eligibleStandalone, emptyGroup, emptyOption, inventoryChoice, type InventoryChoice } from '../../../lib/addOnDefinitions';
import { saveAddOnDefinition } from '../../../lib/saveAddOnDefinition';
import type { PosMenuCategoryDefinition } from '../../../lib/posMenuNavigation';
import type { AddOnGroup, AddOnOption, FinishedGood } from '../../../types/menu-management';
import FinishedGoodModal from './FinishedGoodModal';
import ProductAddOnControls from './ProductAddOnControls';

const field='mt-1 block min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm font-normal';
const button='min-h-11 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-bold disabled:opacity-50';
const num=(value:string)=>value==='' ? NaN : Number(value);
const display=(value:number | undefined)=>Number.isFinite(value) ? value : '';
type Shop={id:string;name:string};
type Props={posMenuCategories:PosMenuCategoryDefinition[]};

export default function AddOnsTab({posMenuCategories}:Props) {
  const {staffProfile,firebaseUser}=useAuth();
  const isAdmin=!!firebaseUser && staffProfile?.role==='ADMIN' && staffProfile.isActive===true;
  const [groups,setGroups]=useState<AddOnGroup[]>([]);
  const [products,setProducts]=useState<FinishedGood[]>([]);
  const [catalog,setCatalog]=useState<InventoryChoice[]>([]);
  const [stores,setStores]=useState<Shop[]>([]);
  const [groupId,setGroupId]=useState('');
  const [draft,setDraft]=useState<AddOnGroup|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [productControlsDirty,setProductControlsDirty]=useState(false);
  const [newProductFor,setNewProductFor]=useState<number|null>(null);
  const [editingStandalone,setEditingStandalone]=useState<FinishedGood|null>(null);
  const [loadRevision,setLoadRevision]=useState(0);
  const original=groups.find(g=>g.id===groupId)||null;
  const dirty=!!draft && (!original || definitionVersion(draft)!==definitionVersion(original));
  const protectedGroup=draft?.purpose==='COMPOSITE_CHOICE' || draft?.selectionMode==='EXACT_DISTINCT';
  const standalone=products.filter(p=>eligibleStandalone(p,posMenuCategories));
  const updates=useCallback((changes:Record<string,Pick<FinishedGood,'addOnGroupIds'|'addOnOptionIdsByGroup'>>)=>{
    setProducts(current=>current.map(p=>changes[p.id || p.code]?{...p,...changes[p.id || p.code]}:p));
  },[]);

  useEffect(()=>{
    if (!isAdmin) return;
    let active=true;
    const load=async()=>{
      setLoading(true);setError('');
      try {
        const [gs,fg,raw,prep,shops]=await Promise.all(['addOnGroups','finishedGoods','rawIngredients','prepItems','stores'].map(key=>getDocs(collection(db,key))));
        if (!active) return;
        const loaded=gs.docs.map(s=>({...s.data(),id:s.id} as AddOnGroup)).sort((a,b)=>a.name.localeCompare(b.name));
        setGroups(loaded);setGroupId(loaded[0]?.id || '');setDraft(loaded[0]||null);
        setProducts(fg.docs.map(s=>({...s.data(),id:s.id} as FinishedGood)).sort((a,b)=>a.name.localeCompare(b.name)));
        setCatalog([...raw.docs.map(s=>inventoryChoice(s.id,s.data(),false)),...prep.docs.map(s=>inventoryChoice(s.id,s.data(),true))]
          .filter((c):c is InventoryChoice=>!!c).sort((a,b)=>a.name.localeCompare(b.name)));
        setStores(shops.docs.filter(s=>s.get('isActive')===true && s.get('posEnabled')!==false)
          .map(s=>({id:s.id,name:s.get('name')||s.id})).sort((a,b)=>a.name.localeCompare(b.name)));
      } catch { if(active) setError('Add-on configuration could not be loaded.'); }
      finally { if(active) setLoading(false); }
    };
    void load();return ()=>{active=false;};
  },[isAdmin,loadRevision]);

  useEffect(()=>{
    if (!dirty) return;
    const warn=(event:BeforeUnloadEvent)=>event.preventDefault();
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  const canDiscard=()=>!(dirty||productControlsDirty)||window.confirm('Discard unsaved add-on changes?');
  const choose=(group:AddOnGroup|null)=>{
    if (!canDiscard()) return;
    setGroupId(group?.id||'');setDraft(group || emptyGroup());setProductControlsDirty(false);setError('');setMessage('');
  };
  const edit=(patch:Partial<AddOnGroup>)=>{setDraft(current=>current && {...current,...patch});setMessage('');setError('');};
  const optionEdit=(index:number,patch:Partial<AddOnOption>)=>{
    if (draft) edit({options:draft.options.map((option,i)=>i===index?{...option,...patch}:option)});
  };
  const save=async()=>{
    if (!isAdmin || !staffProfile || !firebaseUser || !draft || saving) return;
    setSaving(true);setMessage('');setError('');
    try {
      if (!original && groups.some(g=>(g.code || g.id)?.toUpperCase()===draft.code?.trim().toUpperCase()))
        throw new Error('This group code already exists.');
      const saved=await saveAddOnDefinition(db,draft,original,catalog,products,posMenuCategories,{uid:firebaseUser.uid,name:staffProfile.displayName||staffProfile.name||staffProfile.email||'Admin'});
      setGroups(list=>[...list.filter(g=>g.id!==saved.id),saved].sort((a,b)=>a.name.localeCompare(b.name)));
      setGroupId(saved.id);setDraft(saved);setMessage(`${saved.name} saved. Refresh customer availability snapshots before public use.`);
    } catch(e){setError(e instanceof Error?e.message:'Add-on configuration could not be saved.');}
    finally{setSaving(false);}
  };

  if (!isAdmin) return <p className="p-4">An active Admin account is required to manage add-ons.</p>;
  if (loading) return <div className="p-4" role="status"><Loader2 className="animate-spin" aria-label="Loading add-ons"/></div>;
  return <section className="space-y-4 text-neutral-900">
    <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
      <label className="text-sm font-bold">Add-on group<select className={field} value={groupId} disabled={saving}
        onChange={e=>choose(groups.find(g=>g.id===e.target.value)||null)}>
        {!groupId && <option value="">New group</option>}{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
      </select></label>
      <button type="button" className={button} onClick={()=>choose(null)} disabled={saving}>New group</button>
    </div>
    {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-bold text-red-800">{error} <button type="button" className="underline" onClick={()=>{if(canDiscard()) {setDraft(null);setProductControlsDirty(false);setLoadRevision(n=>n+1);}}}>Reload add-ons</button></div>}
    {message && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm font-bold text-green-900">{message}</p>}
    {!draft && <p className="p-4">Create a group to start adding options.</p>}
    {draft && protectedGroup && <p className="rounded-lg bg-amber-50 p-3">This group has protected choice rules. Its option definitions and component references are read-only here.</p>}
    {draft && !protectedGroup && <fieldset className="space-y-4" disabled={saving || productControlsDirty}>
      <section className="grid gap-3 rounded-xl border bg-white p-4 text-sm font-bold sm:grid-cols-2 lg:grid-cols-3">
        <label>Group code<input className={field} value={draft.code || draft.id || ''} disabled={!!original} onChange={e=>edit({code:e.target.value.toUpperCase()})}/></label>
        <label>Group name<input className={field} value={draft.name} onChange={e=>edit({name:e.target.value})}/></label>
        <label>Description<input className={field} value={draft.description||''} onChange={e=>edit({description:e.target.value})}/></label>
        <label>Selection mode<select className={field} value={draft.selectionMode||'MULTIPLE'} onChange={e=>edit(e.target.value==='SINGLE'?{selectionMode:'SINGLE',minimumSelections:draft.minimumSelections?1:0,maximumSelections:1}:{selectionMode:'MULTIPLE'})}>
          <option value="SINGLE">Single</option><option value="MULTIPLE">Multiple</option></select></label>
        <label>Minimum selections<input className={field} type="number" min="0" value={display(draft.minimumSelections??0)} onChange={e=>edit({minimumSelections:num(e.target.value),isRequired:Number(e.target.value)>0})}/></label>
        <label>Maximum selections<input className={field} type="number" min="1" disabled={draft.selectionMode==='SINGLE'} value={draft.maximumSelections??''} placeholder="No limit" onChange={e=>edit({maximumSelections:e.target.value===''?null:Number(e.target.value)})}/></label>
        <label><input type="checkbox" checked={(draft.minimumSelections ?? 0)>0} onChange={e=>edit({isRequired:e.target.checked,minimumSelections:e.target.checked?Math.max(1,draft.minimumSelections||0):0})}/> Required</label>
        <label><input type="checkbox" checked={draft.isActive!==false} onChange={e=>edit({isActive:e.target.checked})}/> Group active</label>
      </section>
      {draft.options.map((o,i)=>{
        const savedOption=original?.options.some(source=>source.id===o.id);
        const inv=catalog.find(choice=>choice.type===o.inventoryItemType && choice.code===o.inventoryItemCode);
        const linked=products.find(p=>p.id===o.standaloneFinishedGoodId);
        return <fieldset key={i} className="rounded-xl border bg-white p-4 text-sm font-bold">
          <legend className="px-1">{o.name || 'New option'}</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label>Option code<input className={field} disabled={savedOption} value={o.code||o.id} onChange={e=>optionEdit(i,{code:e.target.value.toUpperCase()})}/></label>
            <label>Option name<input className={field} value={o.name} onChange={e=>optionEdit(i,{name:e.target.value})}/></label>
            <label>Modifier price<input className={field} type="number" min="0" step="0.01" value={display(o.price)} onChange={e=>optionEdit(i,{price:num(e.target.value)})}/></label>
            <label>Display order<input className={field} type="number" min="0" value={display(o.sortOrder??0)} onChange={e=>optionEdit(i,{sortOrder:num(e.target.value)})}/></label>
            <label>GST rate (%)<input className={field} type="number" min="0" max="100" step="any" value={o.taxRate??''} placeholder="Use existing GST setting" onChange={e=>optionEdit(i,{taxRate:e.target.value===''?undefined:num(e.target.value)})}/><small className="font-normal">Blank or zero uses the current POS GST setting.</small></label>
            <label>Inventory item<select className={field} value={inv?`${inv.type}/${inv.id}`:o.inventoryItemType?'unavailable':''} onChange={e=>{
              const choice=catalog.find(c=>`${c.type}/${c.id}`===e.target.value);
              optionEdit(i,{inventoryItemType:choice?.type,inventoryItemCode:choice?.code,consumptionUnit:choice?.unit,consumptionQuantity:choice?o.consumptionQuantity:undefined});
            }}><option value="">No ingredient consumption</option>
              {o.inventoryItemType && !inv && <option value="unavailable">Unavailable · {o.inventoryItemCode}</option>}
              {catalog.map(c=><option key={c.type+'/'+c.id} value={c.type+'/'+c.id}>{c.name} · {c.code} ({c.unit})</option>)}</select></label>
            {o.inventoryItemType && <label>Consumption quantity<input type="number" min="0" step="any" className={field} value={display(o.consumptionQuantity)} onChange={e=>optionEdit(i,{consumptionQuantity:num(e.target.value)})}/><small>Per extra, in {o.consumptionUnit}.</small></label>}
            <label className="self-center"><input type="checkbox" checked={o.isActive!==false} onChange={e=>optionEdit(i,{isActive:e.target.checked})}/> Option active</label>
            <label className="self-center"><input type="checkbox" checked={o.standaloneFinishedGoodId!==undefined} onChange={e=>optionEdit(i,{standaloneFinishedGoodId:e.target.checked?'':undefined})}/> Sell individually</label>
            {o.standaloneFinishedGoodId!==undefined && <>
              <label>Standalone Finished Good<select className={field} value={o.standaloneFinishedGoodId} onChange={e=>optionEdit(i,{standaloneFinishedGoodId:e.target.value})}>
                <option value="">Select an existing product</option>
                {!!o.standaloneFinishedGoodId && !standalone.some(p=>p.id===o.standaloneFinishedGoodId) && <option value={o.standaloneFinishedGoodId}>Unavailable · {o.standaloneFinishedGoodId}</option>}
                {standalone.map(p=><option key={p.id} value={p.id}>{p.displayName || p.name} · {p.code} · ₹{p.salePrice}</option>)}</select></label>
              <button type="button" className={button+' self-end'} onClick={()=>setNewProductFor(i)}>Create Finished Good</button>
              {linked && <div className="space-y-2 rounded-lg bg-neutral-50 p-3 font-normal sm:col-span-2">
                <p>Standalone price ₹{linked.salePrice} · {linked.posCategoryName || linked.categoryName || linked.posCategoryCode}
                  {' · '}{linked.prepStation}{linked.isAvailable===false?' · Currently unavailable':''}
                  {' · '}{linked.taxRate > 0 ? `GST ${linked.taxRate}% subject to store treatment` : 'Uses applicable GST fallback'}</p>
                <p>{linked.availableStoreIds?.map(id=>stores.find(store=>store.id===id)?.name || id).join(', ')}</p>
                <p className="font-semibold">Inventory per standalone serving</p>
                {linked.bom?.length ? <ul className="list-disc pl-5">{linked.bom.map((row,index) =>
                  <li key={index}>{row.componentName || row.componentCode} · {row.quantity} {row.uom}</li>)}</ul>
                  : <p>{linked.itemType === 'DIRECT_STOCK' ? 'One finished-good unit under the current stock configuration.' : 'This item has an empty BOM.'}</p>}
                <button type="button" className={button} onClick={()=>setEditingStandalone(linked)}>Edit linked Finished Good</button>
              </div>}
            </>}
            {!savedOption && <button type="button" className={button+' self-end'} onClick={()=>edit({options:draft.options.filter((_,index)=>index!==i)})}>Discard new option</button>}
          </div>
        </fieldset>;
      })}
      <div className="flex flex-wrap gap-3"><button type="button" className={button} onClick={()=>edit({options:[...draft.options,emptyOption(draft.options.length+1)]})}>Add option</button>
        <button type="button" className="min-h-11 rounded-lg bg-[#5c4033] px-4 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={!dirty || saving} onClick={save}>{saving?'Saving…':'Save add-ons'}</button>
        {dirty && original && <button type="button" className={button} onClick={()=>choose(original)}>Discard changes</button>}</div>
    </fieldset>}
    {original && !dirty && <ProductAddOnControls key={original.id} group={original} groups={groups} products={products}
      onDirtyChange={setProductControlsDirty} onProductsSaved={updates}/>}
    {editingStandalone && <FinishedGoodModal isOpen item={editingStandalone} posMenuCategories={posMenuCategories}
      onClose={()=>setEditingStandalone(null)} onUpdated={product=>setProducts(list=>list.map(current=>current.id===product.id?product:current))}/>}
    {draft && newProductFor!==null && <FinishedGoodModal isOpen item={null} posMenuCategories={posMenuCategories}
      standaloneName={draft.options[newProductFor].name} standaloneStores={stores} onClose={()=>setNewProductFor(null)}
      onCreated={product=>{setProducts(list=>[...list,product]);optionEdit(newProductFor,{standaloneFinishedGoodId:product.id});}}/>}
  </section>;
}
