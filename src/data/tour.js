/**
 * The feature tour on the home page. `shot` is a capture of the real screen
 * (assets-src/shots) taken from a demo store; `plan` is set only when the
 * feature is not in every plan.
 */
export const tour = [
  {
    id: 'sell',
    title: 'Sell from anywhere',
    intro: 'A link, a button on your site or a full product page. You do not need a shop to start.',
    items: [
      { shot: 'app-links', title: 'Payment links', body: 'Name it, set the amount and send it by message, email or QR code. A link can close after one payment, stop after a number of sales, or expire on a date you pick.' },
      { shot: 'app-embed', title: 'Checkout on your website', body: 'Copy a short code into WordPress, Elementor, Shopify, Wix or any page. The checkout opens in a popup, sits in the page, or opens from a plain button.' },
      { shot: 'app-products', title: 'Products and delivery', body: 'Sell files, licence keys, timed access or things you ship. Digital orders are emailed to the buyer as soon as they are paid.' },
      { shot: 'app-fields', title: 'Your own checkout questions', body: 'Add dropdowns, tick boxes and text fields. The answers arrive with the order.' },
      { shot: 'app-offers', title: 'Add-ons and upsells', body: 'Offer an extra above the pay button and a second product after the sale.', plan: 'Professional' },
      { shot: 'app-subscriptions', title: 'Subscriptions and renewals', body: 'Give a product an access length. Buyers get a reminder before it ends and renew without losing days.', plan: 'Professional' },
    ],
  },
  {
    id: 'paid',
    title: 'See every payment arrive',
    intro: 'Money goes from your buyer to you. MethodePay records it, checks it and tells you.',
    items: [
      { shot: 'app-methods', title: 'Switch methods on and off', body: 'Each method has its own switch and setup steps. Buyers only see the ones that are ready to take money.' },
      { shot: 'app-crypto', title: 'Crypto checked on the blockchain', body: 'The right coin, the right amount, your address, enough confirmations and never used twice. Then the order is marked paid.' },
      { shot: 'app-balance', title: 'Your wallet balance', body: 'All your payout addresses added up in one place. MethodePay can only read them, and never asks for a recovery phrase.' },
      { shot: 'app-confirmations', title: 'Bank and cash payments', body: 'Buyers send their reference or proof. You approve it in one list, and delivery starts.' },
    ],
  },
  {
    id: 'protect',
    title: 'Lose fewer sales',
    intro: 'High-risk stores attract more fraud and more hesitation. These work on both.',
    items: [
      { shot: 'app-fraud', title: 'Fraud screening', body: 'Every checkout gets a score with the reasons in plain words. Flag risky ones, refuse them, or block an email, an IP address or a country.' },
      { shot: 'app-recovery', title: 'Abandoned checkout reminders', body: 'Buyers who leave get one email with their order ready to finish, and a discount if you want to add one.' },
      { shot: 'app-popups', title: 'Sales popups', body: 'Show your own messages and your real recent sales at checkout. Buyer names are never shown.' },
      { shot: 'app-tracking', title: 'Ad tracking', body: 'Count orders and sales in Meta, TikTok, Google Ads and Google Analytics. Buyers can be asked first, as EU and UK law requires.' },
    ],
  },
  {
    id: 'run',
    title: 'Run it as a business',
    intro: 'The parts you need once orders come in every day.',
    items: [
      { shot: 'app-reports', title: 'Financial reports', body: 'Revenue, refunds, average order and conversion for any dates, by method, product and country. Export to CSV.' },
      { shot: 'app-customers', title: 'Customers and invoices', body: 'Every buyer with their orders and total. They get their own page for downloads, renewals and invoices.' },
      { shot: 'app-monitoring', title: 'Provider status', body: 'Each method is checked with your own keys. You get an alert when one stops working, and another when it is back.' },
      { shot: 'app-team', title: 'Team access', body: 'Give staff their own sign-in and role. Everyone can protect theirs with two-factor codes.', plan: 'Professional' },
      { shot: 'app-webhooks', title: 'API and webhooks', body: 'Connect your own systems. Signed notifications are retried for a day if your server is down.', plan: 'Professional' },
      { shot: 'app-domain', title: 'Checkout on your own domain', body: 'Use an address such as pay.yourstore.com for checkout, links and emails.', plan: 'Agency' },
    ],
  },
]

export const alsoIncluded = ['Coupons', 'Printable invoices', 'Telegram and email alerts', 'Buyer page for past orders', 'Two-factor sign-in', 'Email, IP and country blocklists', 'CSV exports']

/** What a business the card companies call high-risk can switch on, and what each one asks for. */
export const riskRails = [
  { rail: 'crypto', name: 'Crypto to your wallet', needs: 'A wallet address', approval: 'None', reverse: 'No' },
  { rail: 'whatsapp', name: 'WhatsApp', needs: 'A phone number', approval: 'None', reverse: 'Depends how they pay you' },
  { rail: 'bank_transfer', name: 'Bank transfer', needs: 'A bank account', approval: 'None', reverse: 'Rarely' },
  { rail: 'western_union', name: 'Western Union', needs: 'Your name and ID', approval: 'None', reverse: 'No, once collected' },
  { rail: 'onramppay', name: 'Cards through an on-ramp', needs: 'A crypto address', approval: 'None for you; buyers may show ID', reverse: 'Handled by the on-ramp' },
  { rail: 'stripe', name: 'Stripe or PayPal', needs: 'An approved account', approval: 'Yes', reverse: 'Yes, for months' },
]
