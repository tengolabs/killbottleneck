import { useKbConfig } from '@/hooks/useKbConfig';

// '' or why the instance refuses every write: 'subscription.ended' | 'trial.expired' (both are
// i18n keys in `common` — the sentence of the strip in the header). Read from the shared
// /api/kb/config, which follows an unlock without a reload. Feeds lib/permissions.js `stepPermissions`.
export const lockOf = (cfg) => (cfg?.subscription_ended ? 'subscription.ended' : (cfg?.trial_until && cfg?.trial_expired ? 'trial.expired' : ''));

export const useWriteLock = () => lockOf(useKbConfig().config);
