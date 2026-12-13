/**
 * Every on-ramp provider a merchant can offer as its own checkout button.
 *
 * One entry here is the whole integration: the registry, the plans, the
 * monitor, the initiator and the icons all read this list. `tag` is the
 * provider id the on-ramp network expects; whether that id is live today is
 * decided by its status endpoint, never by this file.
 *
 * Adding one also needs its tile at public/rails/<key>.webp.
 */

export type OnrampButton = {
  key: `op_${string}`;
  tag: string;
  label: string;
  description: string;
  /** Who can actually pay with it, shown to the merchant. */
  region: string;
  tone: string;
  /** USD floor used only when the live minimum cannot be read. */
  minUsd: number;
  /** The only currency the provider accepts, when it is not USD. */
  payCurrency?: string;
};

export const ONRAMP_BUTTONS: OnrampButton[] = [
  { key: 'op_paypalus', tag: 'paypal', label: 'PayPal (USA)', description: 'Pay with your US PayPal account.', region: 'United States', tone: '#003087', minUsd: 5 },
  { key: 'op_cashapp', tag: 'cashapp', label: 'Cash App', description: 'Pay with Cash App. US buyers only.', region: 'United States', tone: '#00c244', minUsd: 2 },
  { key: 'op_venmo', tag: 'venmo', label: 'Venmo', description: 'Pay with your Venmo account. US buyers only.', region: 'United States', tone: '#008cff', minUsd: 2 },
  { key: 'op_skrill', tag: 'skrill', label: 'Skrill', description: 'Pay from your Skrill wallet.', region: 'Where Skrill is available', tone: '#8e0b8e', minUsd: 25 },
  { key: 'op_interac', tag: 'interac', label: 'Interac e-Transfer', description: 'Pay from your Canadian bank account with Interac.', region: 'Canada', tone: '#fdb913', minUsd: 70, payCurrency: 'CAD' },
  { key: 'op_stripe', tag: 'stripe', label: 'Visa / Mastercard', description: 'Pay by credit or debit card.', region: 'US and EU', tone: '#1a1f71', minUsd: 2 },
  { key: 'op_applepay', tag: 'applepay', label: 'Apple Pay', description: 'Pay with Apple Pay.', region: 'Where Apple Pay is available', tone: '#555555', minUsd: 10 },
  { key: 'op_googlepay', tag: 'googlepay', label: 'Google Pay', description: 'Pay with Google Pay.', region: 'Where Google Pay is available', tone: '#4285f4', minUsd: 10 },
  { key: 'op_revolut', tag: 'revolut', label: 'Revolut', description: 'Pay instantly with your Revolut account.', region: 'EU / EEA', tone: '#0075eb', minUsd: 7 },
  { key: 'op_binance', tag: 'binance', label: 'Binance Pay', description: 'Pay with your Binance balance.', region: 'Where Binance is available', tone: '#f0b90b', minUsd: 20 },
  { key: 'op_transak', tag: 'transak', label: 'Transak', description: 'Pay by card or bank transfer with Transak.', region: 'International', tone: '#1461db', minUsd: 10 },
  { key: 'op_moonpay', tag: 'moonpay', label: 'MoonPay', description: 'Pay by card with MoonPay.', region: 'International', tone: '#7d00ff', minUsd: 15 },
  { key: 'op_coinbase', tag: 'coinbase', label: 'Coinbase', description: 'Pay with Coinbase.', region: 'Where Coinbase is available', tone: '#0052ff', minUsd: 2 },
  { key: 'op_robinhood', tag: 'robinhood', label: 'Robinhood', description: 'Pay with your Robinhood account. US buyers only.', region: 'United States', tone: '#9bc400', minUsd: 5 },
  { key: 'op_rampnetwork', tag: 'rampnetwork', label: 'Ramp Network', description: 'Pay by card or bank transfer with Ramp.', region: 'International', tone: '#21bf73', minUsd: 8 },
  { key: 'op_banxa', tag: 'banxa', label: 'Banxa', description: 'Pay by card or local bank transfer with Banxa.', region: 'International', tone: '#5fce00', minUsd: 11 },
  { key: 'op_topper', tag: 'topper', label: 'Topper', description: 'Pay by card with Topper.', region: 'International', tone: '#49cc68', minUsd: 10 },
  { key: 'op_blockchaincom', tag: 'blockchaincom', label: 'Blockchain.com', description: 'Pay with Blockchain.com.', region: 'International', tone: '#3d89f5', minUsd: 20 },
  { key: 'op_creditcard', tag: 'creditcard', label: 'Card via Stix', description: 'Pay by credit or debit card with Stix.', region: 'International', tone: '#444444', minUsd: 6 },
  { key: 'op_sardine', tag: 'sardine', label: 'Sardine', description: 'Pay by card or bank with Sardine.', region: 'United States', tone: '#3b4cca', minUsd: 30 },
  { key: 'op_particle', tag: 'particle', label: 'Particle Network', description: 'Pay with Particle Network.', region: 'International', tone: '#b14fe0', minUsd: 30 },
];

const BY_KEY = new Map<string, OnrampButton>(ONRAMP_BUTTONS.map((b) => [b.key, b]));

export function onrampButton(key: string): OnrampButton | null {
  return BY_KEY.get(key) ?? null;
}

/** What to charge in for a provider tag. Interac refuses anything but CAD. */
export function onrampPayCurrency(tag: string): string {
  return ONRAMP_BUTTONS.find((b) => b.tag === tag)?.payCurrency ?? 'USD';
}
