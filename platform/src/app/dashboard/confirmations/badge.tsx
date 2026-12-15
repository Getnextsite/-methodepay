import type { ConfirmationStatus } from '@prisma/client';
import { STATUS_LABELS } from '@/lib/confirmation/profile';

const TONE: Partial<Record<ConfirmationStatus, string>> = {
  SUBMITTED: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
  UNDER_REVIEW: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
  INFO_REQUESTED: 'border-sky-400/40 bg-sky-400/10 text-sky-200',
  APPROVED: 'border-mint/40 bg-mint/10 text-mint',
  REJECTED: 'border-red-400/40 bg-red-400/10 text-red-300',
};

export function ConfirmationBadge({ status }: { status: ConfirmationStatus }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${TONE[status] ?? 'border-ink-500 bg-ink-700/50 text-ink-200'}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

