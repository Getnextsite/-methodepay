# ORBIT runbook

What to do when crypto payment watching misbehaves. ORBIT never holds money, so no problem here
loses funds: at worst a payment is found late, or a person has to match it by hand.

## Where things run

| Part | Where | Notes |
| --- | --- | --- |
| App (pages, checks, matching) | Vercel and the VPS (`/docker/methodepay`, service `app`) | Same database. |
| Worker | VPS, service `orbit-worker` | Calls `POST /api/cron/orbit` every 20 s while a payment is expected, every 30 min otherwise. Holds no state. |
| Housekeeping | `/api/cron/sweep` | Re-checks waiting payments, retries notifications, runs the health check. |

All work and locking is in the app, so the worker can be restarted, or run twice, at any time.

## Knowing something is wrong

- **Uptime monitor:** point a free monitor (for example UptimeRobot) at `https://<app host>/api/health/orbit`.
  It answers 200 while all is well and 503 when the worker has not reported for 40 minutes or reads keep failing.
  `worker: "never"` means no worker has ever run against this database: not an outage.
- **Alerts:** set `OPS_ALERT_EMAILS` (needs SMTP) or `OPS_TELEGRAM_BOT_TOKEN` and `OPS_TELEGRAM_CHAT_ID` on the app.
  One message when a problem starts, one when it is over. The check runs from the worker itself, buyers' payment
  pages and the housekeeping cron, so a stopped worker is still noticed.
- **Merchants** who find payments by themselves, and had a quote in the last day, are told when the worker
  stops and when it is back. Their Crypto payments screen shows a banner meanwhile.

## The worker stopped

Effect: payments are still found while the buyer keeps the payment page open, and buyers can paste a transaction
ID. Payments made after the buyer left wait, and are matched as soon as the worker runs again (it reads back from
where it stopped).

```sh
cd /docker/methodepay
docker compose ps                      # is orbit-worker up?
docker compose logs --tail 50 orbit-worker
docker compose up -d orbit-worker      # start it again
```

What the log lines mean:

- `200 {"watched":…,"nextMs":1800000}`: working, nothing expected. `nextMs: 20000`: a payment is expected.
- `failed: fetch failed`: the app was not reachable. Once, right after a deploy, is normal. Repeated: check `app`.
- `401`: `CRON_SECRET` differs between the app and the worker. Both read it from `/docker/methodepay/.env`.
- `503 CRON_SECRET is not set`: add it to `.env`, then `docker compose up -d`.
- `500`: an error in the app; see `docker compose logs --tail 100 app`.

## Pausing a network

`/platform` (see `PLATFORM_ADMIN_USER_IDS` in `.env.example`) shows the state of everything here, tests every source,
and can pause one network. Buyers then get the address without an exact amount and paste their transaction ID; amounts
already shown are still watched and paid. Resume it on the same screen.

## Reads keep failing

Effect: payments to the affected addresses are not found automatically. The buyer can paste the transaction ID,
which uses the same sources, so check them first.

1. Find which places fail: in the database, `SELECT id, "lastOkAt", "lastError" FROM crypto_scan_states WHERE
   "lastError" IS NOT NULL ORDER BY "lastOkAt";` The id is `network:address`.
2. A rate limit or an outage at a public source (see the source table in `orbit-crypto-plan.md`): it usually passes.
   For TRON, a free `TRONGRID_API_KEY` removes most limits. Your own node can be put first with `ORBIT_RPC_<NETWORK>`.
3. An address format no source understands: check the address in an explorer. Retire it under Payout addresses if
   it is wrong.
4. Run `npm run orbit:check` from `platform/`: it compares the registry with the live chains.

Settings are in `/docker/methodepay/.env` on the VPS and in the Vercel project; restart with `docker compose up -d`
or redeploy on Vercel.

## A payment was not matched

- Listed under Crypto payments, "Payments to check": the amount fitted no quote, could fit two, or came too late.
  An owner or admin picks the order; the transaction is read from the chain again, and one transaction pays one
  order only.
- "Part paid": the buyer was asked for the rest. After a day without it, the merchant decides.
- Not listed at all: the store does not find payments by itself, the ETH, BNB or POL came from inside a
  smart contract or went to an address that passes it on at once, or the payment was below the network's dust limit. The buyer can paste the transaction ID.

## Releases and rollback

- A release on the VPS keeps the previous one in `/docker/methodepay-prev`. To go back:
  `cd /docker && mv methodepay methodepay-bad && mv methodepay-prev methodepay && cd methodepay && docker compose up -d --build`.
- On Vercel, promote the previous deployment.
- Database changes ship with a backup in `/root/methodepay-backups/` and a rollback file in `docs/migrations/`.
  Restore a backup only after reading its rollback notes: payments recorded since would be lost from the database,
  though never from the chain.
