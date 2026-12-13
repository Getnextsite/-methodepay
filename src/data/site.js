// Single source of truth for site copy and pricing.

// Every rail the hosted checkout offers; `rail` picks its icon in public/rails.
export const paymentMethods = [
  { rail: 'stripe', name: 'Stripe', short: 'Cards worldwide' },
  { rail: 'paypal', name: 'PayPal', short: 'Wallet + cards' },
  { rail: 'op_stripe', name: 'Visa / Mastercard', short: 'Cards, no merchant account' },
  { rail: 'whatsapp', name: 'WhatsApp Pay', short: 'Chat to close' },
  { rail: 'crypto', name: 'Direct Crypto', short: 'USDT, BTC, ETH' },
  { rail: 'op_binance', name: 'Binance Pay', short: 'Pay from a Binance balance' },
  { rail: 'op_revolut', name: 'Revolut', short: 'Instant app transfer' },
  { rail: 'op_cashapp', name: 'Cash App', short: 'US buyers' },
  { rail: 'op_paypalus', name: 'PayPal (USA)', short: 'US PayPal accounts' },
  { rail: 'op_venmo', name: 'Venmo', short: 'US buyers' },
  { rail: 'op_skrill', name: 'Skrill', short: 'Pay from a Skrill wallet' },
  { rail: 'op_interac', name: 'Interac e-Transfer', short: 'Canadian bank accounts' },
  { rail: 'op_applepay', name: 'Apple Pay', short: 'One tap on Apple devices' },
  { rail: 'op_googlepay', name: 'Google Pay', short: 'One tap on Android and Chrome' },
  { rail: 'op_transak', name: 'Transak', short: 'Cards and bank transfer' },
  { rail: 'op_moonpay', name: 'MoonPay', short: 'Cards, international' },
  { rail: 'op_coinbase', name: 'Coinbase', short: 'Coinbase accounts' },
  { rail: 'op_robinhood', name: 'Robinhood', short: 'US accounts' },
  { rail: 'op_rampnetwork', name: 'Ramp Network', short: 'Cards and bank transfer' },
  { rail: 'op_banxa', name: 'Banxa', short: 'Cards and local banks' },
  { rail: 'op_topper', name: 'Topper', short: 'Cards, international' },
  { rail: 'op_blockchaincom', name: 'Blockchain.com', short: 'Blockchain.com accounts' },
  { rail: 'op_creditcard', name: 'Card via Stix', short: 'Credit and debit cards' },
  { rail: 'op_sardine', name: 'Sardine', short: 'US cards and banks' },
  { rail: 'op_particle', name: 'Particle Network', short: 'Cards to crypto' },
  { rail: 'onramppay', name: 'Cards / Bank / Crypto', short: 'OnRamPay, 20+ on-ramps' },
  { rail: 'alchemypay', name: 'Alchemy Pay', short: 'Embedded card-to-crypto' },
  { rail: 'bc_paypal', name: 'BTC-PayPal', short: 'Buy BTC in PayPal, send it to you' },
  { rail: 'bc_cashapp', name: 'BTC-Cash App', short: 'Buy BTC in Cash App, send it to you' },
  { rail: 'paypal_ff', name: 'PayPal Friends & Family', short: 'Direct PayPal transfer' },
  { rail: 'western_union', name: 'Western Union', short: 'Cash pickup, MTCN' },
  { rail: 'bank_transfer', name: 'Bank Transfer', short: 'Local IBAN / RIB / SEPA' },
  { rail: 'amazon_giftcard', name: 'Amazon eGift Card', short: 'Gift card codes' },
  { rail: 'manual', name: 'Manual methods ×5', short: 'M-Pesa, PIX, mobile money' },
]

export const checkoutDesigns = [
  {
    name: 'Classic',
    tag: 'Two-column',
    blurb: 'Order summary left, methods right. The layout nobody has to learn.',
  },
  {
    name: 'Lite',
    tag: 'Single column',
    blurb: 'Stripped to product, price, pay. Fastest path on a 3G phone.',
  },
  {
    name: 'Storefront',
    tag: 'Product-led',
    blurb: 'Gallery, description and price block for physical or digital goods.',
  },
  {
    name: 'Express',
    tag: 'One-tap',
    blurb: 'Method buttons above the fold. Built for repeat buyers.',
  },
  {
    name: 'Hero',
    tag: 'Landing page',
    blurb: 'Full-bleed headline and offer stack. Checkout as a sales page.',
  },
  {
    name: 'Trust',
    tag: 'Proof-heavy',
    blurb: 'Badges, guarantees and testimonials framing the pay button.',
  },
]

export const homeFeatures = [
  {
    icon: 'Wallet',
    title: '33 payment methods + your own',
    body: 'Cards, PayPal, Binance Pay, Revolut, Cash App, WhatsApp, crypto, bank transfer, Western Union and more — plus up to five methods you define yourself.',
  },
  {
    icon: 'Palette',
    title: '6 checkout designs',
    body: 'Classic, Lite, Storefront, Express, Hero and Trust. Switch design without touching a theme file or a line of CSS.',
  },
  {
    icon: 'Sliders',
    title: 'Live checkout editor',
    body: 'A design editor in your dashboard with side-by-side preview. Change colours, fonts, width, radius and logo — see it instantly.',
  },
  {
    icon: 'Bolt',
    title: 'Instant delivery',
    body: 'The moment an order is paid, the buyer gets their download link or licence key by email, and you get a Telegram alert with their details.',
  },
  {
    icon: 'Link',
    title: 'Direct payment links',
    body: 'Every product gets its own checkout link. Paste it in a DM, a bio, an invoice or an ad. No cart, no account, no funnel.',
  },
  {
    icon: 'Bell',
    title: 'Telegram + email alerts',
    body: 'Every order pings your phone the moment it lands, with the method used and the buyer’s details attached.',
  },
  {
    icon: 'Shield',
    title: 'Automatic crypto verification',
    body: 'The buyer pastes their transaction ID; MethodePay checks it on the blockchain (your wallet, the right amount, enough confirmations, never reused) and marks the order paid.',
  },
  {
    icon: 'Mail',
    title: 'Abandoned checkout recovery',
    body: 'Buyers who left without paying get one reminder with their order ready to finish and an optional discount. See exactly how much revenue came back.',
  },
  {
    icon: 'Users',
    title: 'Customer portal & invoices',
    body: 'Every buyer gets a page with their orders, downloads, renewals and printable receipts. Far fewer “where is my order?” messages.',
  },
  {
    icon: 'Chart',
    title: 'Financial reports',
    body: 'Gross, refunds, net, average order and checkout conversion for any period, compared with the one before. Broken down by method, product and country, and exported to CSV.',
  },
  {
    icon: 'Radar',
    title: 'Fraud screening',
    body: 'Every checkout is scored before the order exists: throwaway emails, bursts from one IP, country mismatches, reused bank references. Flag it for review or refuse it outright.',
  },
  {
    icon: 'Pulse',
    title: 'Provider monitoring & webhooks',
    body: 'Know the moment Stripe rejects your key or a rail stops opening, before buyers tell you. Signed webhooks retry for a day until your server answers.',
  },
]

export const featureGroups = [
  {
    id: 'payments',
    label: 'Payments',
    icon: 'Wallet',
    headline: 'Seventeen ways in. Zero gatekeepers.',
    intro:
      'Mainstream processors decline whole countries, whole industries and whole business models. MethodePay stops treating that as the end of the conversation — if one rail is closed, you switch on another.',
    items: [
      {
        title: 'Stripe & PayPal, when you have them',
        body: 'Full card and wallet checkout for the merchants who are approved. Keys go in once, and payments land straight in your orders list.',
      },
      {
        title: 'Alchemy Pay, embedded',
        body: 'The Alchemy Pay widget runs inside your checkout, not on a redirect. Buyers pay with local cards and wallets across 170+ countries and never leave your domain.',
      },
      {
        title: 'WhatsApp Pay',
        body: 'One tap opens a pre-filled WhatsApp thread with the order reference and amount. Where WhatsApp is the shop, this closes the sale in the app your customer already lives in.',
      },
      {
        title: 'Direct Crypto',
        body: 'Publish your own wallet addresses — USDT, BTC, ETH, anything with an address and a network. No custodian, no exchange account, no cut taken in the middle.',
      },
      {
        title: 'OnRamPay',
        body: 'Buyers with cash or a local card convert to crypto in the checkout flow and settle in one pass. You quote in your currency, they pay in theirs.',
      },
      {
        title: 'Western Union',
        body: 'Show your payout details, take the MTCN from the buyer, verify and release. The rail that reaches customers with no bank account at all.',
      },
      {
        title: 'Bank Transfer',
        body: 'Your IBAN, RIB, SWIFT or local account fields, rendered cleanly with a one-tap copy button and the reference the buyer needs to quote.',
      },
      {
        title: '5 fully customizable manual methods',
        body: 'M-Pesa, PIX, Orange Money, Vodafone Cash, a cousin with a POS terminal — you name the method, write the steps, upload a video tutorial and design the button. MethodePay does not care what the rail is called.',
      },
    ],
  },
  {
    id: 'design',
    label: 'Checkout Design',
    icon: 'Palette',
    headline: 'Six checkouts. One editor. No CSS.',
    intro:
      'Checkout is where the money leaves or stays. You get six tested layouts and a live editor to make any of them look like it was built for your brand.',
    items: [
      {
        title: 'Six layouts, one click apart',
        body: 'Classic, Lite, Storefront, Express, Hero and Trust each solve a different job — fast mobile, product-led, proof-heavy, repeat buyer. Swap between them and keep every setting.',
      },
      {
        title: 'Live side-by-side preview',
        body: 'The design editor lives in your dashboard. Controls on the left, real checkout on the right, updating as you drag — not after you save and reload.',
      },
      {
        title: 'Brand controls that matter',
        body: 'Accent and background colours, font family, layout width, corner radius and your logo. Enough to match a brand, not so much that you can break the layout.',
      },
      {
        title: 'Custom checkout fields',
        body: 'Add select and checkbox fields with your own labels and options — plan tier, delivery city, licence type, referral source. Values land on the order.',
      },
      {
        title: 'Trust badges, coupons, policy links',
        body: 'Money-back badges, secure-payment marks, discount codes, and privacy and terms links rendered inline where buyers look for them.',
      },
      {
        title: 'Order bump & upsell',
        body: 'Offer a one-click add-on right above the Pay button, and a second product after purchase. Prices are set by you and checked on the server, never by the browser.',
      },
      {
        title: 'Scan to continue on the phone',
        body: 'On a laptop, WhatsApp Pay shows a QR code so the buyer can finish in WhatsApp on their phone, with the order already written.',
      },
      {
        title: 'Mobile-first rendering',
        body: 'Every design is built phone-up: tap targets sized for thumbs, method lists that do not overflow, and forms that survive a slow connection.',
      },
    ],
  },
  {
    id: 'automation',
    label: 'Automation',
    icon: 'Bolt',
    headline: 'Manual payment. Automatic delivery.',
    intro:
      'The reason merchants avoid manual methods is the follow-up: checking proofs, emailing codes, chasing buyers at midnight. MethodePay does that part for you.',
    items: [
      {
        title: 'Instant delivery after payment',
        body: 'Attach a download link or a licence key to a product. When the order is paid it is emailed to the buyer straight away, so the wait between paying and getting access drops to seconds.',
      },
      {
        title: 'Telegram alert with full context',
        body: 'You get a message with the buyer’s name, email, the method they used, the amount and the exact code assigned. Verification takes one glance at your phone.',
      },
      {
        title: 'Direct payment links',
        body: 'Every product has its own checkout URL, ready the moment you save it. Drop it in a DM, an email signature, an ad or an invoice.',
      },
      {
        title: 'Email notifications both ways',
        body: 'Confirmation to the buyer, order alert to you, both sent the moment an order changes.',
      },
      {
        title: 'Automatic crypto verification',
        body: 'Transaction IDs are looked up on Bitcoin, Litecoin, Ethereum, BNB Chain, Polygon and TRON (USDT and USDC included). Right address, right amount, sent after the order, enough confirmations, never used twice. Then the order is paid and delivered, or flagged for you.',
      },
      {
        title: 'Abandoned checkout recovery',
        body: 'Unpaid checkouts get one reminder email after the delay you choose, linking back with the buyer’s details and your discount code already applied.',
      },
      {
        title: 'Webhooks that do not get lost',
        body: 'Signed like Stripe’s, retried six times over a day when your server is down, with a full delivery log, the reply your server gave, a test button and one-click resend.',
      },
      {
        title: 'Provider monitoring',
        body: 'Each switched-on rail is checked with your own credentials and against real checkouts from the last 24 hours. An email or Telegram message when one goes down, and another when it is back.',
      },
      {
        title: 'Subscriptions and renewals',
        body: 'Give a product an access length in days. Buyers are reminded before it ends and renew in one click, keeping the days they already paid for.',
      },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    icon: 'Shield',
    headline: 'One back office. Nothing to install.',
    intro:
      'No plugin to update and no server to look after. Sign in from any browser and every order, buyer and setting is already there.',
    items: [
      {
        title: 'Orders in one place',
        body: 'Filter by method, status and date. Open an order to see custom field values, proof of payment and the code assigned.',
      },
      {
        title: 'No WooCommerce, no WordPress',
        body: 'MethodePay is hosted, so there is no store software to install, update or secure. Fewer moving parts, fewer things to break.',
      },
      {
        title: 'Works with any website',
        body: 'Any site builder, any host, or no website at all. Link to your checkout from a button, a bio or a message — that is the whole integration.',
      },
      {
        title: 'Per-method controls',
        body: 'Enable, disable, reorder and rename any method. Set which ones show for which product, and hide the rest.',
      },
      {
        title: 'Your team, their own logins',
        body: 'Invite staff with their own login and role, so nobody shares a password and every change is traceable to a person.',
      },
      {
        title: 'Invoices and receipts',
        body: 'A clean A4 invoice for every order, a receipt once it is paid, with your business name, address and tax ID. Saved as PDF in one click, in any language.',
      },
      {
        title: 'Customer portal',
        body: 'Buyers sign in with their order reference and email to see every order, download what they bought, renew subscriptions and get receipts.',
      },
      {
        title: 'Confirmation channels you choose',
        body: 'Let buyers confirm a manual payment by WhatsApp (with QR), by email, or with a transaction ID. Any combination, every message carrying the order reference.',
      },
      {
        title: 'Financial reports',
        body: 'Revenue counted on the day the money arrived, refunds on the day they were made. Seven ready-made periods or your own dates, a daily chart, and a CSV your accountant can open.',
      },
      {
        title: 'Fraud screening and blocklists',
        body: 'An explainable score on every order, built only from your own store history. Block an email, a whole domain, an IP or a country, and see every checkout that was refused.',
      },
    ],
  },
]

export const steps = [
  {
    n: '01',
    title: 'Create your store',
    body: 'Sign up, name your store and you are in the dashboard. Fourteen days free, and no WooCommerce, server or theme to touch.',
  },
  {
    n: '02',
    title: 'Switch on your methods',
    body: 'Paste API keys for the processors you have, and write your own steps for the ones you do not — bank details, a WhatsApp number, an M-Pesa till, a wallet address.',
  },
  {
    n: '03',
    title: 'Share the link and get paid',
    body: 'Send the checkout link or put it behind a button on your site. Orders land in your dashboard, alerts land on your phone, and access is delivered automatically.',
  },
]

export const testimonials = [
  {
    quote:
      'Stripe closed our account for being in the wrong country. We moved to bank transfer plus a manual M-Pesa method and the revenue never actually stopped.',
    name: 'Amine B.',
    role: 'Digital courses · Casablanca',
    initials: 'AB',
  },
  {
    quote:
      'Half our buyers do not own a card. WhatsApp Pay and Western Union turned those conversations into orders instead of dead ends.',
    name: 'Chinelo O.',
    role: 'SaaS reseller · Lagos',
    initials: 'CO',
  },
  {
    quote:
      'We run 14 client sites on the Agency plan. Cloning a checkout takes minutes, and I stopped explaining WooCommerce to people who just wanted one pay button.',
    name: 'Dani R.',
    role: 'Web agency · São Paulo',
    initials: 'DR',
  },
  {
    quote:
      'The Telegram alert with the code already assigned is the whole product for me. I verify a payment from my phone in about four seconds.',
    name: 'Rizky P.',
    role: 'Subscription tools · Jakarta',
    initials: 'RP',
  },
]

export const plans = [
  {
    id: 'starter',
    name: 'Starter',
    tagline: 'One store, the rails that never say no.',
    monthly: 4.9,
    yearly: 39,
    popular: false,
    cta: 'Start with Starter',
    highlights: [
      'Up to 25 products',
      'WhatsApp Pay, Direct Crypto, Bank Transfer, Western Union',
      '1 method of your own',
      '2 checkout designs (Classic, Lite)',
      'Design editor — colours',
      'Custom fields and coupons',
      'Email support, 48h response',
    ],
  },
  {
    id: 'professional',
    name: 'Professional',
    tagline: 'Every method, every design, delivery on autopilot.',
    monthly: 11,
    yearly: 89,
    popular: true,
    cta: 'Start with Professional',
    highlights: [
      'Up to 500 products · 5 team seats',
      'All 33 payment methods, including Stripe, PayPal and on-ramps',
      'Up to 5 methods of your own',
      'All 6 checkout designs',
      'Full design editor — layout, fonts, spacing, logo',
      'Order bump & upsell, subscriptions and renewals',
      'Webhooks and API access',
      'Priority email support, 24h response',
    ],
  },
  {
    id: 'agency',
    name: 'Agency',
    tagline: 'A big catalogue, a team, and a human on setup day.',
    monthly: 24,
    yearly: 199,
    popular: false,
    cta: 'Start with Agency',
    highlights: [
      'Unlimited products · 20 team seats',
      'Everything in Professional',
      'Your own checkout domain',
      'All 6 checkout designs and the full editor',
      'Priority support + 1-on-1 setup call',
    ],
  },
]

export const comparison = [
  { row: 'Products', starter: 'Up to 25', professional: 'Up to 500', agency: 'Unlimited' },
  { row: 'Team seats', starter: '1', professional: '5', agency: '20' },
  {
    row: 'Payment methods',
    starter: 'WhatsApp Pay, Direct Crypto, Bank Transfer, Western Union',
    professional: 'All 33, including Stripe, PayPal, Alchemy Pay and the on-ramps',
    agency: 'All 33',
  },
  { row: 'Methods of your own', starter: '1', professional: 'Up to 5', agency: 'Up to 5' },
  {
    row: 'Checkout designs',
    starter: '2 designs (Classic, Lite)',
    professional: 'All 6 designs',
    agency: 'All 6 designs',
  },
  {
    row: 'Design editor',
    starter: 'Colours only',
    professional: 'Full editor — layout, fonts, spacing, logo',
    agency: 'Full editor',
  },
  { row: 'Instant delivery after payment', starter: true, professional: true, agency: true },
  { row: 'Telegram & email alerts', starter: true, professional: true, agency: true },
  { row: 'Checkout links for every product', starter: true, professional: true, agency: true },
  { row: 'Order bump & upsell', starter: false, professional: true, agency: true },
  { row: 'Subscriptions & renewals', starter: false, professional: true, agency: true },
  { row: 'Automatic crypto verification', starter: true, professional: true, agency: true },
  { row: 'Abandoned checkout recovery', starter: true, professional: true, agency: true },
  { row: 'Invoices & customer portal', starter: true, professional: true, agency: true },
  { row: 'Financial reports & CSV export', starter: true, professional: true, agency: true },
  { row: 'Fraud screening & blocklists', starter: true, professional: true, agency: true },
  { row: 'Provider monitoring & alerts', starter: true, professional: true, agency: true },
  { row: 'Webhooks with automatic retries', starter: false, professional: true, agency: true },
  { row: 'API access', starter: false, professional: true, agency: true },
  { row: 'Your own checkout domain', starter: false, professional: false, agency: true },
  { row: 'Custom checkout fields', starter: true, professional: true, agency: true },
  { row: 'Coupons', starter: true, professional: true, agency: true },
  {
    row: 'Support',
    starter: 'Email, 48h response',
    professional: 'Priority email, 24h response',
    agency: 'Priority support + 1-on-1 setup call',
  },
  { row: 'Hosting & updates', starter: 'Included', professional: 'Included', agency: 'Included' },
  { row: 'Free trial', starter: '14 days', professional: '14 days', agency: '14 days' },
]

export const homeFaqs = [
  {
    q: 'How does MethodePay protect me from fraud on manual payments?',
    a: 'Every checkout is scored before the order is created, from your own store history only: throwaway email addresses, many checkouts from one email or IP in an hour, a billing country that differs from where the buyer connects, unusually large orders, and a bank or transfer reference that was already used on another order. Risky orders are flagged with the reasons in plain words, or refused if you prefer, and you can block an email, a domain, an IP or a whole country in one click.',
  },
  {
    q: 'Can MethodePay confirm crypto payments by itself?',
    a: 'Yes. When a buyer submits their transaction ID, MethodePay looks it up on the blockchain and checks it paid your wallet, in the right coin, enough to cover the order, after the order was placed, with enough confirmations, and that it was never used for another order. Verified orders are marked paid and delivered automatically, or flagged for you to confirm if you prefer. Bitcoin, Litecoin, Ethereum, BNB Chain, Polygon and TRON are supported, including USDT and USDC.',
  },
  {
    q: 'Do I need WooCommerce?',
    a: 'No. MethodePay is a hosted checkout: no WooCommerce, no WordPress and no server of your own. You get a checkout, an orders dashboard and payment methods without installing anything.',
  },
  {
    q: 'Stripe rejected my business. Can I still use this?',
    a: 'Yes, and that is the reason MethodePay exists. Starter ships with WhatsApp Pay, Direct Crypto, Bank Transfer and Western Union — none of which require processor approval. You define the steps, the buyer follows them, and you confirm the payment.',
  },
  {
    q: 'What is a manual payment method exactly?',
    a: 'A method you define yourself: a name, a logo, a button, written instructions, an optional video tutorial and a proof-of-payment upload. Merchants use them for M-Pesa, PIX, Orange Money, local bank apps and cash agents. MethodePay handles the checkout, the order record and the delivery.',
  },
  {
    q: 'How does instant delivery work?',
    a: 'You attach a download link or a licence key to the product. When the order is paid — automatically for card and on-ramp rails, or when you confirm a manual payment — MethodePay emails it to the buyer straight away and sends you a Telegram alert. They get access in seconds instead of waiting for you to wake up.',
  },
  {
    q: 'Will it work with my existing website?',
    a: 'Yes. Your checkout is a hosted page with its own link, so it works with any website builder — or with no website at all. Link to it from a button, a bio, a message or an ad; your theme cannot break it.',
  },
  {
    q: 'Can I cancel anytime?',
    a: 'Yes. Plans are monthly or yearly with no contract. Cancel from your dashboard and you are not charged again. Every plan starts with a 14-day free trial.',
  },
]

export const pricingFaqs = [
  {
    q: 'Is there a free trial?',
    a: 'Yes. Every new store gets 14 days free with WhatsApp Pay, direct crypto and bank transfer switched on, up to three products and the Classic design. Pick a plan when you are ready to unlock the rest.',
  },
  {
    q: 'What is the difference between monthly and yearly?',
    a: 'Only the price. Yearly works out about a third cheaper than paying monthly. Both include every feature in the tier from day one, and hosting and updates are always included.',
  },
  {
    q: 'Why is Agency $199 when Professional is $89?',
    a: 'Because the plan is priced for people running a serious catalogue or billing clients: unlimited products, 20 team seats, your own checkout domain and a 1-on-1 setup call, so the first deployment does not eat a day of your time.',
  },
  {
    q: 'Can I upgrade later?',
    a: 'Yes, at any time. You pay the difference, prorated against what is left of your current term. Nothing needs to be set up again.',
  },
  {
    q: 'Is there really a refund?',
    a: 'Fourteen days, no interrogation. Email support, say it did not fit, and the payment goes back. If a payment method genuinely does not work in your country, we would rather refund you than argue about it.',
  },
  {
    q: 'Do you take a cut of my sales?',
    a: 'No. MethodePay never touches your money. Payments go directly from your buyer to your processor, your bank, your wallet or your phone. There is no transaction fee and no revenue share.',
  },
  {
    q: 'Which plan do I need for Stripe and PayPal?',
    a: 'Professional or Agency. Starter covers the methods that do not require processor approval — which is deliberate, because that is what most merchants in underserved markets are actually blocked on.',
  },
]

export const docsFaqs = [
  {
    q: 'Where do I sign in?',
    a: 'At app.methodepay.com, with the email you signed up with. Your store, products, orders and settings are all there, from any browser.',
  },
]
