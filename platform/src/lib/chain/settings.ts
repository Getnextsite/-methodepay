/**
 * Automatic crypto verification settings (NotificationSettings.chainVerify).
 *   enabled  check crypto payments on the blockchain at all (default on)
 *   mode     'auto' marks verified orders paid; 'review' leaves the final say to a human
 *   watch    look for payments without waiting for the buyer's transaction ID (default off)
 *   shortBps how short a found payment may be and still pay, in hundredths of a percent (default 0)
 */
import { isShortChoice } from '../orbit/amounts';

export type ChainVerifySettings = { enabled: boolean; mode: 'auto' | 'review'; watch: boolean; shortBps: number };

export function parseChainVerify(raw: unknown): ChainVerifySettings {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    enabled: o.enabled !== false,
    mode: o.mode === 'review' ? 'review' : 'auto',
    watch: o.watch === true,
    shortBps: isShortChoice(o.shortBps) ? o.shortBps : 0,
  };
}

