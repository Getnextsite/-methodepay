'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PopupItem, SalesPopupSettings } from '@/lib/sales-popups';

const VISIBLE_MS = 6_000;
const DISMISSED = 'mp-popups-off';

/**
 * Small notices in the corner of the checkout, each shown once per visit.
 *
 * They never compete with paying: none appears while the buyer is typing, one
 * that drifts over a Pay button closes itself, and closing one by hand stops
 * the rest for the visit. Not announced to screen readers, because it would
 * talk over the form.
 */
export function SalesPopups({
  items,
  settings,
}: {
  items: PopupItem[];
  settings: Pick<SalesPopupSettings, 'position' | 'delaySeconds' | 'gapSeconds' | 'accent'>;
}) {
  const [item, setItem] = useState<PopupItem | null>(null);
  const [stopped, setStopped] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const next = useRef(0);

  const coversPay = useCallback(() => {
    const mine = box.current?.getBoundingClientRect();
    if (!mine) return false;
    return Array.from(document.querySelectorAll('.mp-page button[type="submit"]')).some((button) => {
      const r = button.getBoundingClientRect();
      return r.width > 0 && r.left < mine.right && r.right > mine.left && r.top < mine.bottom && r.bottom > mine.top;
    });
  }, []);

  useEffect(() => {
    if (stopped) return;
    try {
      if (sessionStorage.getItem(DISMISSED)) return;
    } catch {
      // Storage blocked: the popups still work, they just forget.
    }
    let timer: ReturnType<typeof setTimeout>;
    const show = () => {
      const active = document.activeElement;
      const typing = active instanceof HTMLTextAreaElement || (active instanceof HTMLInputElement && !['radio', 'checkbox'].includes(active.type));
      if (typing || document.hidden) {
        timer = setTimeout(show, 2_000);
        return;
      }
      const current = items[next.current];
      if (!current) return;
      next.current += 1;
      setItem(current);
      timer = setTimeout(() => {
        setItem(null);
        timer = setTimeout(show, settings.gapSeconds * 1_000);
      }, VISIBLE_MS);
    };
    timer = setTimeout(show, settings.delaySeconds * 1_000);
    return () => clearTimeout(timer);
  }, [items, settings.delaySeconds, settings.gapSeconds, stopped]);

  useEffect(() => {
    if (!item) return;
    const check = () => {
      if (coversPay()) setItem(null);
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [item, coversPay]);

  if (!item || stopped) return null;

  return (
    <div
      ref={box}
      className={`mp-pop mp-pop--${settings.position}`}
      style={settings.accent ? ({ '--mp-pop-accent': settings.accent } as React.CSSProperties) : undefined}
    >
      <span className="mp-pop-icon" aria-hidden>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {item.kind === 'sale' ? (
            <path d="M6 8h12l1 12H5L6 8zM9 8V6a3 3 0 0 1 6 0v2" />
          ) : (
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          )}
        </svg>
      </span>
      <span className="mp-pop-body">
        <span className="mp-pop-title">{item.title}</span>
        {item.detail ? <span className="mp-pop-detail">{item.detail}</span> : null}
      </span>
      <button
        type="button"
        className="mp-pop-close"
        aria-label="Close and stop these messages"
        onClick={() => {
          try {
            sessionStorage.setItem(DISMISSED, '1');
          } catch {
            // See above.
          }
          setStopped(true);
        }}
      >
        ×
      </button>
    </div>
  );
}
