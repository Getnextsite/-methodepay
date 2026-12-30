'use client';

import { useEffect, useState } from 'react';
import { DemoPhotoContext } from './demo-photo';

const FEATURES = [
  'Payments go straight to you, with no fee per sale',
  'Email and Telegram alerts for every order',
  'Crypto payments checked on the blockchain',
  'Fraud screening and reminders for unfinished orders',
  'The same checkout on your own website',
];

/** Counts the demo down and replaces the page when it closes. */
export function DemoClock({ msLeft, seconds, pricing, draft, children }: { msLeft: number; seconds: number; pricing: string; draft: object; children: React.ReactNode }) {
  const [mine, setMine] = useState<{ image?: string }>({});
  // The visitor who made the link brings their own payout and alert details
  // after "#", which is never sent to us. Taken out of the address at once, so
  // sharing the page does not share them.
  useEffect(() => {
    const raw = new URLSearchParams(window.location.hash.slice(1)).get('setup');
    if (!raw) return;
    window.history.replaceState(null, '', window.location.pathname);
    try {
      const { coin, address, whatsapp, email, telegram, image } = JSON.parse(raw);
      const photo = typeof image === 'string' && image.startsWith('data:image/') ? { image } : {};
      setMine({ coin, address, whatsapp, email, telegram, ...photo } as object);
    } catch {
      // not ours: carry on without it
    }
  }, []);
  const keep = `${pricing}#link=${encodeURIComponent(JSON.stringify({ ...draft, ...mine }))}`;
  const [left, setLeft] = useState(Math.ceil(msLeft / 1000));

  useEffect(() => {
    // Counted from when the page was sent, so a slow connection adds no time.
    const sent = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.responseStart ?? performance.now();
    const end = Date.now() - (performance.now() - sent) + msLeft;
    const timer = setInterval(() => {
      const next = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(next);
      if (next === 0) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [msLeft]);

  if (left <= 0) {
    return (
      <div className="mp-panel" style={{ textAlign: 'center', maxWidth: 520, margin: '12vh auto 0', padding: 28 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>This demo link has closed</h1>
        <p className="mp-note" style={{ margin: '10px 0 20px', fontSize: 15 }}>
          Demo links last {seconds} seconds. Choose a plan to keep this one, with everything you set up, and take payments on it.
        </p>
        <ul style={{ listStyle: 'none', margin: '0 0 22px', padding: 0, display: 'grid', gap: 8, fontSize: 14, textAlign: 'left' }}>
          {FEATURES.map((f) => (
            <li key={f} style={{ borderTop: '1px solid var(--mp-border)', paddingTop: 8 }}>{f}</li>
          ))}
        </ul>
        <a href={keep} className="mp-btn" style={{ display: 'inline-block', width: 'auto', padding: '13px 22px', textDecoration: 'none' }}>
          Keep my link active
        </a>
      </div>
    );
  }
  return (
    <>
      <div
        style={{
          position: 'sticky', top: 0, zIndex: 20, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 16px',
          margin: '0 0 24px', padding: '10px 16px', borderRadius: 12, background: '#f8cb46', color: '#0b2a22', fontSize: 14, fontWeight: 600,
        }}
      >
        <span role="timer" style={{ fontVariantNumeric: 'tabular-nums' }}>Demo link, closes in {left} s</span>
        <a href={keep} style={{ color: '#0b2a22', textDecoration: 'underline', textUnderlineOffset: 3 }}>
          Keep my link active
        </a>
      </div>
      <DemoPhotoContext.Provider value={mine.image ?? ''}>{children}</DemoPhotoContext.Provider>
    </>
  );
}
