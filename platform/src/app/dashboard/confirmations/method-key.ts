import { methodDefinition } from '@/lib/gateway/registry';

/** Manually settled methods only: automatic ones confirm themselves. */
export function methodKeyAllowed(key: string): boolean {
  if (/^manual_[1-9]\d?$/.test(key)) return true;
  return methodDefinition(key)?.settlement === 'manual';
}
