'use client';

import { useEffect, useState } from 'react';
import { ActionForm, SubmitButton, type ServerAction } from '@/components/action-form';
import { Field } from '@/components/ui';
import { MAX_QUANTITY, MAX_VARIANTS } from '@/lib/items';
import { SUPPORTED_CURRENCIES } from '@/lib/money';

type VariantRow = { id: string | null; name: string; price: string; stock: number; active: boolean };

export type ProductFormValues = {
  id?: string;
  name: string;
  slug: string;
  description: string;
  price: string;
  currency: string;
  imageUrl: string;
  active: boolean;
  type: 'DIGITAL' | 'PHYSICAL';
  durationDays: number;
  thanksTitle: string;
  thanksMessage: string;
  thanksRedirectUrl: string;
  deliveryFileUrl: string;
  hasAccessCode: boolean;
  manageStock: boolean;
  stock: number;
  weightGrams: number;
  variantLabel: string;
  maxQuantity: number;
  variants: VariantRow[];
};

export function ProductForm({
  action,
  values,
  submitLabel,
}: {
  action: ServerAction;
  values: ProductFormValues;
  submitLabel: string;
}) {
  const [type, setType] = useState(values.type);
  const [manageStock, setManageStock] = useState(values.manageStock);
  const [isSubscription, setIsSubscription] = useState(values.durationDays > 0);
  const [variants, setVariants] = useState(() => values.variants.map((v, key) => ({ ...v, key })));
  const [nextKey, setNextKey] = useState(values.variants.length);
  const countUnits = type === 'PHYSICAL' && manageStock;
  const change = (key: number, patch: Partial<VariantRow>) => setVariants((all) => all.map((v) => (v.key === key ? { ...v, ...patch } : v)));

  // A new option gets its id when it is saved. Keeping it lets a later rename change that option, not replace it.
  useEffect(() => {
    setVariants((all) => all.map((v) => (v.id ? v : { ...v, id: values.variants.find((s) => s.name === v.name.replace(/\s+/g, ' ').trim())?.id ?? null })));
  }, [values.variants]);

  return (
    <ActionForm action={action} className="space-y-6">
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}

      <section className="card space-y-4 p-5">
        <h2 className="text-sm font-semibold text-white">The basics</h2>

        <Field label="Name" htmlFor="name">
          <input id="name" name="name" required maxLength={190} defaultValue={values.name} className="input" />
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Price" htmlFor="price" hint="Numbers only, e.g. 49.00">
            <input
              id="price"
              name="price"
              inputMode="decimal"
              required
              defaultValue={values.price}
              className="input"
            />
          </Field>
          <Field label="Currency" htmlFor="currency">
            <select id="currency" name="currency" defaultValue={values.currency} className="input">
              {SUPPORTED_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kind" htmlFor="type">
            <select
              id="type"
              name="type"
              value={type}
              onChange={(e) => setType(e.target.value as 'DIGITAL' | 'PHYSICAL')}
              className="input"
            >
              <option value="DIGITAL">Digital</option>
              <option value="PHYSICAL">Physical</option>
            </select>
          </Field>
        </div>

        <Field
          label="Checkout URL slug"
          htmlFor="slug"
          hint="Leave blank to generate one from the name. Changing it breaks links you have already shared."
        >
          <input id="slug" name="slug" maxLength={190} defaultValue={values.slug} className="input" />
        </Field>

        <Field label="Description" htmlFor="description" hint="Shown on the checkout page. Basic HTML is allowed.">
          <textarea
            id="description"
            name="description"
            rows={4}
            defaultValue={values.description}
            className="input"
          />
        </Field>

        <Field label="Image URL" htmlFor="imageUrl">
          <input
            id="imageUrl"
            name="imageUrl"
            type="url"
            defaultValue={values.imageUrl}
            className="input"
            placeholder="https://…"
          />
        </Field>

        <label className="flex items-center gap-2.5 text-sm text-ink-100">
          <input type="checkbox" name="active" defaultChecked={values.active} className="h-4 w-4 accent-mint" />
          Active — the checkout link works and buyers can pay
        </label>
      </section>

      <section className="card space-y-4 p-5">
        <div>
          <h2 className="text-sm font-semibold text-white">Options and quantity</h2>
          <p className="mt-1 text-xs text-ink-400">Sizes, colours or plans. The buyer picks one on the checkout.</p>
        </div>
        <input type="hidden" name="variants" value={JSON.stringify(variants.map(({ id, name, price, stock, active }) => ({ id, name, price, stock, active })))} />

        {variants.length ? (
          <>
            <Field label="What are they called?" htmlFor="variantLabel" hint="Shown above the choices, e.g. Size">
              <input id="variantLabel" name="variantLabel" maxLength={40} defaultValue={values.variantLabel} placeholder="Option" className="input sm:max-w-[260px]" />
            </Field>
            <ul className="space-y-3">
              {variants.map((v, i) => (
                <li key={v.key} className="flex flex-wrap items-end gap-3 rounded-lg border border-ink-600/70 p-3">
                  <label className="min-w-[150px] flex-1 text-xs text-ink-300">
                    Name
                    <input value={v.name} maxLength={60} required onChange={(e) => change(v.key, { name: e.target.value })} className="input mt-1" />
                  </label>
                  <label className="w-32 text-xs text-ink-300">
                    Price
                    <input value={v.price} inputMode="decimal" placeholder="Same" onChange={(e) => change(v.key, { price: e.target.value })} className="input mt-1" />
                  </label>
                  {countUnits ? (
                    <label className="w-24 text-xs text-ink-300">
                      In stock
                      <input type="number" min={0} value={v.stock} onChange={(e) => change(v.key, { stock: Math.max(0, Math.floor(Number(e.target.value)) || 0) })} className="input mt-1" />
                    </label>
                  ) : null}
                  <label className="flex h-10 items-center gap-2 text-sm text-ink-100">
                    <input type="checkbox" checked={v.active} onChange={(e) => change(v.key, { active: e.target.checked })} className="h-4 w-4 accent-mint" />
                    On sale
                  </label>
                  <button type="button" className="btn-ghost" aria-label={`Remove ${v.name || `option ${i + 1}`}`} onClick={() => setVariants((all) => all.filter((x) => x.key !== v.key))}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-400">Leave a price empty to use the product&rsquo;s price.</p>
          </>
        ) : (
          <input type="hidden" name="variantLabel" value={values.variantLabel} />
        )}
        {variants.length < MAX_VARIANTS ? (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setVariants((all) => [...all, { key: nextKey, id: null, name: '', price: '', stock: 0, active: true }]);
              setNextKey(nextKey + 1);
            }}
          >
            {variants.length ? 'Add another option' : 'Add options'}
          </button>
        ) : null}

        {isSubscription ? (
          <>
            <input type="hidden" name="maxQuantity" value={values.maxQuantity} />
            <p className="text-xs text-ink-400">A product with an access period is sold one at a time.</p>
          </>
        ) : (
          <Field label="Most a buyer can order at once" htmlFor="maxQuantity" hint="1 means the buyer is not asked how many.">
            <input id="maxQuantity" name="maxQuantity" type="number" min={1} max={MAX_QUANTITY} defaultValue={values.maxQuantity} className="input sm:max-w-[200px]" />
          </Field>
        )}
      </section>

      <section className="card space-y-4 p-5">
        <div>
          <h2 className="text-sm font-semibold text-white">Fulfilment</h2>
          <p className="mt-1 text-xs text-ink-400">
            Sent automatically the moment an order is marked paid — by a webhook, or by you.
          </p>
        </div>

        <Field label="Download or access URL" htmlFor="deliveryFileUrl">
          <input
            id="deliveryFileUrl"
            name="deliveryFileUrl"
            type="url"
            defaultValue={values.deliveryFileUrl}
            className="input"
            placeholder="https://…"
          />
        </Field>

        <Field
          label="Licence key or access details"
          htmlFor="deliveryAccessCode"
          hint={
            values.hasAccessCode
              ? 'A code is stored and encrypted. Leave blank to keep it, type to replace it.'
              : 'Encrypted at rest and included in the delivery email.'
          }
        >
          <textarea
            id="deliveryAccessCode"
            name="deliveryAccessCode"
            rows={3}
            className="input"
            placeholder={values.hasAccessCode ? '•••••••• (stored)' : ''}
          />
        </Field>

        {values.hasAccessCode ? (
          <label className="flex items-center gap-2.5 text-sm text-ink-300">
            <input type="checkbox" name="clearAccessCode" className="h-4 w-4 accent-mint" />
            Remove the stored code
          </label>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Thank-you headline" htmlFor="thanksTitle">
            <input
              id="thanksTitle"
              name="thanksTitle"
              maxLength={190}
              defaultValue={values.thanksTitle}
              className="input"
            />
          </Field>
          <Field label="Redirect after payment" htmlFor="thanksRedirectUrl" hint="Optional. Overrides the thank-you page.">
            <input
              id="thanksRedirectUrl"
              name="thanksRedirectUrl"
              type="url"
              defaultValue={values.thanksRedirectUrl}
              className="input"
            />
          </Field>
        </div>

        <Field label="Thank-you message" htmlFor="thanksMessage">
          <textarea
            id="thanksMessage"
            name="thanksMessage"
            rows={3}
            defaultValue={values.thanksMessage}
            className="input"
          />
        </Field>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="text-sm font-semibold text-white">Access period</h2>
        <label className="flex items-center gap-2.5 text-sm text-ink-100">
          <input
            type="checkbox"
            checked={isSubscription}
            onChange={(e) => setIsSubscription(e.target.checked)}
            className="h-4 w-4 accent-mint"
          />
          This product expires and can be renewed
        </label>
        {isSubscription ? (
          <Field
            label="Access length in days"
            htmlFor="durationDays"
            hint="A buyer who renews early keeps the days they already paid for — the new period extends from the old expiry."
          >
            <input
              id="durationDays"
              name="durationDays"
              type="number"
              min={1}
              defaultValue={values.durationDays || 30}
              className="input sm:max-w-[200px]"
            />
          </Field>
        ) : (
          <input type="hidden" name="durationDays" value={0} />
        )}
      </section>

      {type === 'PHYSICAL' ? (
        <section className="card space-y-4 p-5">
          <h2 className="text-sm font-semibold text-white">Stock and shipping</h2>
          <label className="flex items-center gap-2.5 text-sm text-ink-100">
            <input
              type="checkbox"
              name="manageStock"
              checked={manageStock}
              onChange={(e) => setManageStock(e.target.checked)}
              className="h-4 w-4 accent-mint"
            />
            Track stock
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            {manageStock && variants.length ? (
              <p className="text-xs text-ink-400">Units are counted for each option above.</p>
            ) : manageStock ? (
              <Field label="Units in stock" htmlFor="stock" hint="Taken at payment, not at checkout.">
                <input
                  id="stock"
                  name="stock"
                  type="number"
                  min={0}
                  defaultValue={values.stock}
                  className="input"
                />
              </Field>
            ) : null}
            <Field label="Weight (grams)" htmlFor="weightGrams">
              <input
                id="weightGrams"
                name="weightGrams"
                type="number"
                min={0}
                defaultValue={values.weightGrams}
                className="input"
              />
            </Field>
          </div>
        </section>
      ) : (
        <>
          <input type="hidden" name="stock" value={values.stock} />
          <input type="hidden" name="weightGrams" value={values.weightGrams} />
        </>
      )}

      <div className="flex justify-end">
        <SubmitButton>{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}
