'use client';

import { useState } from 'react';
import { FIELD_TYPES, MAX_FIELDS, hasOptions, type CustomField, type FieldType } from '@/lib/checkout/custom-fields';

const TYPE_LABEL: Record<FieldType, string> = {
  text: 'Short text',
  textarea: 'Long text',
  select: 'Dropdown list',
  radio: 'Pick one (buttons)',
  checkbox: 'Checkbox (yes / no)',
  checkboxes: 'Checkboxes (pick several)',
};

// Options are edited as text, one per line, so a half-typed line is not thrown away.
type Row = Omit<CustomField, 'options'> & { options: string };

export function FieldsBuilder({ initial }: { initial: CustomField[] }) {
  const [rows, setRows] = useState<Row[]>(initial.map((f) => ({ ...f, options: f.options.join('\n') })));
  const change = (i: number, patch: Partial<Row>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setRows(next);
  };
  const add = (type: FieldType) =>
    setRows([...rows, { id: Math.random().toString(36).slice(2, 10), label: '', type, required: false, options: '', help: '', link: '' }]);

  return (
    <div className="space-y-3">
      <input type="hidden" name="customFields" value={JSON.stringify(rows.map((r) => ({ ...r, options: r.options.split('\n') })))} />
      {rows.map((r, i) => (
        <fieldset key={r.id} className="space-y-3 rounded-xl border border-ink-600 p-4">
          <legend className="sr-only">Your field {i + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-[1fr_210px]">
            <label className="block">
              <span className="label">{r.type === 'checkbox' ? 'Text next to the checkbox' : 'Question'}</span>
              <input
                className="input"
                maxLength={200}
                value={r.label}
                placeholder={r.type === 'checkbox' ? 'I accept the terms of sale' : 'Which size do you want?'}
                onChange={(e) => change(i, { label: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="label">Type</span>
              <select className="input" value={r.type} onChange={(e) => change(i, { type: e.target.value as FieldType })}>
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {hasOptions(r.type) ? (
            <label className="block">
              <span className="label">Choices, one per line</span>
              <textarea className="input" rows={4} value={r.options} placeholder={'Small\nMedium\nLarge'} onChange={(e) => change(i, { options: e.target.value })} />
            </label>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Help text (optional)</span>
              <input className="input" maxLength={200} value={r.help} onChange={(e) => change(i, { help: e.target.value })} />
            </label>
            {r.type === 'checkbox' ? (
              <label className="block">
                <span className="label">Link to read more (optional)</span>
                <input className="input" maxLength={500} value={r.link} placeholder="https://…" onChange={(e) => change(i, { link: e.target.value })} />
              </label>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="mr-auto flex items-center gap-2.5 text-sm text-ink-100">
              <input type="checkbox" className="h-4 w-4 accent-mint" checked={r.required} onChange={(e) => change(i, { required: e.target.checked })} />
              Required
            </label>
            <button type="button" className="btn-ghost !px-2.5 !py-1.5 !text-xs" disabled={i === 0} onClick={() => move(i, -1)}>
              Move up
            </button>
            <button type="button" className="btn-ghost !px-2.5 !py-1.5 !text-xs" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
              Move down
            </button>
            <button type="button" className="btn-danger !px-2.5 !py-1.5 !text-xs" onClick={() => setRows(rows.filter((_, n) => n !== i))}>
              Remove
            </button>
          </div>
        </fieldset>
      ))}
      {rows.length < MAX_FIELDS ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost !py-2 !text-xs" onClick={() => add('select')}>
            + Dropdown
          </button>
          <button type="button" className="btn-ghost !py-2 !text-xs" onClick={() => add('checkbox')}>
            + Checkbox
          </button>
          <button type="button" className="btn-ghost !py-2 !text-xs" onClick={() => add('text')}>
            + Text
          </button>
        </div>
      ) : (
        <p className="text-xs text-ink-400">That is the most a checkout can have ({MAX_FIELDS}).</p>
      )}
    </div>
  );
}
