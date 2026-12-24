'use client';

import { useActionState } from 'react';
import type { DomainState } from './actions';

/** A form whose answer can include DNS records to copy. */
export function DomainForm({
  action,
  label,
  busy,
  danger,
  confirm: question,
  children,
}: {
  action: (prev: DomainState, data: FormData) => Promise<DomainState>;
  label: string;
  busy: string;
  danger?: boolean;
  confirm?: string;
  children?: React.ReactNode;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form
      action={run}
      className="flex flex-col items-start gap-4 [&>div]:w-full"
      onSubmit={(e) => {
        if (question && !window.confirm(question)) e.preventDefault();
      }}
    >
      {children}
      <button type="submit" disabled={pending} className={danger ? 'btn-danger' : 'btn-primary'}>
        {pending ? busy : label}
      </button>
      {state?.error ? (
        <p role="alert" className="text-sm leading-relaxed text-red-300">
          {state.error}
        </p>
      ) : null}
      {state?.message ? (
        <p role="status" className="text-sm leading-relaxed text-mint">
          {state.message}
        </p>
      ) : null}
      {state?.records?.map((r) => (
        <dl key={r.name + r.value} className="w-full space-y-1 rounded-xl border border-ink-600 p-3.5 text-[13px] text-ink-300">
          <div>Type: <code className="font-mono text-white">{r.type}</code></div>
          <div>Name: <code className="break-all font-mono text-white">{r.name}</code></div>
          <div>Value: <code className="break-all font-mono text-white">{r.value}</code></div>
        </dl>
      ))}
    </form>
  );
}
