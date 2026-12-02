'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import {
  Contract,
  HDNodeWallet,
  Interface,
  JsonRpcProvider,
  Wallet,
  formatUnits,
  getAddress,
  parseUnits,
  zeroPadValue,
} from 'ethers';
import { Banner, Field, Section } from '@/components/ui';
import { ERC20_ABI, EVM_NETWORKS, findNetwork, txUrl, type EvmNetwork } from '@/lib/evm-wallet/networks';
import { recordSendAction, refreshPendingAction, removeWalletAction, saveWalletAction } from './actions';

type SavedWallet = { address: string; keystore: string };
export type SentTx = {
  hash: string;
  network: string;
  to: string;
  asset: string;
  amount: string;
  fee: string;
  status: string;
  at: string;
};

const MIN_PASSWORD = 10;
const erc20 = new Interface(ERC20_ABI);

/** One spendable thing on one network: the native coin, or a token. */
type Asset = { key: string; net: EvmNetwork; symbol: string; decimals: number; token: string | null };

const ASSETS: Asset[] = EVM_NETWORKS.flatMap((net) => [
  { key: `${net.id}:native`, net, symbol: net.symbol, decimals: 18, token: null },
  ...net.tokens.map((t) => ({ key: `${net.id}:${t.symbol}`, net, symbol: t.symbol, decimals: t.decimals, token: t.address })),
]);

function provider(net: EvmNetwork) {
  return new JsonRpcProvider(net.rpcUrl, net.chainId, { staticNetwork: true });
}

function shortUnits(v: bigint, decimals: number): string {
  const [whole, frac = ''] = formatUnits(v, decimals).split('.');
  const trimmed = frac.slice(0, 6).replace(/0+$/, '');
  if (trimmed) return `${whole}.${trimmed}`;
  return whole === '0' && v > 0n ? '< 0.000001' : whole;
}

async function balanceOf(asset: Asset, address: string): Promise<bigint> {
  const p = provider(asset.net);
  if (!asset.token) return p.getBalance(address);
  return (await new Contract(asset.token, ERC20_ABI, p).balanceOf(address)) as bigint;
}

function shortAddr(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

function errorText(e: unknown): string {
  const any = e as { shortMessage?: string; message?: string };
  return any?.shortMessage || any?.message || 'Something went wrong.';
}

export function WalletClient({
  wallet,
  sent,
  canEdit,
  canRemove,
}: {
  wallet: SavedWallet | null;
  sent: SentTx[];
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
        <WalletView wallet={wallet} sent={sent} canEdit={canEdit} canRemove={canRemove} />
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

function WalletView({
  wallet,
  sent,
  canEdit,
  canRemove,
}: {
  wallet: SavedWallet;
  sent: SentTx[];
  canEdit: boolean;
  canRemove: boolean;
}) {
  const router = useRouter();
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [balances, setBalances] = useState<Record<string, Balance>>({});
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    const entries = await Promise.all(
      ASSETS.map(async (a) => {
        try {
          return [a.key, { value: await balanceOf(a, wallet.address), error: false }] as const;
        } catch {
          return [a.key, { value: null, error: true }] as const;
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
      <Section title="Receive" description="Send test ETH, POL or USDC on Sepolia or Polygon Amoy to this address. The same address works on both.">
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
          {ASSETS.map((a) => {
            const b = balances[a.key];
            return (
              <li key={a.key} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-ink-200">
                  {a.symbol} <span className="text-ink-400">· {a.net.name}</span>
                </span>
                <span className="font-mono tabular-nums text-white">
                  {!b ? '…' : b.error ? <span className="text-ink-400">unavailable</span> : shortUnits(b.value!, a.decimals)}
                </span>
              </li>
            );
          })}
        </ul>
      </Section>

      {canEdit ? (
        <SendForm
          wallet={wallet}
          balances={balances}
          onSent={() => {
            refresh();
            router.refresh();
          }}
        />
      ) : null}

      <History wallet={wallet} sent={sent} />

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
  asset: Asset;
  to: string;
  amount: bigint;
  request: { to: string; value: bigint; data: string };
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
  const [assetKey, setAssetKey] = useState(ASSETS[0].key);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sentTx, setSentTx] = useState<{ hash: string; net: EvmNetwork; confirmed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const asset = ASSETS.find((a) => a.key === assetKey)!;

  async function prepare() {
    setError(null);
    setSentTx(null);
    let toAddr: string;
    try {
      toAddr = getAddress(to.trim());
    } catch {
      return setError('Enter a valid 0x address.');
    }
    let value: bigint;
    try {
      value = parseUnits(amount.trim(), asset.decimals);
    } catch {
      return setError(`Enter an amount like 0.01 (up to ${asset.decimals} decimals).`);
    }
    if (value <= 0n) return setError('The amount must be more than zero.');

    setBusy(true);
    try {
      const p = provider(asset.net);
      const request = asset.token
        ? { to: asset.token, value: 0n, data: erc20.encodeFunctionData('transfer', [toAddr, value]) }
        : { to: toAddr, value, data: '0x' };
      const [nativeBal, assetBal, feeData] = await Promise.all([
        p.getBalance(wallet.address),
        balanceOf(asset, wallet.address),
        p.getFeeData(),
      ]);
      if (asset.token && value > assetBal) {
        setError(`Not enough ${asset.symbol}: the balance is ${shortUnits(assetBal, asset.decimals)}.`);
        return;
      }
      const gasLimit = await p.estimateGas({ from: wallet.address, ...request });
      const fee: Review['fee'] =
        feeData.maxFeePerGas != null && feeData.maxPriorityFeePerGas != null
          ? { maxFeePerGas: feeData.maxFeePerGas, maxPriorityFeePerGas: feeData.maxPriorityFeePerGas }
          : { gasPrice: feeData.gasPrice ?? 0n };
      const perGas = 'gasPrice' in fee ? fee.gasPrice : fee.maxFeePerGas;
      const maxFee = gasLimit * perGas;
      const nativeNeeded = maxFee + request.value;
      if (nativeNeeded > nativeBal) {
        setError(
          asset.token
            ? `Not enough ${asset.net.symbol} for the network fee: you need up to ${shortUnits(maxFee, 18)} ${asset.net.symbol}.`
            : `Not enough ${asset.symbol}: you need up to ${shortUnits(nativeNeeded, 18)} including the network fee.`,
        );
        return;
      }
      setReview({ asset, to: toAddr, amount: value, request, gasLimit, fee, maxFee });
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
      const net = review.asset.net;
      setStatus('Signing and broadcasting…');
      const tx = await signer.connect(provider(net)).sendTransaction({
        ...review.request,
        gasLimit: review.gasLimit,
        chainId: net.chainId,
        ...review.fee,
      });
      setSentTx({ hash: tx.hash, net, confirmed: false });
      setReview(null);
      setPassword('');
      setAmount('');
      const recorded = await recordSendAction(net.id, tx.hash);
      if (!recorded.ok) setError(`Sent, but not added to history: ${recorded.error}`);
      setStatus('Waiting for confirmation…');
      const receipt = await tx.wait(1);
      if (receipt?.status === 0) setError('The transaction failed on-chain (reverted).');
      setSentTx({ hash: tx.hash, net, confirmed: true });
      await refreshPendingAction();
      onSent();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStatus(null);
      setBusy(false);
    }
  }

  const bal = balances[assetKey]?.value;
  const link = sentTx ? txUrl(sentTx.net, sentTx.hash) : null;

  return (
    <Section title="Send" description="Signed in this browser with your wallet password, then broadcast to the network.">
      {!review ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Asset" htmlFor="asset">
            <select id="asset" className="input" value={assetKey} onChange={(e) => setAssetKey(e.target.value)}>
              {ASSETS.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.symbol} on {a.net.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Amount (${asset.symbol})`} htmlFor="amt" hint={bal != null ? `Balance: ${shortUnits(bal, asset.decimals)} ${asset.symbol}` : undefined}>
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
            <dd className="text-white">{review.asset.net.name}</dd>
            <dt className="text-ink-400">To</dt>
            <dd className="break-all font-mono text-white">{review.to}</dd>
            <dt className="text-ink-400">Amount</dt>
            <dd className="font-mono text-white">
              {formatUnits(review.amount, review.asset.decimals)} {review.asset.symbol}
            </dd>
            <dt className="text-ink-400">Network fee (max)</dt>
            <dd className="font-mono text-white">
              {shortUnits(review.maxFee, 18)} {review.asset.net.symbol}
            </dd>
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
      {sentTx ? (
        <p className="mt-4 break-all text-sm text-ink-200">
          {sentTx.confirmed ? 'Confirmed: ' : 'Sent, waiting for confirmation: '}
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" className="font-mono text-mint hover:underline">
              {sentTx.hash}
            </a>
          ) : (
            <span className="font-mono text-mint">{sentTx.hash}</span>
          )}
        </p>
      ) : null}
    </Section>
  );
}

/* --------------------------------------------------------------- history */

type Row = {
  key: string;
  direction: 'Sent' | 'Received';
  net: EvmNetwork;
  hash: string;
  counterparty: string;
  asset: string;
  amount: string;
  status: string;
  at: Date | null;
};

function decimalsFor(net: EvmNetwork, symbol: string) {
  return net.tokens.find((t) => t.symbol === symbol)?.decimals ?? 18;
}

function History({ wallet, sent }: { wallet: SavedWallet; sent: SentTx[] }) {
  const router = useRouter();
  const [incoming, setIncoming] = useState<Row[] | null>(null);

  useEffect(() => {
    if (sent.some((t) => t.status === 'pending')) {
      refreshPendingAction().then((r) => r.updated && router.refresh(), () => {});
    }
  }, [sent, router]);

  const loadIncoming = useCallback(async () => {
    setIncoming(null);
    const topic = erc20.getEvent('Transfer')!.topicHash;
    const me = zeroPadValue(wallet.address, 32);
    const rows: Row[] = [];
    await Promise.all(
      EVM_NETWORKS.flatMap((net) =>
        net.tokens.map(async (token) => {
          try {
            const p = provider(net);
            const latest = await p.getBlockNumber();
            const logs = await p.getLogs({
              address: token.address,
              fromBlock: Math.max(0, latest - net.logLookback),
              toBlock: latest,
              topics: [topic, null, me],
            });
            for (const log of logs.slice(-15)) {
              const parsed = erc20.parseLog(log);
              if (!parsed) continue;
              const block = await p.getBlock(log.blockNumber);
              rows.push({
                key: `${log.transactionHash}:${log.index}`,
                direction: 'Received',
                net,
                hash: log.transactionHash,
                counterparty: getAddress(parsed.args[0] as string),
                asset: token.symbol,
                amount: shortUnits(parsed.args[2] as bigint, token.decimals),
                status: 'confirmed',
                at: block ? new Date(block.timestamp * 1000) : null,
              });
            }
          } catch {
            // Public RPC refused or timed out; incoming rows for this network are skipped.
          }
        }),
      ),
    );
    setIncoming(rows);
  }, [wallet.address]);

  useEffect(() => {
    loadIncoming();
  }, [loadIncoming]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const t of sent) {
      const net = findNetwork(t.network);
      if (!net) continue;
      out.push({
        key: t.hash,
        direction: 'Sent',
        net,
        hash: t.hash,
        counterparty: t.to,
        asset: t.asset,
        amount: shortUnits(BigInt(t.amount), decimalsFor(net, t.asset)),
        status: t.status,
        at: new Date(t.at),
      });
    }
    out.push(...(incoming ?? []));
    return out.sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
  }, [sent, incoming]);

  return (
    <Section
      title="History"
      description="Everything you send from here, plus USDC received recently (about the last day on Sepolia, a few hours on Amoy). Incoming ETH and POL are not listed; check the explorer for those."
      footer={
        <button type="button" className="btn-ghost" onClick={loadIncoming} disabled={incoming === null}>
          {incoming === null ? 'Loading…' : 'Refresh'}
        </button>
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-ink-400">{incoming === null ? 'Loading…' : 'No transactions yet.'}</p>
      ) : (
        <ul className="divide-y divide-ink-600/70">
          {rows.map((r) => {
            const link = txUrl(r.net, r.hash);
            return (
              <li key={r.key} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0">
                  <p className="text-white">
                    <span className={r.direction === 'Sent' ? 'text-amber-300' : 'text-mint'}>{r.direction}</span>{' '}
                    <span className="font-mono">{r.amount}</span> {r.asset}
                    <span className="text-ink-400"> · {r.net.name}</span>
                  </p>
                  <p className="text-xs text-ink-400">
                    {r.direction === 'Sent' ? 'to' : 'from'} <span className="font-mono">{shortAddr(r.counterparty)}</span>
                    {r.at ? ` · ${r.at.toLocaleString()}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span
                    className={
                      r.status === 'confirmed' ? 'text-mint' : r.status === 'failed' ? 'text-red-400' : 'text-amber-300'
                    }
                  >
                    {r.status}
                  </span>
                  {link ? (
                    <a href={link} target="_blank" rel="noreferrer" className="text-ink-300 hover:text-white hover:underline">
                      View
                    </a>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
