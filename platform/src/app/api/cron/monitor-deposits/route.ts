import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { monitorAllMerchantWallets } from '@/lib/custody/multi-operations';
import { env } from '@/lib/env';
import { safeEqual } from '@/lib/crypto';

/**
 * Monitor deposits for all merchants across all networks.
 * Supports: TRON, Ethereum, Polygon, Bitcoin, Solana, Base, Arbitrum
 * Called every 30 minutes via Vercel cron.
 *
 * GET /api/cron/monitor-deposits
 */
export async function GET(req: NextRequest) {
  // Verify cron secret
  const secret = process.env.CRON_SECRET ?? '';
  if (!secret || !safeEqual(req.headers.get('authorization')?.split(' ')[1] ?? '', secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!env.custody.autoDepositMonitoring) {
    return NextResponse.json(
      { status: 'disabled', message: 'Auto deposit monitoring is disabled' },
      { status: 200 }
    );
  }

  try {
    // Get all active custody accounts
    const custodyAccounts = await prisma.custodyAccount.findMany({
      where: { status: 'active' },
      include: { account: true },
    });

    const results = [];
    let totalWalletsMonitored = 0;
    let totalDepositsProcessed = 0;
    const allErrors: string[] = [];

    console.log(`[Cron] Starting deposit monitoring for ${custodyAccounts.length} merchants...`);

    for (const account of custodyAccounts) {
      try {
        // Monitor all wallets (all networks) for this merchant
        const walletResults = await monitorAllMerchantWallets(account.id);

        const depositCount = walletResults.reduce((sum, r) => sum + r.depositsProcessed, 0);
        totalWalletsMonitored += walletResults.length;
        totalDepositsProcessed += depositCount;

        results.push({
          custodyAccountId: account.id,
          merchantSlug: account.account.slug,
          walletsMonitored: walletResults.length,
          depositsProcessed: depositCount,
        });

        console.log(`[Cron] ${account.account.slug}: ${walletResults.length} wallets, ${depositCount} deposits`);
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : 'Unknown error';
        allErrors.push(`${account.id}: ${errorMsg}`);
        console.error(`[Cron] Error monitoring ${account.id}:`, error);
      }
    }

    console.log(`[Cron] Complete: ${totalWalletsMonitored} wallets, ${totalDepositsProcessed} deposits`);

    return NextResponse.json(
      {
        status: 'completed',
        timestamp: new Date().toISOString(),
        merchants: custodyAccounts.length,
        walletsMonitored: totalWalletsMonitored,
        depositsProcessed: totalDepositsProcessed,
        networksSupported: ['TRON', 'Ethereum', 'Polygon', 'Bitcoin', 'Solana', 'Base', 'Arbitrum'],
        errors: allErrors,
        details: results,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[Cron] Monitor deposits error:', error);
    return NextResponse.json(
      {
        status: 'error',
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
