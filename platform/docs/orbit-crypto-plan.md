# ORBIT crypto engine: audit and implementation plan

Audit of 2026-12-19, against commit d5cec06. **Phases 1 and 2 are built, and Phase 3 in part** (see section 7); sections 2 and 3 describe the code
before it unless marked otherwise.

## 1. Summary

MethodePay can already take crypto to a merchant's own address and check a payment on-chain, **but only after the buyer
pastes a transaction ID**. In practice buyers rarely do, so automatic checking has little to check.

ORBIT's main job is to watch the address, so the buyer does not have to report anything.

## 2. What exists

**Application.** Next.js 14, Prisma 5.22, Postgres 18 (Neon), hosted on Vercel with a copy on a VPS, both using one
database. Merchant = `Account`; users join through `Membership` (OWNER, ADMIN, STAFF); every query is scoped by `accountId`
through `requireTenant()`. Billing is Freemius or Stripe, with plan limits in `entitlements.ts`.

| Spec module | Status | Today |
|---|---|---|
| Wallet manager, address registry | PARTIAL | `wallets` table and Payout addresses page. One address per coin and network; order set per coin; format checks; no label, history or change alert |
| Network and token registry | PARTIAL | Spread over `crypto-catalog.ts`, `chain/networks.ts`, `chain/verify.ts`. USDT and USDC matched by contract address, which is correct |
| Provider registry | PARTIAL | One fixed public service per chain, no failover. `monitor.ts` already does health checks |
| Transaction monitoring | MISSING | Looks up one pasted transaction ID; never watches an address |
| Exchange rates | PARTIAL | CoinGecko only. USDT and USDC are assumed to be exactly $1 |
| Payment sessions, rate lock | MISSING | Amount is recalculated on each page view; coin, network, address and rate are not stored on the order |
| Matching | MISSING | The buyer's pasted ID is the only link to an order |
| Verification | LIVE | Bitcoin, Litecoin, Ethereum, BNB Chain, Polygon, TRON. Not Solana |
| Finality | PARTIAL | Fixed confirmation counts; no reorganization handling |
| Under, over and partial payment | PARTIAL | Underpayment detected; no parts, overpayment or merchant rules |
| Ledger, balances, reconciliation | MISSING | The old custody tables are empty or unused |
| Refund tracking | PARTIAL | Order refund with rules; no on-chain tracking |
| Notifications, webhooks, API | LIVE | Outbox with retries, signed webhooks with delivery history, `/api/v1`. To be extended, not replaced |
| Merchant dashboard | LIVE | Needs crypto sections |
| Platform admin dashboard | BUILT | `/platform/crypto`, for the user IDs in `PLATFORM_ADMIN_USER_IDS` with two-factor sign-in |
| Custody module (`lib/custody`, 3 routes) | BLOCKED | Switched off in code, and unsafe: see 3.4 |
| Crypto wallet page (`/dashboard/wallet`) | REMOVED | Was for test networks only |

## 3. Problems found

1. **Fixed in Phase 1. One transaction can pay two orders.** The reuse check runs before marking paid and nothing in the database enforces it,
   so two orders checked at the same moment can both pass. Fix: a unique claim on (network, transaction, transfer).
2. **Fixed in Phase 1. `markPaid` is not atomic.** Two simultaneous confirmations can both deliver and both reduce stock. Fix: a conditional
   status update. This affects every payment method, not only crypto.
3. **Wide tolerance.** A BTC or ETH payment 5% short counts as paid in full; stablecoins 2%. With a locked rate this can be
   much tighter.
4. **The old custody module must not be revived.** It turns a wallet's balance into invented "deposits" and its webhook
   signature check always returns true. It is disabled, so there is no live exposure.
5. **Old amounts would overflow.** Those tables use 64-bit integers, which hold at most about 9.2 ETH in base units.
   ORBIT will use `Decimal(78,0)`.
6. **Stored keystores conflict with the spec.** The test wallet page saves a wallet key encrypted in the browser with the
   merchant's password. MethodePay cannot open it, but the spec says never store signing keys. The page is gone; the saved
   rows stay until their owners confirm they have their recovery phrase, because deleting them cannot be undone.

## 4. Where the spec needs adjusting

- **Shared addresses.** Blockchains do not say which order a payment is for. ORBIT will make each open session's amount
  unique on that address by adding a tiny amount (for example 25.0013 USDT), then match exactly. Anything unclear goes to
  AMBIGUOUS for a person to decide. Exchanges that deduct a fee from the transfer will still cause mismatches.
- **Unique address per order.** Possible from a public key on Bitcoin, Ethereum-type chains and TRON. On the last two,
  the merchant must later collect from many addresses and pay network fees on each. Not possible on Solana, where public-key
  derivation does not exist; Solana can instead carry a unique reference on each payment.
- **Wrong network.** Only detectable where the merchant also controls the address on a chain we watch. Otherwise it is invisible.
- **Statuses.** The existing order status stays, because the API and merchants depend on it. The 17 detailed statuses go on
  the payment session, and `markPaid()` remains the only way an order becomes paid.

## 5. Design

New module `src/lib/orbit/`. Each chain has one adapter with the same four functions: list incoming transfers, read one
transaction, read the final block, check health. Everything after the adapter is shared.

Scan → normalize → save → match → verify → wait for finality → ledger → `markPaid()`.

**Worker.** Payments need checking every 15 to 30 seconds. Vercel's scheduled jobs here run once a day, so the worker will
run as a second container on the existing VPS, with a database lock so only one runs at a time. If it stops, it resumes
from its last saved block, so a delay does not lose payments. The buyer's open payment page can also trigger a check.

**Registry.** Networks, contracts and decimals live in code, where they are reviewed and tested; the database only stores
on/off switches and provider settings. A wrong contract address typed into an admin page would accept fake tokens.

### Database

| Spec tables | Plan |
|---|---|
| networks, assets, tokens | Code registry plus `crypto_network_settings` |
| providers | `crypto_providers` (credentials encrypted, usage counters) |
| merchant wallets, addresses | Extend the existing `wallets` table |
| payment_sessions | `crypto_payment_sessions`, linked to `orders` |
| transactions, events | `crypto_transfers`, `crypto_transfer_events` |
| payment_matches | `crypto_payment_matches` |
| exchange_rates, rate_snapshots | `crypto_rate_snapshots` |
| ledger_entries | `crypto_ledger_entries`, append-only |
| reconciliation_runs | `crypto_reconciliation_runs`, plus `crypto_scan_cursors` |
| refunds | `crypto_refunds` |
| webhook_deliveries | Existing `webhook_deliveries` |
| audit_logs | `audit_logs`, shared by the whole platform |

One non-additive change: the rule "one address per coin and network" must be dropped. Once a merchant saves a second address,
restoring that rule means removing the extra addresses first, so the rollback file must say so.

## 6. Providers and cost

| Need | First choice | Backup | Seen working without a key on 2026-12-19 |
|---|---|---|---|
| TRON | TronGrid | TRON publicnode (finality only) | Both. Tronscan refused without a key |
| Ethereum, BNB, Polygon | publicnode | Alchemy or QuickNode | publicnode gave 500 blocks of logs. dRPC free allows 100; BNB's own node refused |
| Solana | Helius | Public Solana node | Two public nodes |
| Bitcoin | mempool.space | blockstream.info | Both |
| Prices | Median of Kraken, Coinbase, Binance | CoinGecko | All four, within 0.2% of each other |

- **At today's volume: no added monthly cost.** It uses the existing VPS and free tiers. Public nodes give no guarantees.
- **Keys wanted before relying on it:** TronGrid and Helius (both have free plans). A second full TRON history provider is
  still to be chosen; without one, TRON has no complete failover.
- **If volume grows:** Helius's first paid plan is listed at $49 a month; Alchemy at about $0.52 per million compute units.
- Addresses are only polled closely while a session is open, and all merchants on an Ethereum-type chain share one query.

## 7. Phases

Each phase ships on its own, with tests, a backup and a rollback file.

1. **Foundations.** Fix 3.1 and 3.2. Registry, provider failover, several addresses per coin and network, labels,
   priority, address-change alerts, audit log. **Built.**
   - Code: `src/lib/orbit/` (`registry`, `providers`, `address`, `addresses`) and `src/lib/audit.ts`.
   - Tables: `crypto_tx_claims`, `audit_logs`, new columns on `wallets`. Migration in two steps, because the previous
     version saves addresses through the old unique index: `docs/migrations/2026-12-19-orbit-phase1-*.sql`.
   - An address is retired, never deleted or overwritten, so orders placed before a change still verify.
   - Claims are per transaction for now. A transfer-level claim, for one transaction paying several orders, comes with
     sessions in Phase 2. Until then the second such order is confirmed by hand.
   - Litecoin has no second public source. `ORBIT_RPC_LTC` can add one.
   - Tests: `npm run acceptance:orbit`, and `npm run orbit:check` compares the registry with the live chains.
2. **TRON end to end.** Sessions with locked rate and address, the worker, TRX and USDT detection, matching, finality,
   ledger. Includes the multi-source price engine, moved up from the spec's Phase 4 because a session cannot lock a rate
   without it. Off by default per store. **Built.**
   - Code: `src/lib/orbit/engine.ts` (quote, scan, match, settle), `tron.ts`, `prices.ts`, `units.ts`.
   - Tables: `crypto_payment_sessions`, `crypto_transfers`, `crypto_ledger_entries`, `crypto_scan_states`. The other
     tables in section 5 are not needed yet: rates are kept on the session, a match is the link from transfer to session.
   - The worker (`scripts/orbit-worker.mjs`, container `orbit-worker`) calls `/api/cron/orbit` every 20 seconds
     while a quote is fresh or a payment is confirming, and every 30 minutes otherwise so the database can sleep. The buyer's open page triggers the same check, so payments are found even while the worker is stopped.
   - A store switches it on under Payout addresses, Automatic verification.
   - Finality is a fixed 19 confirmations unless the store lets order size decide, read again from the chain when they are reached.
   - Detected payments go through `checkOrderOnChain`, so `markPaid` is still the only way an order becomes paid.
   - Not covered: transfers of the wrong amount are listed for the merchant, never matched. Address history comes from
     TronGrid only; if it is down, a buyer can still paste the transaction ID.
   - Tests: `npm run acceptance:tron`.
3. **Other networks.** Bitcoin, Ethereum, BNB Chain, Polygon, Solana, one at a time.
   **Built:** BTC, LTC, USDT/USDC on Ethereum, BNB Chain and Polygon, SOL/USDT/USDC on Solana, and ETH, BNB and
   POL themselves.
   - Code: `src/lib/orbit/scan.ts` reads every network in one shape. No new tables.
   - Bitcoin and Litecoin payments are seen before they are in a block. One sent again with a higher fee is followed.
   - No free source lists plain ETH, BNB or POL payments by address. A node does know what an address held at a recent
     block, so a change in its balance or its count of sent transactions is narrowed down, by halving, to the block that
     names the transaction. Nodes remember differently far back (`STATE_DEPTH`); BNB Chain has one free node that goes
     back more than a minute. Not found: money handed over inside a contract call (the verifier cannot confirm it
     either), and payments to an address that passes them on in the same transaction (a pasted transaction ID works).
   - The free nodes limit how many blocks one question may cover (`LOG_RANGE`). BNB Chain has only one free node that
     answers it at all; `ORBIT_RPC_BSC` adds another. Litecoin also has one source.
   - An old-style "3…" Litecoin address is not watched: explorers list it under its "M…" spelling.
   - Solana (`solana.ts`): amounts come from the balances before and after a transaction. Tokens are watched at the
     wallet's associated token account, worked out locally. Any transaction version is accepted: most are now version 1.
     Paid only when the network calls the payment final.
   - Tests: `npm run acceptance:chains`.
4. **Intelligence.** Partial and overpayment rules, risk-based finality, reconciliation, unique addresses (Bitcoin first).
   **Built:** wrong amounts, confirmations by order size. **Not built:** unique addresses.
   - `finality.ts`: a store may let the order's worth in US dollars decide the confirmations (under 100, under 1,000,
     under 10,000, above). Off by default. The order is measured, not one part of it, so sending in parts does not lower
     the count. When no dollar price is to be had, the highest count applies. A paid order is not looked at again.
   - Code: `src/lib/orbit/amounts.ts` (the rules, pure) and `parts.ts`; matching in `engine.ts`. No new tables: a part
     is a session with status PARTIAL.
   - A payment that is not the exact amount names a quote only if it is between half and one and a half times its
     amount, was sent while the quote was shown, and no other quote on that address, paid or not, could be meant.
     Otherwise it is listed for the merchant, as before.
   - A store chooses how short a payment may be and still pay: nothing (default), 0.5, 1, 2 or 5%. Below that the
     buyer's page shows what arrived and the rest to send, in the same coin, to the same address, at the first rate.
     Parts add up; the order is paid only when every part is final. One ledger line per part, the order value split
     by amount. If the rest has not come after a day, the merchant decides.
   - Too much: the order is paid and the merchant is told the difference. MethodePay never moves money back.
   - Tests: the "Wrong amounts" part of `npm run acceptance:chains`.
5. **Screens.** Crypto overview, transactions, unmatched queue; platform admin role and ORBIT administration.
   **Built:** the merchant's screen, `/dashboard/crypto`, and the operator's, `/platform/crypto`.
   - `/platform/crypto` (`src/lib/platform.ts`): worker and networks, stores, and a live test of every source. No buyers'
     details. Its one action pauses a network (`src/lib/orbit/pause.ts`): no new quotes, old ones still paid. Access is
     by user ID because sign-up does not confirm email addresses. Contracts and decimals stay in code.
   - Code: `src/lib/orbit/payments.ts` and `src/app/dashboard/crypto/`. No new tables.
   - Totals are kept per coin and network, in whole units, and never added up across coins.
   - An owner or admin can tie a loose payment to an order. They decide about the amount; the transaction is read from
     the chain again, and one transaction still pays one order only.
   - Tests: the "Crypto payments screen" part of `npm run acceptance:chains`.
6. **Integrations.** Webhook events, API, refund tracking, reports.
   **Built:** webhook events, the API and refund tracking. (Reports: the CSV export of phase 5.)
   - Refunds (`src/lib/orbit/refunds.ts`): the merchant sends the money back from their own wallet and gives the
     transaction and the address. It counts only if the chain shows the order's coin, on its network, reaching that
     address, final, and the address is not one of the store's own. Recorded as a negative ledger line (value: the
     order, or its share), once, for one order; `crypto.refund_recorded` is sent. A whole refund also marks the order
     refunded through `markRefunded`; a part (such as an overpayment returned) leaves it paid. MethodePay sends nothing.
   - Events `crypto.payment_detected`, `_partial`, `_confirmed` and `_review`, through the existing signed and retried
     webhooks; `order.paid` still follows from `markPaid`.
   - API (read scope): `GET /api/v1/crypto/payments`, `/crypto/payments/{ref}` and `/crypto/ledger`. One shape for both, in
     `src/lib/orbit/api.ts`: coin amounts as text, the network always named. Orders paid from a pasted transaction ID
     are described from their stored check.
   - Tests: the "Telling the merchant's systems" part of `npm run acceptance:chains`; the docs are checked against the
     routes and the sent events by `verify-logic`.
7. **Hardening.** Load and failover tests, tenant-isolation tests, worker alerts, runbook.
   **Built:** worker and read alerts, `/api/health/orbit`, the runbook (`docs/orbit-runbook.md`). **Not built:** load tests.
   - Code: `src/lib/orbit/health.ts`. Checked by the worker, buyers' payment pages and the housekeeping cron, at most
     every five minutes; one message when a problem starts and one when it ends.
   - Tests: the "Watching the watcher" part of `npm run acceptance:chains`.

**Testing.** Recorded real transactions as fixtures for every adapter, plus test networks (TRON Nile, Sepolia, Solana devnet,
Bitcoin testnet). Test coins come from faucets; merchant funds are never used.

## 8. Dependencies and risks

- Email (SMTP) is not set on the VPS, so a worker there could alert by Telegram only until it is.
- The VPS becomes part of the payment path. It needs a "worker stopped" alert raised from Vercel, not from itself.
- Crypto payment services are regulated in some countries. Not holding funds helps, but does not settle the question;
  that needs a lawyer, not code.
