import React, { useEffect, useState } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { posExcludesAddOns } from '../../../lib/addOnProductEligibility';
import { db } from '../../../lib/firebase';
import { assignmentError, assignmentMatches, canAssignGroup, currentAssignment, saveProductAssignments,
  type AssignmentFields, type AssignmentMode } from '../../../lib/productAddOnAssignments';
import type { AddOnGroup, FinishedGood } from '../../../types/menu-management';

const filters = ['All products', 'Unassigned', 'Fully enabled', 'Partially enabled', 'No options'] as const;
const inputClass = 'min-h-11 rounded-xl border border-neutral-300 bg-white px-3 text-sm text-neutral-900';
const smallButton = 'min-h-10 rounded-lg border border-neutral-300 px-3 text-sm font-bold disabled:opacity-50';
type Props = {
  group: AddOnGroup;
  groups: AddOnGroup[];
  products: FinishedGood[];
  onDirtyChange: (dirty: boolean) => void;
  onProductsSaved: (updates: Record<string, AssignmentFields>) => void;
};
type Review = { group: AddOnGroup; mode: AssignmentMode; ids: string[]; products: FinishedGood[]; reason: string };

function optionNames(group: AddOnGroup | undefined, ids: string[]) {
  return ids.map(id => group?.options.find(option => option.id === id)?.name || id).join(', ') || 'No options';
}

export default function ProductAddOnControls({ group, groups, products, onDirtyChange, onProductsSaved }: Props) {
  const { staffProfile, firebaseUser } = useAuth();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<typeof filters[number]>('All products');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mode, setMode] = useState<AssignmentMode>('ASSIGN');
  const [draft, setDraft] = useState<string[] | null>(null);
  const [reason, setReason] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const groupId = group.id!;
  const activeOptions = (group.options || []).filter(o => o.isActive === true).sort((a, b) => a.sortOrder - b.sortOrder);
  const eligible = products.filter(p => p.id && p.isActive === true && p.isSellable === true &&
    (mode === 'ASSIGN' ? canAssignGroup(p, group) :
      !p.composite?.choiceGroupIds?.includes(groupId) &&
      (p.addOnGroupIds?.includes(groupId) || Object.hasOwn(p.addOnOptionIdsByGroup || {}, groupId))));
  const selected = eligible.filter(p => selectedIds.includes(p.id!));
  const selectedOptions = draft ?? activeOptions.filter(o => selected.length > 0 && selected.every(p =>
    p.addOnGroupIds?.includes(groupId) && p.addOnOptionIdsByGroup?.[groupId]?.includes(o.id))).map(o => o.id);
  const needle = search.trim().toLowerCase();
  const matches = eligible.filter(p => {
    const current = currentAssignment(p, groupId);
    const count = activeOptions.filter(o => current.optionIds.includes(o.id)).length;
    const status = !current.occurrences ? 'Unassigned' : !count ? 'No options' :
      count === activeOptions.length ? 'Fully enabled' : 'Partially enabled';
    return (filter === 'All products' || filter === status) &&
      [p.name, p.displayName, p.code].some(value => value?.toLowerCase().includes(needle));
  }).sort((a, b) => (a.displayName || a.name || a.code).localeCompare(b.displayName || b.name || b.code));
  const excludedMatches = mode === 'ASSIGN' && needle ? products.filter(p => p.isActive === true && p.isSellable === true &&
    !canAssignGroup(p, group) && [p.name,p.displayName,p.code].some(value => value?.toLowerCase().includes(needle))) : [];
  const dirty = !!selected.length && (!!draft || !!reason.trim() || mode === 'REMOVE');
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function resetSelection() {
    setDraft(null); setSelectedIds([]); setReason(''); setReview(null); setError('');
  }

  function changeMode(next: AssignmentMode) {
    if (mode === next || (dirty && !window.confirm('Discard unsaved assignment changes?'))) return;
    resetSelection(); setMode(next); setFilter('All products'); setNotice('');
  }

  function select(ids: string[]) {
    setSelectedIds(ids); setError(''); setNotice('');
    if (!ids.length) setDraft(null);
  }

  function prepareReview() {
    setError(''); setNotice('');
    if (!selected.length) return setError('Select one or more products.');
    if (!reason.trim()) return setError('Enter a reason for this change.');
    if (mode === 'ASSIGN') {
      const problem = assignmentError(group, selectedOptions);
      if (problem) return setError(problem);
    }
    const changed = selected.filter(p => !assignmentMatches(currentAssignment(p, groupId), mode, selectedOptions));
    if (!changed.length) return setError('These products already have the selected assignment.');
    if (changed.length > 250) return setError('Select up to 250 changed products per save.');
    setReview({ group, mode, ids: [...selectedOptions], products: changed, reason: reason.trim() });
  }

  async function confirm() {
    if (!review || !firebaseUser || staffProfile?.role !== 'ADMIN' || saving) return;
    setSaving(true); setError('');
    try {
      const changes = await saveProductAssignments(db, review.group, review.mode, review.ids, review.products, review.reason,
        { uid: firebaseUser.uid, name: staffProfile.displayName || staffProfile.name || firebaseUser.email || 'Admin' });
      onProductsSaved(changes);
      resetSelection();
      setNotice(`Saved ${group.name} assignments for ${review.products.length} product${review.products.length === 1 ? '' : 's'}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the assignments. Review them and try again.');
    } finally { setSaving(false); }
  }

  return <section aria-label="Product Add-on Controls" className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 text-neutral-900 shadow-sm">
    <h3 className="text-lg font-black">Product Add-on Controls</h3>
    <fieldset disabled={!!review || saving} className="min-w-0 space-y-4">
      <div className="flex flex-wrap gap-2">
        {(['ASSIGN','REMOVE'] as const).map(value => <button key={value} type="button" aria-pressed={mode === value}
          className={smallButton + (mode === value ? ' bg-neutral-800 text-white' : '')} onClick={() => changeMode(value)}>
          {value === 'ASSIGN' ? 'Assign group and options' : 'Remove group'}
        </button>)}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input className={inputClass} type="search" aria-label="Search product name or code" placeholder="Search product name or code"
          value={search} onChange={e => setSearch(e.target.value)} />
        <select className={inputClass} aria-label="Filter assignments" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
          {filters.map(v => <option key={v}>{v}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={smallButton} onClick={() => select([...new Set([...selectedIds,...matches.map(p => p.id!)])])}>Select all matches</button>
        <button type="button" className={smallButton} onClick={() => select([])}>Clear selection</button>
        <span className="text-sm">{selected.length} selected · {matches.length} matches</span>
      </div>
      <div className="max-h-64 divide-y overflow-y-auto rounded-xl border border-neutral-200">
        {matches.map(p => {
          const name = p.displayName || p.name || p.code;
          return <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
            <input type="checkbox" aria-label={`Select ${name} (${p.code})`} checked={selectedIds.includes(p.id!)}
              onChange={e => select(e.target.checked ? [...selectedIds,p.id!] : selectedIds.filter(id => id !== p.id))} />
            <span className="min-w-0 break-words text-sm"><strong>{name}</strong> ({p.code})
              <span className="block text-neutral-600">{p.addOnGroupIds?.includes(groupId) ? optionNames(group,p.addOnOptionIdsByGroup?.[groupId] || []) : 'Unassigned'}</span>
            </span>
          </label>;
        })}
        {excludedMatches.map(p => <p key={p.id} className="px-3 py-2 text-sm text-neutral-600">
          <strong>{p.name}</strong> ({p.code}) · {posExcludesAddOns(p) ? 'Checkout excludes extras on this product.' : 'Group conflicts with the product’s component definition.'}
        </p>)}
        {!matches.length && <p className="p-3 text-sm">No eligible products match this view.</p>}
      </div>
      {selected.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-bold">Current assignments for selected products</summary>
        {selected.map(p => <div key={p.id} className="mt-2"><strong>{p.name} ({p.code})</strong>
          {(p.addOnGroupIds || []).map(id => {
            const existing = groups.find(g => g.id === id);
            return <p key={id}>{existing?.name || id} — {optionNames(existing,p.addOnOptionIdsByGroup?.[id] || [])}</p>;
          })}
          {!p.addOnGroupIds?.length && <p>Unassigned</p>}
        </div>)}
      </details>}
      {mode === 'ASSIGN' && selected.length > 0 && <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2"><strong className="text-sm">Permitted {group.name} options</strong>
          <button type="button" className={smallButton} onClick={() => setDraft(activeOptions.map(o => o.id))}>Select all options</button>
          <button type="button" className={smallButton} onClick={() => setDraft([])}>Clear all options</button>
        </div>
        {selected.length > 1 && <p className="text-sm">Saving applies these options to every selected product. Review each change before confirming.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {activeOptions.map(o => <label key={o.id} className="flex min-h-11 items-center gap-2 rounded-xl border p-3 text-sm">
            <input type="checkbox" aria-label={`Permit ${o.name}`} checked={selectedOptions.includes(o.id)}
              onChange={e => setDraft(e.target.checked ? [...selectedOptions,o.id] : selectedOptions.filter(id => id !== o.id))} />
            {o.name} · ₹{Number(o.price || 0).toFixed(2)}
          </label>)}
          {!activeOptions.length && <p className="text-sm">Save an active option before assigning this group.</p>}
        </div>
      </div>}
      <label className="block text-sm font-bold">Reason for change
        <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={300} className={inputClass+' mt-1 block w-full py-2'} />
      </label>
      <button type="button" className={smallButton} onClick={prepareReview} disabled={!selected.length}>Review changes</button>
    </fieldset>
    {review && <div role="region" aria-label="Review product assignments" className="space-y-3 rounded-xl bg-[#fbf8f3] p-3">
      <h4 className="font-bold">Review {review.products.length} assignment change{review.products.length === 1 ? '' : 's'}</h4>
      <p className="text-sm">{group.name} · {review.reason}</p>
      {review.products.map(p => <div key={p.id} className="border-t pt-2 text-sm"><strong>{p.name} ({p.code})</strong>
        <p>Before · {p.addOnGroupIds?.includes(groupId) ? optionNames(group,p.addOnOptionIdsByGroup?.[groupId] || []) : 'Unassigned'}</p>
        <p>After · {mode === 'REMOVE' ? 'Unassigned' : optionNames(group,review.ids)}</p>
      </div>)}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={smallButton} disabled={saving} onClick={() => setReview(null)}>Back to editing</button>
        <button type="button" className={smallButton+' bg-[#5c4033] text-white'} disabled={saving} onClick={confirm}>{saving ? 'Saving…' : 'Confirm assignment'}</button>
      </div>
    </div>}
    {error && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-700">{error}</div>}
    {notice && <div role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800">{notice}</div>}
  </section>;
}
