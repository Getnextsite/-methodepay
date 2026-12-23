'use client';

import { useState } from 'react';
import { CopyButton } from '@/components/copy-button';
import { embedHtml, embedShortcode, safeColor, type EmbedKind } from '@/lib/embed-code';

const KINDS: { key: EmbedKind; title: string; text: string }[] = [
  { key: 'popup', title: 'Button with popup', text: 'The checkout opens over your page. Best for most sites.' },
  { key: 'inline', title: 'Checkout in the page', text: 'The whole form sits inside your page.' },
  { key: 'link', title: 'Simple button', text: 'Goes to the checkout page. Works where scripts are blocked.' },
];

const PLACES: { name: string; use: 'html' | 'shortcode'; steps: string[] }[] = [
  { name: 'WordPress', use: 'shortcode', steps: ['Download the plugin below, then in WordPress open Plugins, Add New, Upload Plugin and activate it. You do this once.', 'Edit your page and add a Shortcode block.', 'Paste the shortcode and publish.'] },
  { name: 'Elementor', use: 'html', steps: ['Edit the page with Elementor.', 'Drag the HTML widget where you want the button.', 'Paste the code and click Update. With our plugin installed, the Shortcode widget works too.'] },
  { name: 'Shopify', use: 'html', steps: ['Open Online Store, Themes, Customize.', 'Add a Custom Liquid section or block.', 'Paste the code and save.'] },
  { name: 'Wix', use: 'html', steps: ['In the Wix editor choose Add Elements, Embed Code, Embed HTML.', 'Choose "Simple button" above: Wix keeps embedded code in a small box, so a popup has no room there.', 'Paste the code and publish.'] },
  { name: 'Other site', use: 'html', steps: ['Open the page in your editor, in HTML or source view.', 'Paste the code where the button should be.', 'Save and publish.'] },
];

function Code({ value }: { value: string }) {
  return (
    <div>
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-ink-600 bg-ink-950 px-3.5 py-3 text-xs text-mint">{value}</pre>
      <div className="mt-2">
        <CopyButton key={value} value={value} label="Copy code" />
      </div>
    </div>
  );
}

export function EmbedBuilder({ products, first, color }: { products: { id: string; name: string; url: string }[]; first: string; color: string }) {
  const [id, setId] = useState(first);
  const [kind, setKind] = useState<EmbedKind>('popup');
  const [text, setText] = useState('Buy now');
  const [bg, setBg] = useState(safeColor(color));
  const [place, setPlace] = useState(PLACES[0]);
  const url = (products.find((p) => p.id === id) ?? products[0]).url;
  const options = { url, kind, text, color: bg };
  const html = embedHtml(options);

  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <div className="space-y-6">
        <section className="card space-y-4 p-5">
          <h2 className="text-sm font-semibold text-white">1. Choose</h2>
          <label className="block">
            <span className="label">Product</span>
            <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend className="label">How it looks</legend>
            <div className="space-y-2">
              {KINDS.map((k) => (
                <label key={k.key} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${kind === k.key ? 'border-mint' : 'border-ink-600'}`}>
                  <input type="radio" name="kind" className="mt-1 accent-mint" checked={kind === k.key} onChange={() => setKind(k.key)} />
                  <span>
                    <span className="block text-sm font-medium text-white">{k.title}</span>
                    <span className="block text-xs text-ink-400">{k.text}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {kind === 'inline' ? (
            <p className="text-xs text-ink-400">The colours and fields come from Checkout design.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
              <label className="block">
                <span className="label">Button text</span>
                <input className="input" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
              <label className="block">
                <span className="label">Colour</span>
                <input type="color" className="input !h-[42px] !p-1" value={bg} onChange={(e) => setBg(e.target.value)} />
              </label>
            </div>
          )}
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="text-sm font-semibold text-white">2. Copy and paste</h2>
          <div className="flex flex-wrap gap-2">
            {PLACES.map((p) => (
              <button
                key={p.name}
                type="button"
                aria-pressed={place.name === p.name}
                onClick={() => setPlace(p)}
                className={`rounded-lg border px-3 py-1.5 text-[13px] font-medium ${place.name === p.name ? 'border-mint text-white' : 'border-ink-600 text-ink-400 hover:text-white'}`}
              >
                {p.name}
              </button>
            ))}
          </div>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-300">
            {place.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {place.name === 'WordPress' ? (
            <a href="/downloads/methodepay-checkout.zip" download className="btn-ghost !py-2 !text-xs">
              Download the WordPress plugin
            </a>
          ) : null}
          <Code value={place.use === 'shortcode' ? embedShortcode(options) : html} />
          {place.name === 'WordPress' ? (
            <details className="text-sm text-ink-300">
              <summary className="cursor-pointer text-xs text-mint">No plugin? Use a Custom HTML block instead</summary>
              <div className="mt-3">
                <Code value={html} />
              </div>
            </details>
          ) : null}
        </section>
      </div>

      <section className="card p-5 xl:sticky xl:top-20">
        <h2 className="text-sm font-semibold text-white">Preview</h2>
        <p className="mb-3 mt-1 text-xs text-ink-400">This is your real checkout, so an order placed here is a real order.</p>
        <iframe
          key={`${kind}:${url}`}
          title="Preview of the embedded checkout"
          className="h-[640px] w-full rounded-xl border border-ink-600 bg-[#fff]"
          srcDoc={`<!doctype html><meta name="viewport" content="width=device-width"><base target="_blank"><body style="margin:0;padding:24px;font-family:system-ui,sans-serif;text-align:${kind === 'inline' ? 'left' : 'center'}">${html}</body>`}
        />
      </section>
    </div>
  );
}
