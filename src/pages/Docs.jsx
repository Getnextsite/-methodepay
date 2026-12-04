import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import useSeo from '../lib/useSeo.js'
import Reveal from '../components/Reveal.jsx'
import Glow from '../components/Glow.jsx'
import CtaBand from '../components/CtaBand.jsx'
import { ArrowRight, Book, Check } from '../components/Icons.jsx'

const nav = [
  {
    title: 'Getting started',
    items: [
      { id: 'sign-up', label: 'Create your account' },
      { id: 'store', label: 'Set up your store' },
      { id: 'first-checkout', label: 'Your first checkout' },
      { id: 'checkout-links', label: 'Checkout links' },
    ],
  },
  {
    title: 'Payment methods',
    items: [
      { id: 'stripe', label: 'Stripe' },
      { id: 'paypal', label: 'PayPal' },
      { id: 'alchemy', label: 'Alchemy Pay' },
      { id: 'whatsapp', label: 'WhatsApp Pay' },
      { id: 'crypto', label: 'Direct Crypto' },
      { id: 'onrampay', label: 'OnRamPay' },
      { id: 'western-union', label: 'Western Union' },
      { id: 'bank', label: 'Bank Transfer' },
      { id: 'manual', label: 'Manual methods' },
    ],
  },
  {
    title: 'Automation',
    items: [
      { id: 'delivery', label: 'Instant delivery' },
      { id: 'telegram', label: 'Telegram alerts' },
    ],
  },
  {
    title: 'Reference',
    items: [
      { id: 'sharing', label: 'Sharing your checkout' },
      { id: 'troubleshooting', label: 'Troubleshooting' },
    ],
  },
]

const allIds = nav.flatMap((g) => g.items.map((i) => i.id))

function Code({ children }) {
  return (
    <pre className="mt-3 overflow-x-auto rounded-xl border border-white/[0.08] bg-white/[0.05] p-4 text-[12.5px] leading-relaxed text-zinc-300">
      <code className="font-mono">{children}</code>
    </pre>
  )
}

function Doc({ id, title, children }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-white/[0.06] py-9 first:border-0">
      <h2 className="text-xl font-bold tracking-tight text-white">{title}</h2>
      <div className="mt-3 space-y-3 text-[14px] leading-relaxed text-zinc-400">{children}</div>
    </section>
  )
}

function Steps({ items }) {
  return (
    <ol className="mt-3 space-y-2.5">
      {items.map((s, i) => (
        <li key={s} className="flex gap-3">
          <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-500/15 font-mono text-[10px] font-bold text-violet-300">
            {i + 1}
          </span>
          <span className="text-[14px] leading-relaxed text-zinc-400">{s}</span>
        </li>
      ))}
    </ol>
  )
}

function Note({ children, tone = 'violet' }) {
  const tones = {
    violet: 'border-violet-500/25 bg-violet-500/[0.07]',
    success: 'border-success/25 bg-success/[0.07]',
  }
  return (
    <div className={`mt-4 rounded-xl border p-4 text-[13px] leading-relaxed text-zinc-300 ${tones[tone]}`}>
      {children}
    </div>
  )
}

/** Highlights the sidebar entry for the section currently on screen. */
function useScrollSpy(ids) {
  const [active, setActive] = useState(ids[0])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observed = ids
      .map((id) => document.getElementById(id))
      .filter(Boolean)

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActive(visible[0].target.id)
      },
      { rootMargin: '-96px 0px -70% 0px', threshold: 0 },
    )
    observed.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [ids])

  return active
}

export default function Docs() {
  const active = useScrollSpy(allIds)

  useSeo({
    title: 'Documentation',
    description:
      'MethodePay docs: create your account, set up your store, build your first checkout and set up every payment method — Stripe, PayPal, Alchemy Pay, WhatsApp Pay, crypto, Western Union, bank transfer and methods of your own.',
    path: '/docs',
  })

  return (
    <>
      <section className="relative overflow-hidden border-b border-white/[0.06]">
        <div aria-hidden="true" className="absolute inset-0 grid-lines" />
        <Glow className="-top-40 left-1/3" size={520} />
        <div className="container-page relative py-14 sm:py-16">
          <Reveal className="max-w-2xl">
            <p className="eyebrow">
              <Book width={14} height={14} className="text-violet-400" />
              Documentation
            </p>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tightest text-white sm:text-5xl">
              Set up in an afternoon.
            </h1>
            <p className="lead mt-4">
              An account, one product, one checkout, then whichever payment rails you need.
              Every method has its own short guide — no method takes more than ten minutes.
            </p>
          </Reveal>
        </div>
      </section>

      <div className="container-page grid gap-10 py-12 lg:grid-cols-[220px_1fr] lg:gap-14">
        {/* Sidebar */}
        <nav aria-label="Documentation" className="lg:sticky lg:top-24 lg:h-max lg:self-start">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-widest text-zinc-500 lg:hidden">
            On this page
          </p>
          <div className="max-h-[60vh] overflow-y-auto pr-1 lg:max-h-none lg:overflow-visible">
            {nav.map((group) => (
              <div key={group.title} className="mb-6">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
                  {group.title}
                </p>
                <ul className="space-y-0.5 border-l border-white/[0.08]">
                  {group.items.map((item) => (
                    <li key={item.id}>
                      <a
                        href={`#${item.id}`}
                        aria-current={active === item.id ? 'true' : undefined}
                        className={`-ml-px block border-l py-1.5 pl-3 text-[13px] transition ${
                          active === item.id
                            ? 'border-violet-500 font-semibold text-white'
                            : 'border-transparent text-zinc-400 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        {/* Content */}
        <div className="min-w-0 max-w-3xl">
          <Doc id="sign-up" title="Create your account">
            <p>
              MethodePay is hosted: there is nothing to install, no WordPress and no
              WooCommerce. Your dashboard lives at app.methodepay.com.
            </p>
            <Steps
              items={[
                'Go to app.methodepay.com and press Start free.',
                'Enter your email and a password, then name your store.',
                'You land in the dashboard with a 14-day free trial already running.',
              ]}
            />
            <Note tone="success">
              The trial includes WhatsApp Pay, direct crypto and bank transfer, up to three
              products and the Classic design. Pick a plan from Plan & billing whenever you are
              ready.
            </Note>
          </Doc>

          <Doc id="store" title="Set up your store">
            <Steps
              items={[
                'Open Settings → Notifications and check your store name and support email — buyers see both.',
                'Add your business name, address and tax ID if you want them on invoices.',
                'Invite your staff from Settings → Team so everyone has their own login.',
              ]}
            />
          </Doc>

          <Doc id="first-checkout" title="Your first checkout">
            <Steps
              items={[
                'Open Products and press New product. Give it a name, a price and a currency.',
                'Add what the buyer receives: a download link, a licence key, or both.',
                'Open Checkout → Payment methods and switch on at least one method.',
                'Open Checkout → Checkout design and pick one of the six designs.',
              ]}
            />
            <p>
              Save the product and open its checkout link in a private window. That is a
              working checkout — buyers can pay it immediately.
            </p>
          </Doc>

          <Doc id="checkout-links" title="Checkout links">
            <p>
              Every product gets its own checkout URL the moment it is saved. Nothing needs to
              be built or published for it.
            </p>
            <Code>{`https://app.methodepay.com/c/your-store/pro-licence`}</Code>
            <p>
              Paste it into DMs, invoices, email signatures, link-in-bio pages or ads. Buyers
              land straight on the checkout with no cart and no account.
            </p>
          </Doc>

          <Doc id="stripe" title="Stripe">
            <Steps
              items={[
                'In the Stripe dashboard, open Developers → API keys.',
                'Copy the publishable key and the secret key.',
                'Paste both into Checkout → Payment methods → Stripe and save.',
                'Add the webhook URL below in Stripe → Webhooks and paste its signing secret back into MethodePay, so payments confirm themselves.',
              ]}
            />
            <Code>{`Webhook URL: https://app.methodepay.com/api/webhooks/stripe
Events:      checkout.session.completed, charge.refunded`}</Code>
            <Note>
              If Stripe has declined your account, skip this method entirely. Nothing else in
              MethodePay depends on it.
            </Note>
          </Doc>

          <Doc id="paypal" title="PayPal">
            <Steps
              items={[
                'Create a REST app at developer.paypal.com and copy the Client ID and Secret.',
                'Paste them into Checkout → Payment methods → PayPal.',
                'Choose Sandbox while testing, then flip to Live.',
                'Save — the PayPal button renders inside your checkout, not on a redirect page.',
              ]}
            />
          </Doc>

          <Doc id="alchemy" title="Alchemy Pay">
            <p>
              Alchemy Pay runs embedded in the checkout, so buyers stay on your domain while
              paying with local cards and wallets.
            </p>
            <Steps
              items={[
                'Request merchant credentials from Alchemy Pay and copy your App ID and App Secret.',
                'Paste them into Checkout → Payment methods → Alchemy Pay.',
                'Set your settlement currency and the fiat currencies you want offered.',
                'Add your checkout domain to the allowed origins list in the Alchemy dashboard.',
              ]}
            />
          </Doc>

          <Doc id="whatsapp" title="WhatsApp Pay">
            <p>
              This method opens a pre-filled WhatsApp thread carrying the order reference and
              amount, so the sale closes in the app your customer already uses.
            </p>
            <Steps
              items={[
                'Enter your WhatsApp business number in full international format.',
                'Edit the message template — order ID, product and amount are available as tokens.',
                'Optionally require a proof-of-payment upload before the order is marked paid.',
              ]}
            />
            <Code>{`Template: Hi! I want to pay {amount} for {product}. Order {order_id}.`}</Code>
          </Doc>

          <Doc id="crypto" title="Direct Crypto">
            <p>
              You publish your own wallet addresses. No custodian holds the funds and no
              exchange account is involved.
            </p>
            <Steps
              items={[
                'Add one row per asset: label, network, address and optional QR image.',
                'Set the fiat-to-crypto rate source, or enter a fixed rate.',
                'Require a transaction hash on submit so you can verify on-chain in one click.',
              ]}
            />
            <Note>
              Always name the network next to the address — USDT on TRC-20 and ERC-20 are not
              interchangeable, and buyers do send to the wrong chain.
            </Note>
          </Doc>

          <Doc id="onrampay" title="OnRamPay">
            <Steps
              items={[
                'Paste your OnRamPay merchant key into Checkout → Payment methods → OnRamPay.',
                'Choose the destination wallet that receives settlement.',
                'Pick which local currencies appear in the widget.',
              ]}
            />
            <p>
              Buyers quote in their own currency, convert inside the flow and settle in one
              pass — useful where cards fail but cash and local rails do not.
            </p>
          </Doc>

          <Doc id="western-union" title="Western Union">
            <Steps
              items={[
                'Enter the receiver name, city and country exactly as they appear on your ID.',
                'Write the instructions your buyer should follow at the agent counter.',
                'Turn on MTCN capture so the buyer submits the tracking number with the order.',
                'Verify the transfer, then mark the order paid — delivery fires automatically.',
              ]}
            />
          </Doc>

          <Doc id="bank" title="Bank Transfer">
            <p>
              Bank details render with a one-tap copy button and the reference the buyer must
              quote, which is what keeps reconciliation sane.
            </p>
            <Steps
              items={[
                'Add account holder, IBAN or RIB, SWIFT/BIC and bank name.',
                'Add a second account if you take more than one currency.',
                'Set the reference format — order ID is the default and the safest.',
                'Enable proof upload so buyers can attach the transfer receipt.',
              ]}
            />
            <Code>{`Reference format: MP-{order_id}`}</Code>
          </Doc>

          <Doc id="manual" title="Manual methods (M-Pesa, PIX, mobile money)">
            <p>
              A manual method is any rail you define yourself. MethodePay does not need to know
              what it is — you supply the name, the button, the steps and the proof field, and
              it behaves like any other method at checkout.
            </p>
            <Steps
              items={[
                'Go to Checkout → Payment methods and add a method of your own (up to five).',
                'Set the display name, upload a logo and pick the button colour.',
                'Write the payment instructions the buyer must follow, step by step.',
                'Optionally paste a YouTube or Vimeo URL — the tutorial embeds inside the checkout.',
                'Choose what proof the buyer submits: a reference code, a screenshot, or both.',
              ]}
            />
            <Note tone="success">
              Merchants most often configure these as M-Pesa, PIX, Orange Money, Vodafone Cash
              and a local bank app. Pair a manual method with trial-code delivery and the whole
              flow runs without you.
            </Note>
          </Doc>

          <Doc id="delivery" title="Instant delivery">
            <p>
              What the buyer receives is attached to the product. The moment an order is paid —
              automatically on card and on-ramp rails, or when you confirm a manual payment — it
              is emailed to them and shown on their order page.
            </p>
            <Steps
              items={[
                'Open a product and fill in Download or access URL, Licence key or access details, or both.',
                'Optionally set a thank-you headline and message, or a page to redirect to after payment.',
                'For subscriptions, set an access length in days; renewal reminders go out before it ends.',
              ]}
            />
          </Doc>

          <Doc id="telegram" title="Telegram alerts">
            <Steps
              items={[
                'Message @BotFather on Telegram and create a bot; copy the token it gives you.',
                'Add the bot to your channel or group and make it an administrator.',
                'Send the bot a message so it can reply, then find your chat ID.',
                'Paste the bot token and chat ID in Settings → Notifications and save.',
              ]}
            />
            <p>
              Alerts carry the buyer’s name and email, the method used, the amount and the code
              assigned — enough to verify a payment from your phone without opening the dashboard.
            </p>
          </Doc>

          <Doc id="sharing" title="Sharing your checkout">
            <ul className="mt-1 space-y-2">
              {[
                'A button on your own website that links to the checkout URL — any site builder works.',
                'A link-in-bio, a DM, a WhatsApp status or an email signature.',
                'An invoice or a quote: paste the link next to the amount.',
                'An ad: point it straight at the checkout, with no cart in between.',
              ].map((t) => (
                <li key={t} className="flex gap-2.5 text-[13.5px] text-zinc-400">
                  <Check width={16} height={16} className="mt-0.5 shrink-0 text-success" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </Doc>

          <Doc id="troubleshooting" title="Troubleshooting">
            <div className="space-y-4">
              {[
                {
                  q: 'A payment method does not show on my checkout.',
                  a: 'It is either switched off, missing a required detail (a crypto method needs at least one wallet address), or not included in your plan. Checkout → Payment methods marks each one that is not live yet.',
                },
                {
                  q: 'A buyer says the delivery email never arrived.',
                  a: 'Ask them to check spam first. The same download link or licence key is always on their order page, which they can open from the customer portal with their order reference and email.',
                },
                {
                  q: 'Telegram test message fails.',
                  a: 'The bot is not an administrator of the channel, or the chat ID is missing its leading minus sign for groups. Re-run the chat ID button.',
                },
                {
                  q: 'A checkout link returns "not found".',
                  a: 'The product is inactive, or its URL slug was changed after the link was shared. Open the product, check it is active, and copy the link again.',
                },
              ].map((t) => (
                <div key={t.q}>
                  <h3 className="text-[14px] font-semibold text-white">{t.q}</h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-zinc-400">{t.a}</p>
                </div>
              ))}
            </div>

            <div className="glass mt-8 flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-zinc-300">Still stuck? Support answers within 24h.</p>
              <Link to="/contact" className="btn-secondary shrink-0">
                Contact support
                <ArrowRight width={16} height={16} />
              </Link>
            </div>
          </Doc>
        </div>
      </div>

      <CtaBand
        title="Read enough? Take your first payment."
        sub="Start a free trial and switch on the rails that work in your market."
      />
    </>
  )
}
