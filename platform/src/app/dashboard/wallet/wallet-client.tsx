'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import {
  HDNodeWallet,
  JsonRpcProvider,
  Wallet,
  formatEther,
  getAddress,
  parseEther,
} from 'ethers';
import { Banner, Field, Section } from '@/components/ui';
import { EVM_NETWORKS, txUrl, type EvmNetwork } from '@/lib/evm-wallet/networks';
import { removeWalletAction, saveWalletAction } from './actions';

type SavedWallet = { address: string; keystore: string };
const MIN_PASSWORD = 10;

function provider(net: EvmNetwork) {
  return new JsonRpcProvider(net.rpcUrl, net.chainId, { staticNetwork: true });
}

function shortEther(v: bigint): string {
  const [whole, frac = ""] = formatEther(v).split(".");
  const trimmed = frac.slice(0, 6).replace(/0+$/, "");
  if (!trimmed && v > 0n) return "< 0.000001";
  return trimmed ? `${whole}.${trimmed}` : whole;
}

function errorText(e: unknown): string {
  const any = e as { shortMessage?: string; message?: string };
  return any?.shortMessage || any?.message || 'Something went wrong.';
}

export function WalletClient({
  wallet,
  canEdit,
  canRemove,
}: {
  wallet: SavedWallet | null;
  canEdit: boolean;
  canRemove: boolean;
}) {
  return (
    <div className="space-y-6">
      <Banner tone="warn">
        Test networks only (Sepolia and Polygon Amoy). Test coins have no value — do not send real
        funds to this wallet yet.
      </Banner>
      {wallet ? (
        <WalletView wallet={wallet} canRemove={canRemove} />
      ) : canEdit ? (
        <SetupWallet />
      ) : (
        <Section>
          <p className="text-sm text-ink-300">No wallet yet. Ask a store owner or admin to set one up.</p>
        </Section>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- setup */

function SetupWallet() {
  const router = useRouter();
  const [mode, setMode] = useState<'choose' | 'create' | 'import'>('choose');
  const [created, setCreated] = useState<HDNodeWallet | null>(null);
  const [phraseInput, setPhraseInput] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [quizAnswers, setQuizAnswers] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const words = created?.mnemonic?.phrase.split(' ') ?? [];
  const quiz = useMemo(() => {
    if (!created) return [];
    const picks = new Set<number>();
    const rand = new Uint32Array(8);
    crypto.getRandomValues(rand);
    for (const r of rand) {
      picks.add(r % 12);
      if (picks.size === 3) break;
    }
    return [...picks].sort((a, b) => a - b);
  }, [created]);

  function reset() {
    setMode('choose');
    setCreated(null);
    setPhraseInput('');
    setPassword('');
    setConfirm('');
    setQuizAnswers({});
    setError(null);
  }

  function passwordProblem(): string | null {
    if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
    if (password !== confirm) return 'The passwords do not match.';
    return null;
  }

  async function encryptAndSave(w: HDNodeWallet) {
    setBusy(true);
    setError(null);
    try {
      const keystore = await w.encrypt(password);
      const result = await saveWalletAction(w.address, keystore);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      reset();
      router.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function finishCreate() {
    if (!created) return;
    const problem = passwordProblem();
    if (problem) return setError(problem);
    const wrong = quiz.some((i) => (quizAnswers[i] ?? '').trim().toLowerCase() !== words[i]);
    if (wrong) return setError('Some recovery words are wrong. Check what you wrote down.');
    await encryptAndSave(created);
  }

  async function finishImport() {
    const problem = passwordProblem();
    if (problem) return setError(problem);
    let w: HDNodeWallet;
    try {
      w = Wallet.fromPhrase(phraseInput.trim().toLowerCase().split(/\s+/).join(' '));
    } catch {
      return setError('That recovery phrase is not valid.');
    }
    await encryptAndSave(w);
  }

  const passwordFields = (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Wallet password" htmlFor="pw" hint="Needed to send. MethodePay cannot reset it.">
        <input id="pw" type="password" className="input" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Repeat password" htmlFor="pw2">
        <input id="pw2" type="password" className="input" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
    </div>
  );

  if (mode === 'choose') {
    return (
      <Section title="Set up your wallet" description="Create a new wallet, or import one you already have with its 12 or 24 word recovery phrase.">
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setCreated(Wallet.createRandom());
              setMode('create');
            }}
          >
            Create a new wallet
          </button>
          <button type="button" className="btn-ghost" onClick={() => setMode('import')}>
            Import a recovery phrase
          </button>
        </div>
      </Section>
    );
  }

  if (mode === 'create' && created) {
    return (
      <Section
        title="Write down your recovery phrase"
        description="These 12 words are the only way to recover this wallet. Write them on paper and keep them private. Anyone with them can take your funds, and MethodePay cannot recover them for you."
      >
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {words.map((w, i) => (
            <li key={i} className="rounded-xl border border-ink-600 bg-ink-950 px-3 py-2 font-mono text-sm text-white">
              <span className="mr-2 text-ink-400">{i + 1}.</span>
              {w}
            </li>
          ))}
        </ol>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {quiz.map((i) => (
            <Field key={i} label={`Word #${i + 1}`} htmlFor={`q${i}`}>
              <input
                id={`q${i}`}
                className="input"
                autoComplete="off"
                value={quizAnswers[i] ?? ''}
                onChange={(e) => setQuizAnswers({ ...quizAnswers, [i]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        <div className="mt-4">{passwordFields}</div>
        {error ? <p className="mt-4 text-sm text-red-400">{error}</p> : null}
        <div className="mt-5 flex gap-3">
          <button type="button" className="btn-primary" disabled={busy} onClick={finishCreate}>
            {busy ? 'Encrypting…' : 'Save wallet'}
          </button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={reset}>
            Cancel
          </button>
        </div>
      </Section>
    );
  }

  return (
    <Section title="Import a recovery phrase" description="The phrase is checked and encrypted in this browser; it is never sent to MethodePay.">
      <Field label="Recovery phrase" htmlFor="phrase">
        <textarea id="phrase" rows={3} className="input font-mono" autoComplete="off" spellCheck={false} value={phraseInput} onChange={(e) => setPhraseInput(e.target.value)} />
      </Field>
      <div className="mt-4">{passwordFields}</div>
      {error ? <p className="mt-4 text-sm text-red-400">{error}</p> : null}
      <div className="mt-5 flex gap-3">
        <button type="button" className="btn-primary" disabled={busy} onClick={finishImport}>
          {busy ? 'Encrypting…' : 'Import wallet'}
        </button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={reset}>
          Cancel
        </button>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ view */

type Balance = { value: bigint | null; error: boolean };

function WalletView({ wallet, canRemove }: { wallet: SavedWallet; canRemove: boolean }) {
  const router = useRouter();
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [balances, setBalances] = useState<Record<string, Balance>>({});
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    const entries = await Promise.all(
      EVM_NETWORKS.map(async (net) => {
        try {
          return [net.id, { value: await provider(net).getBalance(wallet.address), error: false }] as const;
        } catch {
          return [net.id, { value: null, error: true }] as const;
        }
      }),
    );
    setBalances(Object.fromEntries(entries));
    setLoading(false);
  }, [wallet.address]);

  useEffect(() => {
    refresh();
    QRCode.toDataURL(wallet.address, { margin: 1, width: 220 }).then(setQr, () => setQr(''));
  }, [refresh, wallet.address]);

  function downloadBackup() {
    const blob = new Blob([wallet.keystore], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `methodepay-wallet-${wallet.address.slice(2, 8)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function remove() {
    if (!window.confirm('Remove this wallet from MethodePay? Funds stay on-chain, but you will need your recovery phrase to use them again.')) return;
    const result = await removeWalletAction();
    if (result.ok) router.refresh();
    else window.alert(result.error);
  }

  return (
    <>
      <Section title="Receive" description="Send test coins on Sepolia or Polygon Amoy to this address. The same address works on both.">
        <div className="flex flex-wrap items-center gap-6">
          {qr ? <img src={qr} alt="Wallet address QR code" width={160} height={160} className="rounded-xl bg-white p-2" /> : null}
          <div className="min-w-0 flex-1">
            <p className="label">Address</p>
            <code className="block break-all rounded-xl border border-ink-600 bg-ink-950 px-3.5 py-2.5 text-xs text-mint">{wallet.address}</code>
            <button
              type="button"
              className="btn-ghost mt-3"
              onClick={async () => {
                await navigator.clipboard.writeText(wallet.address);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? 'Copied' : 'Copy address'}
            </button>
          </div>
        </div>
      </Section>

      <Section
        title="Balances"
        footer={
          <button type="button" className="btn-ghost" onClick={refresh} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      >
        <ul className="divide-y divide-ink-600/70">
          {EVM_NETWORKS.map((net) => {
            const b = balances[net.id];
            return (
              <li key={net.id} className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-ink-200">{net.name}</span>
                <span className="font-mono tabular-nums text-white">
                  {!b ? '…' : b.error ? <span className="text-ink-400">unavailable</span> : `${shortEther(b.value!)} ${net.symbol}`}
                </span>
              </li>
            );
          })}
        </ul>
      </Section>

      <SendForm wallet={wallet} balances={balances} onSent={refresh} />

      <Section title="Backup and removal">
        <p className="text-sm text-ink-300">
          Your recovery phrase is the real backup. The file below is your password-encrypted keystore;
          it works in most wallets with your password.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" className="btn-ghost" onClick={downloadBackup}>
            Download encrypted keystore
          </button>
          {canRemove ? (
            <button type="button" className="btn-danger" onClick={remove}>
              Remove wallet
            </button>
          ) : null}
        </div>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ send */

type Review = {
  net: EvmNetwork;
  to: string;
  value: bigint;
  gasLimit: bigint;
  fee: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | { gasPrice: bigint };
  maxFee: bigint;
};

function SendForm({
  wallet,
  balances,
  onSent,
}: {
  wallet: SavedWallet;
  balances: Record<string, Balance>;
  onSent: () => void;
}) {
  const [netId, setNetId] = useState(EVM_NETWORKS[0].id);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sent, setSent] = useState<{ hash: string; net: EvmNetwork; confirmed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const net = EVM_NETWORKS.find((n) => n.id === netId)!;

  async function prepare() {
    setError(null);
    setSent(null);
    let toAddr: string;
    try {
      toAddr = getAddress(to.trim());
    } catch {
      return setError('Enter a valid 0x address.');
    }
    let value: bigint;
    try {
      value = parseEther(amount.trim());
    } catch {
      return setError('Enter an amount like 0.01.');
    }
    if (value <= 0n) return setError('The amount must be more than zero.');

    setBusy(true);
    try {
      const p = provider(net);
      const [balance, feeData, gasLimit] = await Promise.all([
        p.getBalance(wallet.address),
        p.getFeeData(),
        p.estimateGas({ from: wallet.address, to: toAddr, value }),
      ]);
      const fee: Review['fee'] =
        feeData.maxFeePerGas != null && feeData.maxPriorityFeePerGas != null
          ? { maxFeePerGas: feeData.maxFeePerGas, maxPriorityFeePerGas: feeData.maxPriorityFeePerGas }
          : { gasPrice: feeData.gasPrice ?? 0n };
      const perGas = 'gasPrice' in fee ? fee.gasPrice : fee.maxFeePerGas;
      const maxFee = gasLimit * perGas;
      if (value + maxFee > balance) {
        setError(`Not enough ${net.symbol}: you need up to ${formatEther(value + maxFee)} including the network fee.`);
        return;
      }
      setReview({ net, to: toAddr, value, gasLimit, fee, maxFee });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      setStatus('Unlocking wallet…');
      let signer: Wallet | HDNodeWallet;
      try {
        signer = await Wallet.fromEncryptedJson(wallet.keystore, password);
      } catch {
        setError('Wrong wallet password.');
        return;
      }
      if (signer.address !== wallet.address) {
        setError('The keystore does not match this wallet.');
        return;
      }
      setStatus('Signing and broadcasting…');
      const tx = await signer.connect(provider(review.net)).sendTransaction({
        to: review.to,
        value: review.value,
        gasLimit: review.gasLimit,
        chainId: review.net.chainId,
        ...review.fee,
      });
      setSent({ hash: tx.hash, net: review.net, confirmed: false });
      setReview(null);
      setPassword('');
      setAmount('');
      setStatus('Waiting for confirmation…');
      await tx.wait(1);
      setSent({ hash: tx.hash, net: review.net, confirmed: true });
      onSent();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStatus(null);
      setBusy(false);
    }
  }

  const bal = balances[netId]?.value;
  const link = sent ? txUrl(sent.net, sent.hash) : null;

  return (
    <Section title="Send" description="Signed in this browser with your wallet password, then broadcast to the network.">
      {!review ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Network" htmlFor="net">
            <select id="net" className="input" value={netId} onChange={(e) => setNetId(e.target.value)}>
              {EVM_NETWORKS.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Amount (${net.symbol})`} htmlFor="amt" hint={bal != null ? `Balance: ${shortEther(bal)} ${net.symbol}` : undefined}>
            <input id="amt" className="input font-mono" inputMode="decimal" placeholder="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Recipient address" htmlFor="to">
              <input id="to" className="input font-mono" placeholder="0x…" autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <button type="button" className="btn-primary" disabled={busy || !to || !amount} onClick={prepare}>
              {busy ? 'Checking…' : 'Review'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-ink-400">Network</dt>
            <dd className="text-white">{review.net.name}</dd>
            <dt className="text-ink-400">To</dt>
            <dd className="break-all font-mono text-white">{review.to}</dd>
            <dt className="text-ink-400">Amount</dt>
            <dd className="font-mono text-white">{formatEther(review.value)} {review.net.symbol}</dd>
            <dt className="text-ink-400">Network fee (max)</dt>
            <dd className="font-mono text-white">{formatEther(review.maxFee)} {review.net.symbol}</dd>
            <dt className="text-ink-400">Total (max)</dt>
            <dd className="font-mono text-white">{formatEther(review.value + review.maxFee)} {review.net.symbol}</dd>
          </dl>
          <Field label="Wallet password" htmlFor="sendpw">
            <input id="sendpw" type="password" className="input" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex gap-3">
            <button type="button" className="btn-primary" disabled={busy || !password} onClick={send}>
              {busy ? status ?? 'Sending…' : 'Confirm and send'}
            </button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => setReview(null)}>
              Back
            </button>
          </div>
        </div>
      )}
      {error ? <p className="mt-4 text-sm text-red-400">{error}</p> : null}
      {sent ? (
        <p className="mt-4 break-all text-sm text-ink-200">
          {sent.confirmed ? 'Confirmed: ' : 'Sent, waiting for confirmation: '}
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" className="font-mono text-mint hover:underline">
              {sent.hash}
            </a>
          ) : (
            <span className="font-mono text-mint">{sent.hash}</span>
          )}
        </p>
      ) : null}
    </Section>
  );
}
