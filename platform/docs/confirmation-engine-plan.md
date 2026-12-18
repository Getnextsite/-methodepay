# Confirmation engine: audit, architecture and gap analysis

Status: built in four phases, 2026-12-15 to 2026-12-18. Written 2026-12-15 against commit c68db47 as the plan; section 5 records what shipped. Requirements and their tests: docs/acceptance-tests.md.

## 1. What already exists

| Spec area | What MethodePay has today | Where |
|---|---|---|
| Per-method settings | Rails each have their own config (`payment_method_configs`, `manual_methods`), but **confirmation channels are one global setting** for every rail | `NotificationSettings.confirmChannels`, `src/lib/confirm-channels.ts` |
| Evidence types | TXID/reference form, WhatsApp link + QR, email link, Telegram link. No upload. | `src/app/pay/[nonce]/page.tsx` |
| Required/optional | Only "reference required" per manual method (`requireReference`) | `ManualMethod` |
| Payment ID | `Order.ref`, e.g. `MP-78899BS6JHN` (prefix + 10 chars), unique, random | `src/lib/crypto.ts orderRef` |
| Secure buyer link | `Order.nonce`: unguessable, separate from the ref; used by `/pay/[nonce]` and `/o/[nonce]` | `orders` |
| Claim workflow | `claimPayment()` moves the order to `AWAITING_VERIFICATION`, records an event, notifies the merchant and fires a webhook; it can never mark paid | `src/lib/orders.ts`, `POST /api/checkout/confirm` |
| Duplicate TXID | `flagReusedReference()` flags references reused across orders | `src/lib/fraud/assess.ts` |
| TXID on-chain check | Real verification (network, hash, recipient, asset, amount, confirmations) for supported chains | `src/lib/chain/verify.ts`, `reconcile.ts` |
| Merchant decision | Mark paid / refund / cancel / note / record claim, all audited as order events | `src/app/dashboard/orders/actions.ts` |
| Audit log | `order_events` (type, actor, note, meta, time) | schema |
| Notifications | Email (SMTP) and Telegram bot (token stored encrypted) to the merchant | `src/lib/notifier.ts` |
| Delivery log with retries | Exists for webhooks only (`webhook_deliveries`) | `src/lib/webhooks.ts` |
| Buyer status page | `/o/[nonce]`, no account needed | `src/app/o/[nonce]/page.tsx` |

## 2. Gaps

1. Confirmation settings are global, not per payment method.
2. No evidence field builder, no versioned profiles.
3. **No file upload or private file storage at all.**
4. No "request more information" state and no reject-the-evidence state that keeps the order open.
5. Payment status and confirmation status are mixed into one `OrderStatus`.
6. No unified confirmation inbox (claims are found through the orders list).
7. Merchant notifications have no delivery log, retry or deduplication.
8. No WhatsApp Business API (only wa.me links, which cannot prove a message was sent).
9. No idempotency key on the claim endpoint; buyer input is not saved between visits.
10. Payment reference is 13 characters with a prefix; the spec asks for 16 characters with no prefix.

## 3. Architecture

A separate module, `src/lib/confirmation/`, that rails call into. It never changes
payment status by itself: it calls the existing `markPaid()` only when a merchant
approves, and that call stays the single place an order becomes paid.

### Statuses

- **Payment status** stays the existing `OrderStatus` (PENDING, AWAITING_VERIFICATION,
  PAID, REFUNDED, CANCELLED, EXPIRED). Renaming it would break the public API, webhooks
  and every merchant integration, so the spec's names map onto it.
  "Failed" and "Disputed" become new values only when a provider can actually report
  them. None does today.
- **Confirmation status** is new and lives on the confirmation, not the order:
  NOT_REQUIRED, AWAITING_SUBMISSION, SUBMITTED, UNDER_REVIEW, INFO_REQUESTED,
  APPROVED, REJECTED, EXPIRED.

### Tables

The spec lists ten. The plan is eight, merging two into existing tables:

| Table | Notes |
|---|---|
| `confirmation_profiles` | one per (account, payment method key); points at its current version |
| `confirmation_profile_versions` | immutable; holds the field list, channel rules, instructions, expiry and templates as JSON. A new save makes a new version. |
| `confirmation_field_definitions` | **merged into the version JSON**: fields only ever change as a whole version, and a separate table would need copying on every save |
| `payment_confirmations` | one per order; pins the profile version used, holds confirmation status, idempotency key, expiry |
| `payment_confirmation_fields` | submitted values, one row per field per submission |
| `payment_evidence` | uploaded files: storage key, size, MIME type, sha256; never a public URL |
| `confirmation_events` | **merged into existing `order_events`**, which is already the audit trail the merchant sees |
| `notification_deliveries` | merchant notifications with attempts, status, error and a dedupe key |
| `merchant_channel_connections` | per-account Telegram bot / WhatsApp Business / email settings, secrets encrypted with the existing `encryptSecret` |
| `payment_audit_logs` | **merged into `order_events`** as above |

### Payment ID

A new `orders.paymentId` column: 16 characters, A–Z and 2–9 (no 0/O/1/I), from
`crypto.randomInt`, unique index, retry on collision. Existing orders are backfilled.
`Order.ref` stays, because merchants and buyers already quote it.
The buyer link remains the separate `nonce`, so the Payment ID alone opens nothing.

### Routes (adapted to existing conventions)

- Merchant settings: a server action on `/dashboard/methods/[key]/confirmation`, plus
  `GET/PUT /api/v1/methods/:key/confirmation` with the existing API keys
- Buyer: `POST /api/pay/:nonce/confirmation` (fields + idempotency key),
  `POST /api/pay/:nonce/evidence` (one file), `GET /api/pay/:nonce/status`.
  Keyed on the secret nonce, not the Payment ID, as the spec requires.
- Merchant inbox: `/dashboard/confirmations` (+ `/[id]`), and
  `GET /api/v1/confirmations`, `GET /api/v1/confirmations/:id`,
  `POST /api/v1/confirmations/:id/{approve,reject,request-information}`

## 4. Decisions needed before building

1. **Where uploaded receipts are stored.** Vercel has no disk. Options: Cloudflare R2
   (private bucket, signed links, 10 GB free; needs a bucket and an access key from
   you), Vercel Blob (paid on your plan), or the database (simplest, fine for a few
   thousand small images, grows the database bill).
2. **WhatsApp Business API.** Needs a Meta Business account, a verified number and
   per-message fees. Without it, WhatsApp stays a prefilled link, recorded as
   "channel opened", never "message sent".
3. **Build order.** Proposed in section 5.

## 5. Proposed phases

1. **Shipped 2026-12-15.** Payment ID, per-method profiles with versions, field builder, buyer form with
   required/optional fields, idempotent submission, saved input, statuses, inbox with
   approve / reject / request information, buyer status updates, audit.
2. **Shipped 2026-12-17.** Receipt upload with private storage and expiring links (after decision 1).
3. **Shipped 2026-12-18.** Notification delivery log with retries and dedupe; Telegram bot confirmations
   linked to the Payment ID. Every store email and Telegram alert goes through
   `src/lib/notifications/outbox.ts` (one row per store + event key + channel +
   recipient, body encrypted until sent, retried at 1 m / 5 m / 30 m / 2 h / 8 h by the
   sweep cron and on activity). Telegram approvals are opt-in per store: Approve and
   Reject buttons under the "payment reported" alert, each needing a confirming tap,
   accepted only from the store's private chat with its bot via a per-store webhook
   secret (`src/lib/notifications/telegram-bot.ts`). Log at `/dashboard/notifications/log`.
4. **Shipped 2026-12-18.** API documentation and the full acceptance test list:
   `/dashboard/developers/api` rendered from `src/lib/api-docs.ts` (checked against the
   routes by `npm run verify`), `npm run acceptance`, and docs/acceptance-tests.md.
   WhatsApp Business API not built (decision 2: not now).

Each phase ships on its own, with tests, an additive migration previewed against
production first, and a rollback (the previous release stays on the VPS, and every
migration only adds columns or tables).

## 6. Security rules carried through every phase

- A channel click, an upload or a well-formed TXID never marks anything paid.
- Approving manual evidence is an explicit merchant action, recorded with who and when.
- Every query is scoped to the account; files are served only through a signed,
  short-lived link checked against the account.
- Uploads: MIME sniffed from content, size capped, re-encoded images, PDFs served as
  downloads, never executed or inlined.
- Secrets encrypted at rest with the existing key.
