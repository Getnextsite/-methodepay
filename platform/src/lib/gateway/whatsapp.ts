/**
 * The WhatsApp message, shared by the server (which knows the order) and the
 * checkout form (which shows a QR code before an order exists).
 */
export const DEFAULT_WHATSAPP_TEMPLATE =
  'Hello! I want to place an order:\n\nOrder {order_ref}\nProduct: {product_name}\nAmount: {amount}\n\nMy name: {buyer_name}\nMy email: {buyer_email}';

/**
 * The link behind the checkout QR code. A phone scans it before the form is
 * submitted, so it carries the product and the amount but no order reference
 * and nothing the buyer typed; lines that would be left empty are dropped.
 */
export function whatsappPreviewUrl(
  chat: { number: string; template: string },
  values: { product: string; amount: string; amountPlain: string; currency: string },
): string {
  const blank = /\{(order_ref|order_id|buyer_name|buyer_email|buyer_country)\}/;
  const message = chat.template
    .split('\n')
    .filter((line) => !blank.test(line))
    .join('\n')
    .split('{product_name}').join(values.product)
    .split('{amount_plain}').join(values.amountPlain)
    .split('{amount}').join(values.amount)
    .split('{currency}').join(values.currency)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const text = message.includes(values.product) ? message : `${message}\n${values.product} — ${values.amount}`.trim();
  return `https://wa.me/${chat.number}?text=${encodeURIComponent(text)}`;
}
