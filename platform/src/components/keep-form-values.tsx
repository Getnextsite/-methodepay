'use client';

import { useEffect } from 'react';

/**
 * React 19 empties a form after its action runs, even when the action answered
 * with an error, so a buyer or merchant would retype everything. The app was
 * built on React 18, which kept what was typed: this keeps that behaviour.
 * A form that should clear itself can opt out with data-reset-after-submit.
 */
export function KeepFormValues() {
  useEffect(() => {
    const keep = (event: Event) => {
      const form = event.target as HTMLFormElement | null;
      if (form?.hasAttribute?.('data-reset-after-submit')) return;
      event.preventDefault();
    };
    document.addEventListener('reset', keep, true);
    return () => document.removeEventListener('reset', keep, true);
  }, []);
  return null;
}
