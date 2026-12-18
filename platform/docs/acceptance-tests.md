# Acceptance tests: payment confirmations, notifications and API

Each requirement has an id. Where it says **suite**, the check runs in
`npm run acceptance` (scripts/acceptance.ts) with the same id. **verify** means
`npm run verify` (pure logic, no database). **e2e** means it was checked once by
hand against a full test stack when the phase shipped, and is not automated.

Run the suite on a local database only (it refuses any other):

```
npm run seed
npm run acceptance
```

It uses the seeded demo store, runs a fake Telegram server inside the process,
never contacts real services, and removes everything it created. Last run:
2026-12-18, 53 passed, 0 failed (run twice in a row, and once with rules
already set on the method, to prove cleanup).

## Rules per payment method

| Id | Requirement | How |
|---|---|---|
| R1 | Each manual method has its own rules; saving makes a new version | suite |
| R2 | Saving identical rules makes no new version | suite |
| R3 | Rules that ask the buyer for nothing are refused | suite, verify |
| R4 | A read-only API key cannot change rules | suite |
| R5 | A payment keeps the rules it started with after they change | suite |
| R6 | Field types, limits (8 fields, 720 h expiry, lengths) are enforced | verify |

## Payment ID

| Id | Requirement | How |
|---|---|---|
| P1 | Every manual payment gets a 16-character Payment ID (A–Z, 2–9, no 0/O/1/I) | suite, verify |
| P2 | The Payment ID alone opens nothing for buyers (pages and APIs need the secret link) | suite |
| P3 | The secret link shows the buyer the payment and confirmation status | suite |
| P4 | Older orders get a Payment ID | `npm run backfill:payment-ids`; any order without one also gets it when its payment page opens (`ensurePaymentId`) |

## Buyer confirmation

| Id | Requirement | How |
|---|---|---|
| B1 | Required fields must be filled; errors are per field | suite |
| B2 | Opening WhatsApp, email or Telegram is recorded as "opened", never "sent" | suite |
| B3 | Opening a channel never marks an order paid | suite |
| B4 | A complete submission puts the payment in front of the merchant | suite |
| B5 | The order then waits for verification; it is not paid | suite |
| B6 | The same submission sent twice (same idempotency key) is recorded once | suite |
| B7 | The typed reference reaches the order | suite |
| B8 | The buyer may correct a submission until the merchant opens it; then it is locked | suite |
| B9 | Without private storage, receipt uploads are refused and the option is hidden | suite |
| B10 | Typed values and attached files survive closing and reopening the page | e2e (browser; attachments re-checked 2026-12-17) |
| X1–X3 | After the deadline a submission is refused, shown as expired, and never paid | suite |

## Receipt uploads (needs R2 or another S3-compatible store)

Not in the suite, because it needs object storage. Checked e2e on 2026-12-17
against a signature-checking S3 server (16 checks) and in a phone-sized browser.

| Id | Requirement | How |
|---|---|---|
| U1 | File type is decided from its bytes: JPEG, PNG, WebP, PDF only (an HTML file renamed .png is refused) | e2e, verify |
| U2 | 4 MB per file, 3 per submission, 15 per payment | e2e, verify |
| U3 | A required upload must be attached | e2e |
| U4 | Files are private: only the store's signed-in team or API key can open them; the bucket refuses unsigned reads | e2e |
| U5 | Files are served with a sandbox CSP and nosniff; the API always serves them as downloads | e2e |
| U6 | The same receipt file on a second order flags it high risk | e2e |
| U7 | Large phone photos are shrunk in the browser before sending | e2e (4.9 MB → 548 KB) |
| U8 | Unsent uploads cannot be read, and another order's file cannot be attached | e2e |
| U9 | Files attached but never sent are deleted from storage after two days by the sweep; sent files are never touched, and a failed delete is retried | e2e |

## Merchant decisions

| Id | Requirement | How |
|---|---|---|
| M1–M2 | No key: 401. Read-only key cannot approve: 403 | suite |
| M3 | The inbox lists confirmations by status | suite |
| M4 | A confirmation can be fetched by id or Payment ID, with everything the buyer sent | suite |
| M5 | Amounts are in minor units, like the rest of the API | suite |
| M6 | Approving marks the order paid (the only way a confirmation does) | suite |
| M7 | Every decision records who made it and when | suite |
| M8 | Approving twice pays and delivers once | suite |
| M9 | A paid order cannot be rejected | suite |
| M10 | Rejecting needs a reason | suite |
| M11–M13 | Asking for more reopens the form, the buyer sees the question, and the answer arrives as a new submission | suite |
| M14 | Rejecting closes the confirmation and cancels the order | suite |
| M15 | The same actions work from the dashboard review page | e2e (browser) |

## Isolation and fraud

| Id | Requirement | How |
|---|---|---|
| I1–I2 | Another store cannot read or decide this store's confirmations | suite |
| F1 | A reference already used on another order flags the new one high risk | suite |

## Webhooks

| Id | Requirement | How |
|---|---|---|
| W1 | order.awaiting_verification when a buyer submits | suite |
| W2 | order.paid when approved | suite |
| W3 | order.cancelled when rejected (this event was listed but never sent before 2026-12-18) | suite |
| W4 | Every documented event is actually sent somewhere in the code | verify |

## Notifications

| Id | Requirement | How |
|---|---|---|
| N1 | Every store email and Telegram message is logged | suite |
| N2 | A temporary failure is retried (1 min, 5 min, 30 min, 2 h, 8 h) | suite, verify |
| N3 | A waiting message is stored encrypted | suite |
| N4 | The same message is never sent twice | suite (and e2e: six concurrent sends → one email) |
| N5 | A message goes out on retry, and its content is deleted once sent | suite |
| N6 | A refusal (blocked bot, rejected address) fails at once, with the reason | suite, verify |
| N7 | Two workers retrying at once send each message once | e2e (phase 3) |
| N8 | Telegram's retry-after is respected | e2e, verify |

## Telegram approvals

| Id | Requirement | How |
|---|---|---|
| T1 | When approvals are on, the payment alert carries Approve and Reject buttons | suite |
| T2–T3 | Taps from anyone but the store's private chat, or from a group, are refused | suite |
| T4 | The first tap only asks; a second, confirming tap acts | suite |
| T5 | The confirming tap approves through the same path as the dashboard | suite |
| T6 | The webhook refuses calls without this store's secret | suite |
| T7 | With approvals off, taps are refused | suite |
| T8 | Another store's bot cannot decide this store's payments | e2e (phase 3) |

## API documentation

| Id | Requirement | How |
|---|---|---|
| D1 | Every /api/v1 endpoint is documented, and nothing documented is missing | verify |
| D2 | Documented path parameters match the routes | verify |
| D3 | Webhook events in the docs match the events merchants can subscribe to | verify |

The reference is at Dashboard → Developers → API reference
(`/dashboard/developers/api`), rendered from `src/lib/api-docs.ts`.

## Built differently from the plan, or not built

- **File links.** The plan said "signed, short-lived links". Files are instead
  served only through routes that check the signed-in team or API key on every
  request, so a link cannot leak and keep working. Same protection, no expiry
  to manage.
- **Image re-encoding.** Not done on the server. Images are shrunk in the
  browser, the type is checked from the bytes, and files are only ever served
  with a sandbox CSP and nosniff, as downloads through the API.
- **WhatsApp Business API.** Not built, by decision (2026-12-15). WhatsApp
  stays a prefilled link, recorded as "opened", never as "sent".
- **Payment statuses "Failed" and "Disputed".** Not added: no connected
  provider reports them yet.
