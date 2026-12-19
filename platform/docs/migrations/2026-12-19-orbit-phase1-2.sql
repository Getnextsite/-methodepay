-- ORBIT phase 1, step 2 of 2. Run it only AFTER the new code is live everywhere
-- (Vercel and the VPS): the previous code saves addresses through this index.
DROP INDEX IF EXISTS "wallets_accountId_coin_network_key";
