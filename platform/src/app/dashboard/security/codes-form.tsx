'use client';

import { useState } from 'react';
import { useFormState } from 'react-dom';
import { useRouter } from 'next/navigation';
import { SubmitButton } from '@/components/action-form';
import type { CodesState } from './actions';

/**
 * A form whose success is a set of recovery codes, shown exactly once. The
 * page only refreshes after the merchant says they saved them.
 */
export function CodesForm({
  action,
  submitLabel,
  children,
}: {
  action: (prev: CodesState, data: FormData) => Promise<CodesState>;
  submitLabel: string;
  children: React.ReactNode;
}) {
  const [state, formAction] = useFormState(action, undefined);
  const [copied, setCopied] = useState(false);
  const router = useRouter();

  if (state?.codes) {
    const text = state.codes.join('\n');
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          <strong className="font-semibold">Save these recovery codes now.</strong> Each one signs you in once if you lose your
          phone. They will not be shown again.
        </div>
        <ul className="grid grid-cols-2 gap-2 rounded-xl border border-ink-600 bg-ink-900 p-4 font-mono text-[13px] text-white sm:grid-cols-5">
          {state.codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-ghost"
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            }}
          >
            {copied ? 'Copied' : 'Copy codes'}
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              const a = document.createElement('a');
              a.href = URL.createObjectURL(new Blob([`MethodePay recovery codes\n\n${text}\n`], { type: 'text/plain' }));
              a.download = 'methodepay-recovery-codes.txt';
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            Download .txt
          </button>
          <button type="button" className="btn-primary" onClick={() => router.refresh()}>
            I have saved them
          </button>
        </div>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      {children}
      {state?.error ? (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300">
          {state.error}
        </p>
      ) : null}
      <SubmitButton>{submitLabel}</SubmitButton>
    </form>
  );
}
