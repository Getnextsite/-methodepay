'use client';

import { useEffect, useState } from 'react';

/** Counts the demo down and replaces the page when it closes. */
export function DemoClock({ msLeft, keep, children }: { msLeft: number; keep: string; children: React.ReactNode }) {
  const [left, setLeft] = useState(Math.ceil(msLeft / 1000));

  useEffect(() => {
    const end = Date.now() + msLeft;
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
          Demo links last 30 seconds. Create your store to keep this link, then choose a plan to make it permanent and take payments.
        </p>
        <a href={keep} className="mp-btn" style={{ display: 'inline-block', width: 'auto', padding: '13px 22px', textDecoration: 'none' }}>
          Get a permanent link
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
          Get a permanent link
        </a>
      </div>
      {children}
    </>
  );
}
