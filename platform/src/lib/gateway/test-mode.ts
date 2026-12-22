import type { MethodConfig } from './types';

/**
 * Whether a rail is connected to its provider's test system, where the money
 * is not real. Such a rail is never shown to buyers and never pays an order.
 * Expects a readable config (see readConfig), not the stored one.
 */
export function isTestMode(key: string, config: MethodConfig): boolean {
  if (key === 'paypal') return Boolean(config.sandbox);
  if (key === 'stripe') return /^[a-z]+_test_/.test(String(config.secretKey ?? '').trim());
  return false;
}

export const TEST_MODE_HINT: Record<string, string> = {
  paypal: 'It is connected to the PayPal sandbox, where money is not real. Enter your live PayPal keys and untick the sandbox box.',
  stripe: 'It uses a Stripe test key, so no real money moves. Enter your live secret key.',
};
