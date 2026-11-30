import { useEffect, useState } from 'react';
import { loadKbConfig } from '@/hooks/useKbConfig';

// '' or why the instance refuses every write: 'subscription.ended' | 'trial.expired' (both are
// i18n keys in `common` — the sentence of the strip in the header). Read from the cached
// /api/kb/config, so a page asks at most once. Feeds lib/permissions.js `stepPermissions`.
export const lockOf = (cfg) => (cfg?.subscription_ended ? 'subscription.ended' : (cfg?.trial_until && cfg?.trial_expired ? 'trial.expired' : ''));

export function useWriteLock() {
  const [locked, setLocked] = useState('');
  useEffect(() => {
    let alive = true;
    loadKbConfig().then((cfg) => { if (alive) setLocked(lockOf(cfg)); }).catch(() => { /* no config → not locked */ });
    return () => { alive = false; };
  }, []);
  return locked;
}
