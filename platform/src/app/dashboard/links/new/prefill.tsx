'use client';

import { useEffect } from 'react';
import { DRAFT_PHOTO_MAX } from '@/lib/link-draft';

/**
 * A signed-in merchant who filled in the form on the website lands here: the
 * title, amount and currency come with them. Where the money goes stays with
 * the methods the store already has.
 */
export function PrefillFromSite() {
  useEffect(() => {
    const raw = new URLSearchParams(window.location.hash.slice(1)).get('link');
    if (!raw || raw.length > DRAFT_PHOTO_MAX) return;
    try {
      const draft = JSON.parse(raw) as Record<string, unknown> | null;
      for (const name of ['title', 'amount', 'currency', 'description']) {
        const value = draft?.[name];
        const field = document.getElementById(name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
        if (typeof value !== 'string' || !field) continue;
        if (field instanceof HTMLSelectElement && ![...field.options].some((o) => o.value === value)) continue;
        field.value = value.slice(0, name === 'description' ? 500 : 120);
      }
    } catch {
      // not ours: leave the form empty
    }
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
  return null;
}
