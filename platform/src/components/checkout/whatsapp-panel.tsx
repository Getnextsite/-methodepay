'use client';

import { useEffect, useState } from 'react';
import { formatMoney } from '@/lib/money';
import { whatsappPreviewUrl } from '@/lib/gateway/whatsapp';

/** Must match the media query in styles.tsx that reveals .mp-wa-qr. */
const LAPTOP = '(hover: hover) and (pointer: fine) and (min-width: 1025px)';

/**
 * Opens under "Pay via WhatsApp" when it is selected: a button to carry on in
 * WhatsApp, and beside it, on a laptop or PC only, a QR code for the phone.
 *
 * The button submits the checkout, so the order exists and its reference is in
 * the message. The QR is scanned before that, so it names the product and the
 * current total instead. It is drawn here, never by a third-party service.
 */
export function WhatsappPanel({
  chat,
  product,
  totalCents,
  currency,
  submitting,
}: {
  chat: { number: string; template: string; instructions: string };
  product: string;
  totalCents: number;
  currency: string;
  submitting: boolean;
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [laptop, setLaptop] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(LAPTOP);
    const update = () => setLaptop(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const url = whatsappPreviewUrl(chat, {
    product,
    amount: formatMoney(totalCents, currency),
    amountPlain: (totalCents / 100).toFixed(2),
    currency,
  });

  useEffect(() => {
    if (!laptop) return;
    let current = true;
    import('qrcode')
      .then((lib) => lib.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 372 }))
      .then((data) => current && setQr(data))
      // The button still works, so a missing QR only costs the shortcut.
      .catch(() => current && setQr(null));
    return () => {
      current = false;
    };
  }, [laptop, url]);

  return (
    <div className="mp-wa">
      {laptop && qr ? (
        <div className="mp-wa-qr">
          {/* eslint-disable-next-line @next/next/no-img-element -- inline data URL */}
          <img src={qr} alt="QR code: scan to continue in WhatsApp on your phone" width={124} height={124} />
          <span>Scan to continue on your phone</span>
        </div>
      ) : null}
      <div className="mp-wa-body">
        <p className="mp-wa-text">
          {chat.instructions ? (
            chat.instructions
          ) : (
            <>
              <span className="mp-wa-desktop">
                Open WhatsApp on this computer, or scan the code with your phone, to send us your order.
              </span>
              <span className="mp-wa-mobile">Tap the button to open WhatsApp and send us your order.</span>
            </>
          )}
        </p>
        <button type="submit" className="mp-wa-btn" disabled={submitting}>
          <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden>
            <path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.95L2 22l5.2-1.5A9.9 9.9 0 1 0 12.04 2zm0 18.1a8.2 8.2 0 0 1-4.2-1.15l-.3-.18-3.08.9.9-3-.2-.31a8.2 8.2 0 1 1 6.88 3.74zm4.5-6.14c-.25-.12-1.46-.72-1.68-.8-.23-.08-.4-.12-.56.12-.17.25-.64.8-.79.97-.14.16-.29.18-.54.06a6.7 6.7 0 0 1-3.35-2.93c-.25-.43.25-.4.72-1.34.08-.16.04-.3-.02-.42-.06-.12-.56-1.35-.77-1.85-.2-.48-.4-.42-.56-.43h-.47c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.21.88 2.4 1 2.56.13.17 1.74 2.66 4.22 3.73 1.57.68 2.18.73 2.96.62.48-.07 1.46-.6 1.67-1.18.2-.57.2-1.07.14-1.17-.06-.1-.22-.16-.47-.29z" />
          </svg>
          {submitting ? 'Opening WhatsApp…' : 'Proceed to WhatsApp'}
        </button>
      </div>
    </div>
  );
}
