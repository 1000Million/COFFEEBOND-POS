import { doc, onSnapshot, type Firestore } from 'firebase/firestore';

// Watch only the products/groups in this reviewed cart and the existing GST fallback documents.
// Coalesce initial snapshots and discard superseded reads, including reads completing after a store switch.
export function watchGuestBillSources(db: Firestore, paths: string[],
  reload: (stillCurrent: () => boolean) => Promise<boolean>, onState: (state: 'loading' | 'ready' | 'error') => void) {
  let active = true;
  let version = 0;
  let timer: ReturnType<typeof setTimeout>;
  const seen = new Set<string>();
  const failed = new Set<string>();
  const schedule = () => {
    const change = ++version;
    clearTimeout(timer);
    onState(failed.size ? 'error' : 'loading');
    if (failed.size || seen.size !== paths.length) return;
    const current = () => active && version === change;
    timer = setTimeout(async () => {
      try {
        const ok = await reload(current);
        if (current()) onState(ok ? 'ready' : 'error');
      } catch { if (current()) onState('error'); }
    }, 0);
  };
  const stops = paths.map(path => onSnapshot(doc(db, path), { includeMetadataChanges: true }, snapshot => {
    if (!active || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    if (path.startsWith('stores/') && !snapshot.exists()) failed.add(path);
    else failed.delete(path);
    seen.add(path);
    schedule();
  }, () => { if (active) { failed.add(path); schedule(); } }));
  return () => { active = false; clearTimeout(timer); stops.forEach(stop => stop()); };
}
