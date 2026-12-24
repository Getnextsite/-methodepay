/**
 * The public API reference, as data. The docs page renders it, and
 * `npm run verify` checks it against the route files under src/app/api/v1,
 * so an endpoint cannot be added, removed or renamed without the docs
 * following.
 */

export type ApiParam = {
  name: string;
  in: 'path' | 'query' | 'body';
  type: string;
  required?: boolean;
  description: string;
};

export type ApiError = { status: number; code: string; when: string };

export type ApiEndpoint = {
  /** Anchor on the docs page. */
  id: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** As shown to developers, after /api/v1. */
  path: string;
  /** The route folder under src/app/api/v1, for the docs check. */
  route: string;
  scope: 'read' | 'write';
  title: string;
  description: string;
  params?: ApiParam[];
  body?: string;
  response: string;
  errors?: ApiError[];
};

export type ApiSection = { id: string; title: string; intro: string; endpoints: ApiEndpoint[] };

const CRYPTO_EXAMPLE = `{
  "order_id": "cmxs0d1q2000308l4f2k9a1b3",
  "order_ref": "ATL-9K2X7Q",
  "order_status": "PAID",
  "order_amount": "25.00",
  "currency": "USD",
  "state": "confirmed",
  "coin": "USDT",
  "network": "tron",
  "network_name": "TRON",
  "address": "TNXoiAJ3dct8Fjg4M9fkLFh9S2v9TXc32G",
  "amount_asked": "25.0413",
  "amount_received": "25.0413",
  "over_by": null,
  "short_by": null,
  "rate": "0.99835",
  "quote_expires_at": null,
  "note": null,
  "payments": [
    { "txid": "9c1b…e4", "amount": "25.0413", "status": "confirmed", "explorer_url": "https://tronscan.org/#/transaction/9c1b…e4", "at": "2026-12-20T14:03:11.000Z" }
  ],
  "amount_refunded": null,
  "refunds": []
}`;

const ORDER_EXAMPLE = `{
  "id": "cmxs0d1q2000308l4f2k9a1b3",
  "ref": "ATL-9K2X7Q",
  "payment_id": "VK926YHH8B8JQ58M",
  "status": "PAID",
  "amount": 12900,
  "discount": 0,
  "shipping": 0,
  "currency": "USD",
  "payment_method": "bank_transfer",
  "payment_reference": "TRX-55120",
  "txid": null,
  "coupon_code": null,
  "custom_fields": { "Which size do you want?": "Medium" },
  "buyer": { "name": "Sam Lee", "email": "sam@example.com", "phone": null, "country": "FR", "city": null },
  "product": { "id": "cmxrxxkg5000z142310wv2xqt", "name": "Atlas Pro — annual licence", "slug": "pro-licence" },
  "quantity": 1,
  "variant": { "id": "cmy1k2x9d0001l404q8w3e5r7", "name": "Team" },
  "payment_link": null,
  "service_expires_at": "2027-12-18T10:04:00.000Z",
  "delivered_at": "2026-12-18T10:04:02.000Z",
  "created_at": "2026-12-18T09:51:40.000Z"
}`;

const CONFIRMATION_EXAMPLE = `{
  "id": "cmxrzkeap003sgux3e7bls0xf",
  "payment_id": "VK926YHH8B8JQ58M",
  "order_ref": "ATL-9K2X7Q",
  "payment_status": "AWAITING_VERIFICATION",
  "confirmation_status": "SUBMITTED",
  "amount": 12900,
  "currency": "USD",
  "payment_method": "bank_transfer",
  "customer": { "name": "Sam Lee", "email": "sam@example.com" },
  "reference": "TRX-55120",
  "channels_opened": ["whatsapp"],
  "submission": 1,
  "fields": [
    { "submission": 1, "key": "reference", "label": "Bank reference", "type": "reference", "value": "TRX-55120" }
  ],
  "files": [
    { "id": "k3n9x0c2v8b7m6l5k4j3h2g1", "submission": 1, "name": "receipt.png", "type": "image/png", "size": 48211,
      "url": "/api/v1/confirmations/cmxrzkeap003sgux3e7bls0xf/files/k3n9x0c2v8b7m6l5k4j3h2g1" }
  ],
  "rules": { "fields": [ … ], "channels": { "whatsapp": "optional", "email": "off", "telegram": "off" },
             "upload": "optional", "rule": "any", "instructions": "", "expiryHours": 48, "messageTemplate": "" },
  "information_requested": null,
  "decision": null,
  "submitted_at": "2026-12-18T09:58:12.000Z",
  "expires_at": "2026-12-20T09:51:40.000Z",
  "created_at": "2026-12-18T09:51:40.000Z",
  "updated_at": "2026-12-18T09:58:12.000Z"
}`;

const RULES_EXAMPLE = `{
  "fields": [
    { "key": "reference", "label": "Bank reference", "type": "reference", "required": true, "help": "As shown on your statement" },
    { "key": "paid_on", "label": "Payment date", "type": "date", "required": false, "help": "" }
  ],
  "channels": { "whatsapp": "optional", "email": "off", "telegram": "off" },
  "upload": "required",
  "rule": "all",
  "instructions": "Pay to the IBAN above, then send the form.",
  "expiryHours": 48,
  "messageTemplate": ""
}`;

const AUTH_ERRORS: ApiError[] = [{ status: 401, code: 'unauthorized', when: 'Missing or revoked key, or the plan has no API access.' }];
const WRITE_ERRORS: ApiError[] = [...AUTH_ERRORS, { status: 403, code: 'forbidden', when: 'The key is read-only.' }];

export const API_SECTIONS: ApiSection[] = [
  {
    id: 'account',
    title: 'Account',
    intro: 'Check a key and see what it can do.',
    endpoints: [
      {
        id: 'ping',
        method: 'GET',
        path: '/ping',
        route: 'ping',
        scope: 'read',
        title: 'Check a key',
        description: 'The cheapest call: proves the key works and returns the store, plan and the key’s scopes.',
        response: `{
  "ok": true,
  "account": { "id": "cmx…", "name": "Atlas Digital", "slug": "atlas-digital" },
  "plan": { "tier": "pro", "label": "Professional", "products": 50, "seats": 3, "webhooks": 5 },
  "scopes": ["read", "write"]
}`,
        errors: AUTH_ERRORS,
      },
      {
        id: 'stats',
        method: 'GET',
        path: '/stats',
        route: 'stats',
        scope: 'read',
        title: 'Store totals',
        description: 'Revenue and order counts: all time, the last 30 days, and by payment method.',
        response: `{
  "data": {
    "revenue_all_time": 1290000,
    "orders_total": 214,
    "orders_paid": 180,
    "orders_awaiting_verification": 3,
    "products": 6,
    "last_30_days": { "revenue": 154800, "paid_orders": 12 },
    "by_method": [ { "method": "bank_transfer", "orders": 90, "revenue": 774000 } ]
  }
}`,
        errors: AUTH_ERRORS,
      },
    ],
  },
  {
    id: 'orders',
    title: 'Orders',
    intro: 'Orders are addressed by their reference (for example ATL-9K2X7Q). Status is one of PENDING, AWAITING_VERIFICATION, PAID, REFUNDED, CANCELLED, EXPIRED.',
    endpoints: [
      {
        id: 'orders-list',
        method: 'GET',
        path: '/orders',
        route: 'orders',
        scope: 'read',
        title: 'List orders',
        description: 'Newest first, with cursor pagination: pass the previous page’s next_cursor as starting_after.',
        params: [
          { name: 'status', in: 'query', type: 'string', description: 'Only orders with this status.' },
          { name: 'email', in: 'query', type: 'string', description: 'Only this buyer’s orders.' },
          { name: 'limit', in: 'query', type: 'integer', description: '1 to 100. Default 50.' },
          { name: 'starting_after', in: 'query', type: 'string', description: 'An order id from next_cursor.' },
        ],
        response: `{ "data": [ ${ORDER_EXAMPLE.replace(/\n/g, '\n  ')} ], "has_more": true, "next_cursor": "cmxs0d1q2000308l4f2k9a1b3" }`,
        errors: AUTH_ERRORS,
      },
      {
        id: 'orders-get',
        method: 'GET',
        path: '/orders/{ref}',
        route: 'orders/[ref]',
        scope: 'read',
        title: 'Get an order',
        description: 'One order by its reference.',
        params: [{ name: 'ref', in: 'path', type: 'string', required: true, description: 'The order reference.' }],
        response: `{ "data": ${ORDER_EXAMPLE} }`,
        errors: [...AUTH_ERRORS, { status: 404, code: 'not_found', when: 'No order with that reference in this store.' }],
      },
      {
        id: 'orders-paid',
        method: 'POST',
        path: '/orders/{ref}/paid',
        route: 'orders/[ref]/paid',
        scope: 'write',
        title: 'Mark an order paid',
        description:
          'For your own reconciliation: marks the order paid and delivers it. Safe to repeat — a second call returns the order with already_paid: true and delivers nothing twice.',
        params: [
          { name: 'ref', in: 'path', type: 'string', required: true, description: 'The order reference.' },
          { name: 'txid', in: 'body', type: 'string', description: 'A transaction id to record.' },
          { name: 'note', in: 'body', type: 'string', description: 'Shown in the order’s history.' },
        ],
        body: `{ "txid": "0x8f…c21", "note": "Matched in bank export" }`,
        response: `{ "data": { …order, "status": "PAID" }, "already_paid": false }`,
        errors: [
          ...WRITE_ERRORS,
          { status: 404, code: 'not_found', when: 'No order with that reference.' },
          { status: 409, code: 'conflict', when: 'The order was refunded.' },
        ],
      },
      {
        id: 'orders-refund',
        method: 'POST',
        path: '/orders/{ref}/refund',
        route: 'orders/[ref]/refund',
        scope: 'write',
        title: 'Record a refund',
        description:
          'Marks the order refunded and, unless notify is false, emails the buyer. It does not move money: send the refund from your own processor or wallet.',
        params: [
          { name: 'ref', in: 'path', type: 'string', required: true, description: 'The order reference.' },
          { name: 'reason', in: 'body', type: 'string', description: 'Included in the buyer’s email.' },
          { name: 'notify', in: 'body', type: 'boolean', description: 'Email the buyer. Default true.' },
          { name: 'override', in: 'body', type: 'boolean', description: 'Refund even if your refund rules (Fraud & risk) say no. Default false.' },
        ],
        body: `{ "reason": "Duplicate order", "notify": true }`,
        response: `{ "data": { …order, "status": "REFUNDED" }, "note": "Recorded and the buyer notified. Issue the actual refund in your processor or wallet — MethodePay never holds the funds." }`,
        errors: [
          ...WRITE_ERRORS,
          { status: 404, code: 'not_found', when: 'No order with that reference.' },
          { status: 409, code: 'refund_rule', when: 'Your own refund rules block it and override is not true.' },
        ],
      },
    ],
  },
  {
    id: 'crypto',
    title: 'Crypto payments',
    intro:
      'Payments MethodePay found on the blockchain for your orders, when your store finds payments by themselves (Payout addresses, Automatic verification). Amounts are strings in the coin itself, and a coin is always given with its network. state is waiting (a quote is shown), part_paid (the buyer was asked for the rest), detected (seen, waiting for confirmations), confirmed, to_check (left for you to decide) or none. The money goes straight to your own wallets.',
    endpoints: [
      {
        id: 'crypto-list',
        method: 'GET',
        path: '/crypto/payments',
        route: 'crypto/payments',
        scope: 'read',
        title: 'List crypto payments',
        description: 'Orders paid, or being paid, in crypto. Newest first, with cursor pagination.',
        params: [
          { name: 'state', in: 'query', type: 'string', description: 'all (default), paid, confirming, waiting or to_check.' },
          { name: 'limit', in: 'query', type: 'integer', description: '1 to 100. Default 50.' },
          { name: 'starting_after', in: 'query', type: 'string', description: 'An order_id from next_cursor.' },
        ],
        response: `{ "data": [ ${CRYPTO_EXAMPLE.replace(/\n/g, '\n  ')} ], "has_more": false, "next_cursor": null }`,
        errors: [...AUTH_ERRORS, { status: 400, code: 'bad_request', when: 'state is not one of the values above.' }],
      },
      {
        id: 'crypto-get',
        method: 'GET',
        path: '/crypto/payments/{ref}',
        route: 'crypto/payments/[ref]',
        scope: 'read',
        title: 'Get an order’s crypto payment',
        description: 'Everything seen for one order: the amount asked, each transaction, and what is over or short.',
        params: [{ name: 'ref', in: 'path', type: 'string', required: true, description: 'The order reference.' }],
        response: `{ "data": ${CRYPTO_EXAMPLE} }`,
        errors: [...AUTH_ERRORS, { status: 404, code: 'not_found', when: 'No order with that reference in this store.' }],
      },
      {
        id: 'crypto-ledger',
        method: 'GET',
        path: '/crypto/ledger',
        route: 'crypto/ledger',
        scope: 'read',
        title: 'Read the crypto ledger',
        description:
          'Every confirmed crypto payment, oldest first, one line per transaction. Lines are never changed or removed, so an accounting import can resume from the last id it saw. value is the share of the order this payment stands for.',
        params: [
          { name: 'since', in: 'query', type: 'string', description: 'Only lines from this date or time on, such as 2026-12-01.' },
          { name: 'limit', in: 'query', type: 'integer', description: '1 to 500. Default 100.' },
          { name: 'starting_after', in: 'query', type: 'string', description: 'A line id from next_cursor.' },
        ],
        response: `{
  "data": [
    { "id": "cmy1l2a3b000108l4e7k2c9d1", "at": "2026-12-20T14:05:40.000Z", "order_ref": "ATL-9K2X7Q", "coin": "USDT", "network": "tron", "network_name": "TRON", "amount": "25.0413", "address": "TNXoiAJ3dct8Fjg4M9fkLFh9S2v9TXc32G", "txid": "9c1b…e4", "explorer_url": "https://tronscan.org/#/transaction/9c1b…e4", "value": "25.00", "currency": "USD", "rate": "0.99835" }
  ],
  "has_more": false,
  "next_cursor": null
}`,
        errors: [...AUTH_ERRORS, { status: 400, code: 'bad_request', when: 'since is not a date.' }],
      },
      {
        id: 'crypto-refund',
        method: 'POST',
        path: '/crypto/payments/{ref}/refund',
        route: 'crypto/payments/[ref]/refund',
        scope: 'write',
        title: 'Record a crypto refund',
        description:
          'After you send money back from your own wallet: MethodePay checks on the blockchain that the transaction sent the order’s coin, on its network, to the address given, then adds a negative line to the ledger. With whole_order (the default) the order is marked refunded and the buyer told, as with /orders/{ref}/refund; with whole_order: false it stays paid, for example when you return what a buyer sent too much. Safe to repeat. MethodePay never sends money.',
        params: [
          { name: 'ref', in: 'path', type: 'string', required: true, description: 'The order reference.' },
          { name: 'txid', in: 'body', type: 'string', required: true, description: 'The refund’s transaction ID.' },
          { name: 'to', in: 'body', type: 'string', required: true, description: 'The address it was sent to. Not one of your payout addresses.' },
          { name: 'whole_order', in: 'body', type: 'boolean', description: 'Default true. false records part of a refund and leaves the order paid.' },
          { name: 'reason', in: 'body', type: 'string', description: 'Included in the email to the buyer.' },
          { name: 'notify', in: 'body', type: 'boolean', description: 'Email the buyer (default true).' },
          { name: 'override', in: 'body', type: 'boolean', description: 'Refund despite your own refund rules.' },
        ],
        body: `{ "txid": "4e7f…a2", "to": "TJRabPrwbZy45sbavfcjinPJC18kjpRTv8", "whole_order": true, "reason": "Out of stock" }`,
        response: `{ "data": ${CRYPTO_EXAMPLE.replace('"amount_refunded": null', '"amount_refunded": "25.0413"')}, "already_recorded": false }`,
        errors: [
          ...AUTH_ERRORS,
          { status: 403, code: 'forbidden', when: 'The key is read-only.' },
          { status: 404, code: 'not_found', when: 'No order with that reference in this store.' },
          { status: 409, code: 'refund_rule', when: 'Your own refund rules block it and override is not true.' },
          { status: 422, code: 'refund_not_verified', when: 'The transaction is not confirmed yet, does not send the order’s coin to that address, is one of the order’s payments, or is recorded for another order.' },
        ],
      },
    ],
  },
  {
    id: 'confirmations',
    title: 'Payment confirmations',
    intro:
      'When a buyer pays by a manual method (bank transfer, mobile money, crypto sent by hand…), they confirm it with the details, channels and receipts that method asks for. Each order has at most one confirmation. Status moves AWAITING_SUBMISSION → SUBMITTED → UNDER_REVIEW → APPROVED or REJECTED, with INFO_REQUESTED when you ask for more, and EXPIRED when the buyer runs out of time. Approving is the only way a confirmation marks an order paid.',
    endpoints: [
      {
        id: 'confirmations-list',
        method: 'GET',
        path: '/confirmations',
        route: 'confirmations',
        scope: 'read',
        title: 'List confirmations',
        description: 'Most recently updated first. Lists leave out fields and files; get one confirmation for those.',
        params: [
          { name: 'status', in: 'query', type: 'string', description: 'One of the statuses above. Unknown values are refused.' },
          { name: 'limit', in: 'query', type: 'integer', description: '1 to 100. Default 50.' },
          { name: 'cursor', in: 'query', type: 'string', description: 'The previous page’s next_cursor.' },
        ],
        response: `{ "data": [ { …confirmation without fields and files } ], "next_cursor": null }`,
        errors: [...AUTH_ERRORS, { status: 400, code: 'bad_request', when: 'Unknown status.' }],
      },
      {
        id: 'confirmations-get',
        method: 'GET',
        path: '/confirmations/{id}',
        route: 'confirmations/[id]',
        scope: 'read',
        title: 'Get a confirmation',
        description:
          'Everything the buyer sent, every submission included, and the rules they were shown (as they were at the time, even if you have changed them since). Accepts the confirmation id or the 16-character Payment ID.',
        params: [{ name: 'id', in: 'path', type: 'string', required: true, description: 'Confirmation id or Payment ID.' }],
        response: `{ "data": ${CONFIRMATION_EXAMPLE} }`,
        errors: [...AUTH_ERRORS, { status: 404, code: 'not_found', when: 'No confirmation with that id in this store.' }],
      },
      {
        id: 'confirmations-action',
        method: 'POST',
        path: '/confirmations/{id}/{action}',
        route: 'confirmations/[id]/[action]',
        scope: 'write',
        title: 'Approve, reject or ask for more',
        description:
          'action is approve, reject or request-information. approve marks the order paid and delivers it (repeating it does nothing more). reject cancels the order and emails the buyer your note. request-information emails the buyer your question and reopens the form. Each is recorded against the API key.',
        params: [
          { name: 'id', in: 'path', type: 'string', required: true, description: 'The confirmation id.' },
          { name: 'action', in: 'path', type: 'string', required: true, description: 'approve, reject or request-information.' },
          { name: 'note', in: 'body', type: 'string', description: 'Required to reject or request information; up to 1,000 characters.' },
        ],
        body: `{ "note": "The transfer has not arrived. Please send your bank's receipt." }`,
        response: `{ "data": { …confirmation, "confirmation_status": "INFO_REQUESTED" } }`,
        errors: [
          ...WRITE_ERRORS,
          { status: 400, code: 'bad_request', when: 'A note is missing where one is required.' },
          { status: 404, code: 'not_found', when: 'Unknown confirmation or action.' },
          { status: 409, code: 'conflict', when: 'Already decided, expired, or the order is closed (for example rejecting a paid order).' },
        ],
      },
      {
        id: 'confirmations-file',
        method: 'GET',
        path: '/confirmations/{id}/files/{fileId}',
        route: 'confirmations/[id]/files/[fileId]',
        scope: 'read',
        title: 'Download a receipt',
        description:
          'The file itself (JPEG, PNG, WebP or PDF), always as a download. Use the url from the confirmation’s files list. Only files the buyer actually sent are available.',
        params: [
          { name: 'id', in: 'path', type: 'string', required: true, description: 'The confirmation id.' },
          { name: 'fileId', in: 'path', type: 'string', required: true, description: 'The file id.' },
        ],
        response: `200 OK
Content-Type: image/png
Content-Disposition: attachment; filename="receipt.png"

<file bytes>`,
        errors: [...AUTH_ERRORS, { status: 404, code: 'not_found', when: 'No such file for this store, or not sent yet.' }],
      },
      {
        id: 'method-rules-get',
        method: 'GET',
        path: '/methods/{key}/confirmation',
        route: 'methods/[key]/confirmation',
        scope: 'read',
        title: 'Get a method’s confirmation rules',
        description:
          'What buyers paying by this method are asked for. version 0 means the method still uses the store’s defaults. key is a manual method key such as bank_transfer or manual_1.',
        params: [{ name: 'key', in: 'path', type: 'string', required: true, description: 'The payment method key.' }],
        response: `{ "data": { "method": "bank_transfer", "version": 3, "uses_store_defaults": false, "rules": ${RULES_EXAMPLE.replace(/\n/g, '\n    ')} } }`,
        errors: [...AUTH_ERRORS, { status: 404, code: 'not_found', when: 'The method does not take manual confirmations.' }],
      },
      {
        id: 'method-rules-put',
        method: 'PUT',
        path: '/methods/{key}/confirmation',
        route: 'methods/[key]/confirmation',
        scope: 'write',
        title: 'Change a method’s confirmation rules',
        description:
          'Saves the rules as a new version. Payments already started keep the version they began with. Field types: reference, txid, text, email, phone, date, amount, instructions. Each requirement (channels, upload) is off, optional or required. rule is any (one completed route is enough) or all. At most 8 fields; expiryHours 0 to 720 (0 = no limit). upload stays off while the store has no private file storage.',
        params: [{ name: 'key', in: 'path', type: 'string', required: true, description: 'The payment method key.' }],
        body: RULES_EXAMPLE,
        response: `{ "data": { "method": "bank_transfer", "version": 4, "changed": true, "rules": { … } } }`,
        errors: [
          ...WRITE_ERRORS,
          { status: 400, code: 'bad_request', when: 'The body is not a JSON object.' },
          { status: 404, code: 'not_found', when: 'The method does not take manual confirmations.' },
          { status: 422, code: 'invalid_rules', when: 'The rules ask the buyer for nothing, or break a limit. The message says which.' },
        ],
      },
    ],
  },
  {
    id: 'catalog',
    title: 'Products, coupons and customers',
    intro: 'Prices you send are in major units ("49.00" or 49); prices you receive are in minor units (4900).',
    endpoints: [
      {
        id: 'products-list',
        method: 'GET',
        path: '/products',
        route: 'products',
        scope: 'read',
        title: 'List products',
        description: 'Newest first, with each product’s checkout link.',
        params: [
          { name: 'active', in: 'query', type: 'boolean', description: 'true or false to filter.' },
          { name: 'limit', in: 'query', type: 'integer', description: '1 to 100. Default 50.' },
        ],
        response: `{
  "data": [ {
    "id": "cmxrxxkg5000z142310wv2xqt", "name": "Atlas Pro — annual licence", "slug": "pro-licence",
    "description": null, "price": 12900, "currency": "USD", "active": true, "type": "DIGITAL",
    "duration_days": 365, "stock": null, "max_quantity": 1, "variant_label": "Plan",
    "variants": [ { "id": "cmy1…", "name": "Team", "price": 24900, "stock": null, "active": true } ], "image_url": null,
    "checkout_url": "https://app.methodepay.com/c/atlas-digital/pro-licence",
    "created_at": "2026-11-02T08:00:00.000Z"
  } ],
  "has_more": false
}`,
        errors: AUTH_ERRORS,
      },
      {
        id: 'products-create',
        method: 'POST',
        path: '/products',
        route: 'products',
        scope: 'write',
        title: 'Create a product',
        description: 'Returns 201 with the product. The slug is made unique if taken.',
        params: [
          { name: 'name', in: 'body', type: 'string', required: true, description: 'Up to 190 characters.' },
          { name: 'price', in: 'body', type: 'string | number', required: true, description: 'Major units, e.g. "49.00".' },
          { name: 'currency', in: 'body', type: 'string', description: 'ISO code. Default USD.' },
          { name: 'type', in: 'body', type: 'string', description: 'DIGITAL (default) or PHYSICAL.' },
          { name: 'description', in: 'body', type: 'string', description: 'Shown on the checkout.' },
          { name: 'slug', in: 'body', type: 'string', description: 'For the checkout URL.' },
          { name: 'image_url', in: 'body', type: 'string', description: 'https URL.' },
          { name: 'active', in: 'body', type: 'boolean', description: 'Default true.' },
          { name: 'duration_days', in: 'body', type: 'integer', description: 'Access period for subscriptions; 0 for none.' },
          { name: 'delivery_file_url', in: 'body', type: 'string', description: 'Download link sent when paid.' },
          { name: 'delivery_access_code', in: 'body', type: 'string', description: 'Licence key or code sent when paid; stored encrypted.' },
          { name: 'stock', in: 'body', type: 'integer', description: 'Turns on stock tracking.' },
          { name: 'max_quantity', in: 'body', type: 'integer', description: 'The most one order can hold, 1 to 1000. Default 1. Products with an access period are always sold one at a time.' },
          { name: 'variant_label', in: 'body', type: 'string', description: 'What the options are called on the checkout, e.g. "Size".' },
          { name: 'variants', in: 'body', type: 'array', description: 'Up to 50 options: { name, price, stock, active }. Without a price, the product’s price applies. A stock on any of them turns on stock tracking.' },
        ],
        body: `{ "name": "Starter pack", "price": "19.00", "currency": "EUR", "delivery_file_url": "https://files.example.com/starter.zip" }`,
        response: `{ "data": { …product } }`,
        errors: [
          ...WRITE_ERRORS,
          { status: 400, code: 'bad_request', when: 'The body is not valid JSON.' },
          { status: 402, code: 'plan_limit_reached', when: 'The plan’s product limit is reached.' },
          { status: 422, code: 'validation_failed', when: 'A field is missing or invalid. The message lists them.' },
        ],
      },
      {
        id: 'coupons-list',
        method: 'GET',
        path: '/coupons',
        route: 'coupons',
        scope: 'read',
        title: 'List coupons',
        description: 'Up to 200, newest first. value is a whole percent for PERCENT, minor units for FIXED.',
        response: `{ "data": [ { "code": "LAUNCH20", "type": "PERCENT", "value": 20, "usage_limit": 100, "usage_count": 12, "active": true, "expires_at": null } ] }`,
        errors: AUTH_ERRORS,
      },
      {
        id: 'coupons-upsert',
        method: 'POST',
        path: '/coupons',
        route: 'coupons',
        scope: 'write',
        title: 'Create or update a coupon',
        description: 'Keyed by code: sending an existing code updates it. Returns 201.',
        params: [
          { name: 'code', in: 'body', type: 'string', required: true, description: 'Letters, digits, - and _; stored upper-case.' },
          { name: 'type', in: 'body', type: 'string', description: 'PERCENT (default) or FIXED.' },
          { name: 'value', in: 'body', type: 'string | number', required: true, description: 'Percent 1–100, or a fixed amount in major units.' },
          { name: 'usage_limit', in: 'body', type: 'integer', description: '0 for unlimited.' },
          { name: 'expires_at', in: 'body', type: 'string', description: 'ISO 8601 date-time.' },
          { name: 'active', in: 'body', type: 'boolean', description: 'Default true.' },
        ],
        body: `{ "code": "LAUNCH20", "type": "PERCENT", "value": 20, "usage_limit": 100 }`,
        response: `{ "data": { "code": "LAUNCH20", "type": "PERCENT", "value": 20, "usage_limit": 100, "usage_count": 0, "active": true, "expires_at": null } }`,
        errors: [
          ...WRITE_ERRORS,
          { status: 400, code: 'bad_request', when: 'The body is not valid JSON.' },
          { status: 422, code: 'validation_failed', when: 'Bad code or value.' },
        ],
      },
      {
        id: 'customers-list',
        method: 'GET',
        path: '/customers',
        route: 'customers',
        scope: 'read',
        title: 'Top customers',
        description: 'Buyers ranked by what they have paid, with their latest name and country.',
        params: [{ name: 'limit', in: 'query', type: 'integer', description: '1 to 200. Default 50.' }],
        response: `{ "data": [ { "email": "sam@example.com", "name": "Sam Lee", "country": "FR", "orders": 4, "paid_orders": 3, "lifetime_value": 38700, "last_paid_order_at": "2026-12-18T09:51:40.000Z" } ], "has_more": false }`,
        errors: AUTH_ERRORS,
      },
      {
        id: 'subscriptions-list',
        method: 'GET',
        path: '/subscriptions',
        route: 'subscriptions',
        scope: 'read',
        title: 'List subscriptions',
        description: 'Paid orders for products with an access period, soonest expiry first.',
        params: [
          { name: 'bucket', in: 'query', type: 'string', description: 'active (default), expiring (within 7 days), expired or all.' },
          { name: 'limit', in: 'query', type: 'integer', description: '1 to 200. Default 50.' },
        ],
        response: `{ "data": [ { "order_ref": "ATL-9K2X7Q", "customer": { "name": "Sam Lee", "email": "sam@example.com" },
    "product": { "id": "cmx…", "name": "Atlas Pro", "slug": "pro-licence", "durationDays": 365 },
    "amount": 12900, "currency": "USD", "state": "ACTIVE", "expires_at": "2027-12-18T10:04:00.000Z", "days_left": 365,
    "renew_url": "https://app.methodepay.com/renew/ATL-9K2X7Q" } ],
  "bucket": "active", "has_more": false }`,
        errors: AUTH_ERRORS,
      },
    ],
  },
];

export type WebhookEventDoc = { event: string; when: string; data: string };

/** Must match WEBHOOK_EVENTS in lib/webhooks.ts (checked by npm run verify). */
export const WEBHOOK_EVENT_DOCS: WebhookEventDoc[] = [
  { event: 'order.created', when: 'A buyer starts a checkout.', data: 'The order' },
  { event: 'order.awaiting_verification', when: 'A buyer reports a manual payment (their confirmation is complete). Not paid yet.', data: 'The order' },
  { event: 'order.paid', when: 'The order is paid: by a provider, or approved by you, your team, Telegram or the API.', data: 'The order' },
  { event: 'order.refunded', when: 'A refund is recorded.', data: 'The order' },
  { event: 'order.cancelled', when: 'The order is cancelled, including when you reject a buyer’s payment confirmation.', data: 'The order' },
  { event: 'order.shipped', when: 'Tracking is added to a physical order.', data: '{ ref, carrier, tracking_number }' },
  { event: 'subscription.expiring', when: 'A renewal reminder is sent to the buyer.', data: '{ order_ref, customer, product, days_left }' },
  { event: 'subscription.expired', when: 'Access has ended.', data: '{ order_ref, customer, product }' },
  { event: 'crypto.payment_detected', when: 'A crypto payment for an order was seen on the blockchain. Not paid yet: it waits for confirmations.', data: 'The crypto payment' },
  { event: 'crypto.payment_partial', when: 'Part of the amount arrived. The buyer was asked for the rest.', data: 'The crypto payment' },
  { event: 'crypto.payment_confirmed', when: 'The payment is final and recorded in the ledger (order.paid follows when your store pays orders automatically). over_by tells you if the buyer sent too much.', data: 'The crypto payment' },
  { event: 'crypto.payment_review', when: 'A payment was left for you to decide: a second payment, a part whose rest never came, or one that failed its checks.', data: 'The crypto payment' },
  { event: 'crypto.refund_recorded', when: 'A refund you sent was checked on the blockchain and recorded (see refunds in the payment).', data: 'The crypto payment' },
];

export const WEBHOOK_VERIFY_EXAMPLE = `import crypto from 'node:crypto';

// raw: the request body exactly as received (a string, before JSON.parse)
export function verify(raw, header, secret) {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const signed = crypto.createHmac('sha256', secret).update(\`\${parts.t}.\${raw}\`).digest('hex');
  const given = Buffer.from(parts.v1 ?? '');
  const fresh = Math.abs(Date.now() / 1000 - Number(parts.t)) < 300; // refuse replays
  return fresh && given.length === signed.length && crypto.timingSafeEqual(Buffer.from(signed), given);
}`;
