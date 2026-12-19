import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from './db';

/** Who changed what in a store. Append-only: nothing in the app edits or deletes these. */
export type AuditEntry = { action: string; target: string; note: string; detail?: Prisma.InputJsonObject };

export function auditRow(accountId: string, actor: string, e: AuditEntry): Prisma.AuditLogCreateManyInput {
  return { accountId, actor, action: e.action, target: e.target, note: e.note, detail: e.detail ?? {} };
}

export async function recentAudit(accountId: string, actionPrefix: string, take = 15) {
  return prisma.auditLog.findMany({
    where: { accountId, action: { startsWith: actionPrefix } },
    orderBy: { createdAt: 'desc' },
    take,
  });
}
