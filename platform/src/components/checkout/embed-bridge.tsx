'use client';

import { useEffect } from 'react';

/**
 * Inside a merchant's own page. Tells the page how tall the checkout is, and
 * opens links outside the frame. It never sends the order's address: whoever
 * holds that can open the order.
 */
export function EmbedBridge() {
  useEffect(() => {
    if (window.parent === window) return;
    const page = document.querySelector<HTMLElement>('.mp-page');
    if (!page) return;
    const tell = () => window.parent.postMessage({ type: 'methodepay:height', height: Math.ceil(page.getBoundingClientRect().height) }, '*');
    const watch = new ResizeObserver(tell);
    watch.observe(page);
    tell();
    const out = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (a && !a.getAttribute('target')) a.setAttribute('target', '_blank');
    };
    document.addEventListener('click', out, true);
    return () => {
      watch.disconnect();
      document.removeEventListener('click', out, true);
    };
  }, []);
  return null;
}
