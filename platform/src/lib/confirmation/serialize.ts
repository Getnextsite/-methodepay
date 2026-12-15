import type { Order, PaymentConfirmation, PaymentConfirmationField } from '@prisma/client';
import { parseDefinition } from './profile';

/** The public API shape of a confirmation. Internal ids of other records stay out. */
export function serializeConfirmation(
  c: PaymentConfirmation & { order: Pick<Order, 'paymentId' | 'ref' | 'status' | 'amountCents' | 'currency' | 'paymentMethod' | 'buyerName' | 'buyerEmail' | 'paymentReference'>; fields?: PaymentConfirmationField[] },
) {
  return {
    id: c.id,
    payment_id: c.order.paymentId,
    order_ref: c.order.ref,
    payment_status: c.order.status,
    confirmation_status: c.status,
    amount: c.order.amountCents / 100,
    currency: c.order.currency,
    payment_method: c.order.paymentMethod,
    customer: { name: c.order.buyerName, email: c.order.buyerEmail },
    reference: c.order.paymentReference,
    channels_opened: c.channelsOpened,
    submission: c.submission,
    fields: c.fields?.map((f) => ({ submission: f.submission, key: f.key, label: f.label, type: f.type, value: f.value })),
    rules: parseDefinition(c.definition),
    information_requested: c.infoRequest,
    decision: c.decidedAt ? { by: c.decidedBy, at: c.decidedAt, note: c.decisionNote } : null,
    submitted_at: c.submittedAt,
    expires_at: c.expiresAt,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  };
}
