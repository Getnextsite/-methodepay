/**
 * Blog posts.
 *
 * Written against searches that come just before somebody buys: "stripe
 * declined my business", "accept payments without a merchant account",
 * "how to take payment in a country Stripe does not serve". A post that
 * answers the question honestly, including when the answer is not our
 * product, earns the link that a thin keyword page never will.
 *
 * Body blocks: p, h2, h3, ul, ol, note, table, cta, links. `faqs` adds a
 * question list with its own search markup.
 */

export const posts = [
  {
    slug: 'high-risk-payment-gateway',
    title: 'High-risk payment gateway: costs, approval and alternatives',
    description:
      'What a high-risk payment gateway costs, how approval works, what gets a merchant listed on MATCH, and how to take payments while you wait or if you are declined.',
    date: '2026-12-27',
    updated: '2026-12-27',
    readingTime: 7,
    tags: ['High-risk', 'Card processing'],
    excerpt:
      'Card companies call a business high-risk for its category as often as its conduct. Here is what a high-risk gateway really asks for, and how to keep selling without one.',
    body: [
      { type: 'p', text: 'A high-risk payment gateway takes card payments for businesses that ordinary processors decline. It works like any other gateway for your customer. The difference is behind it: a bank that has agreed to take on your category, and charges for the risk.' },
      { type: 'p', text: 'If you have just been declined, you have two jobs. Find out whether a high-risk account is worth applying for, and keep taking payments in the meantime. This guide covers both.' },
      { type: 'h2', text: 'What makes a business high-risk' },
      { type: 'p', text: 'Every processor draws its own line, so one can refuse what another accepts. Stripe’s own explanation names four kinds of risk:' },
      { type: 'ul', items: [
        'Disputes: travel, memberships, streaming, adult content, and items that cost $100 or more.',
        'Fraud: a lot of international sales, or sales into countries with high fraud rates.',
        'Finances: a weak track record, which includes simply being new.',
        'Rules: products that are regulated, or that could be soon.',
      ] },
      { type: 'p', text: 'Being high-risk is not the same as being banned. In its September 2026 list, Stripe prohibits adult content, gambling and debt relief outright, while travel booking services and online pharmacies are restricted, which means they need a closer look. Check the list before you apply anywhere: it saves a wasted application.' },
      { type: 'h2', text: 'What a high-risk payment gateway costs' },
      { type: 'p', text: 'Few providers publish full prices, because the rate depends on your category, volume and history. Ask about each of these lines, not only the percentage:' },
      { type: 'table', head: ['Cost', 'How it works', 'What to ask'], rows: [
        ['Rate per sale', 'Higher than a standard account', 'Is interchange included or added on top?'],
        ['Monthly and setup fees', 'Charged even when you sell nothing', 'What is the total in a month with no sales?'],
        ['Chargeback fee', 'Often $15 to $30 each in NerdWallet’s comparison', 'Is it refunded if I win?'],
        ['Rolling reserve', 'Part of every sale is held back for a set time', 'What percentage, for how long, and when is it reviewed?'],
        ['Early exit', 'Some contracts charge you to leave', 'What do I pay if I close in month three?'],
      ] },
      { type: 'p', text: 'The reserve hurts most. At 10% held for six months, a store selling $20,000 a month has $12,000 locked away before the first dollar comes back. If your margin is thin, work this out before you sign.' },
      { type: 'h2', text: 'How approval works' },
      { type: 'p', text: 'You apply to the provider, and it places you with a bank that accepts your category. Have these ready:' },
      { type: 'ul', items: [
        'Company documents and ID for the owners.',
        'Three to six months of bank and processing statements, if you have them.',
        'A live website with prices, delivery times, a refund policy and a way to reach you.',
        'An honest description of what you sell. A category hidden at the start is a reason to close the account later, with the balance on hold.',
      ] },
      { type: 'p', text: 'Be careful with anyone who promises guaranteed approval. The bank decides, not the salesperson.' },
      { type: 'h2', text: 'The numbers that get accounts closed' },
      { type: 'p', text: 'Once you are approved, disputes decide whether you stay. Two limits are worth knowing.' },
      { type: 'h3', text: 'Visa’s monitoring programme' },
      { type: 'p', text: 'Visa adds your fraud reports and disputes together and divides them by your settled online sales. Since 1 April 2026, a merchant in the US, Canada, the EU or Asia Pacific counts as excessive at 1.5% or more, once there are at least 1,500 fraud reports and disputes in a month. Your own provider can act well before that, because its limit across all its merchants is much lower.' },
      { type: 'h3', text: 'The MATCH list' },
      { type: 'p', text: 'MATCH is Mastercard’s record of merchants whose accounts were ended for cause. One of the reasons is chargebacks above 1% of monthly Mastercard sales and at least $5,000. A listing stays for five years, and only the bank that added you can ask for a correction. Other banks check it, so a listing makes the next application much harder.' },
      { type: 'note', text: 'If you are near these limits, slow down and refund early. A refund costs you one sale. A chargeback costs the sale, a fee, and part of your chance of keeping the account.' },
      { type: 'h2', text: 'How to take payments without a high-risk gateway' },
      { type: 'p', text: 'Applications take time and some are refused. These methods do not go through a card processor, so your category does not decide whether you can use them. You still have to follow the law where you and your buyer are.' },
      { type: 'table', head: ['Method', 'What you need', 'Can the buyer reverse it?'], rows: [
        ['Crypto to your own wallet', 'A wallet address', 'No'],
        ['Bank transfer', 'A bank account', 'Rarely'],
        ['WhatsApp', 'A phone number', 'Depends how they pay you'],
        ['Western Union', 'Your name and ID', 'No, once collected'],
        ['Card through an on-ramp', 'A crypto address', 'Handled by the on-ramp'],
      ] },
      { type: 'p', text: 'They ask more of the buyer than a card form does. An on-ramp may ask for ID, a bank transfer can take a day, and some people will not touch crypto. Offer two or three together and put the easiest one for your country first.' },
      { type: 'p', text: 'Because most of these cannot be reversed, buyers need another reason to trust you. Show a refund policy, answer messages quickly, and deliver when you said you would.' },
      { type: 'h2', text: 'Which should you choose?' },
      { type: 'ul', items: [
        'You sell mostly by card, in volume, with room in your margin: apply for a high-risk account, and read the reserve terms first.',
        'You are new, small, or outside the countries processors serve: start with methods that need no approval, and build a sales history.',
        'You already have an account: add a second way to pay now, before you need it. An account can be frozen without warning.',
        'You are on MATCH: a new card account will be hard to get for up to five years. Plan on other methods.',
      ] },
      { type: 'h2', text: 'Where MethodePay fits' },
      { type: 'p', text: 'MethodePay is not a high-risk merchant account, and it does not process cards itself. It is the checkout in front of your payment methods: crypto, WhatsApp, bank transfer, Western Union, card on-ramps, and Stripe or PayPal if you have them. Payments go straight to you, every order is recorded in one place, and plans start at $4.90 a month with no fee per sale.' },
      { type: 'p', text: 'You can create a payment link in about a minute and see how it looks to a customer. Building and previewing are free; you need a plan to take payments.' },
      { type: 'cta', text: 'Create a payment link', href: '/#create-link' },
      { type: 'links', title: 'Keep reading', items: [
        { text: 'Stripe declined your business. What now?', href: '/blog/stripe-declined-my-business' },
        { text: 'What each payment method needs', href: '/payments' },
      ] },
      { type: 'links', title: 'Sources', items: [
        { text: 'Visa: Acquirer Monitoring Program fact sheet', href: 'https://corporate.visa.com/content/dam/VCOM/corporate/visa-perspectives/security-and-trust/documents/visa-acquirer-monitoring-program-fact-sheet-2025.pdf' },
        { text: 'Stripe: terminated merchant files (MATCH)', href: 'https://docs.stripe.com/disputes/match' },
        { text: 'Stripe: high-risk merchant accounts explained', href: 'https://stripe.com/resources/more/high-risk-merchant-accounts-explained' },
        { text: 'Stripe: prohibited and restricted businesses', href: 'https://stripe.com/legal/restricted-businesses' },
        { text: 'NerdWallet: what is a high-risk merchant account', href: 'https://www.nerdwallet.com/business/software/learn/what-is-a-high-risk-merchant-account' },
      ] },
    ],
    faqs: [
      { q: 'What is a high-risk payment gateway?', a: 'A gateway that takes card payments for businesses ordinary processors decline, backed by a bank that has agreed to accept the category. It costs more and usually holds back part of each sale as a reserve.' },
      { q: 'Can I get a high-risk payment gateway with guaranteed approval?', a: 'No provider can honestly guarantee it. The bank behind the gateway decides after checking your documents, your history and the MATCH list.' },
      { q: 'How long does a MATCH listing last?', a: 'Five years. Only the bank that added you can ask for it to be corrected or removed.' },
      { q: 'Can a high-risk business take payments without a merchant account?', a: 'Yes. Crypto to your own wallet, bank transfer, WhatsApp and cash transfer need no card processor. Card on-ramps let buyers pay by card while you receive crypto. The business still has to be legal where you and your buyers are.' },
    ],
  },
  {
    slug: 'stripe-declined-my-business',
    title: 'Stripe declined your business. What now?',
    description:
      'Why card processors refuse legitimate merchants, what the decline actually means, and the payment rails that stay open when the big processors close.',
    date: '2026-11-19',
    updated: '2026-11-19',
    readingTime: 8,
    tags: ['Getting paid', 'Card processing'],
    excerpt:
      'A decline is a risk decision, not a verdict on your business. Here is what drives it and what you can still use.',
    body: [
      { type: 'p', text: 'You filled in the form, you uploaded the documents, and a week later an email arrived saying your business falls outside what they can support. No reason, no appeal, no human. If it helps: this happens to a lot of legitimate businesses, and it is almost never a judgement about whether you are honest.' },
      { type: 'h2', text: 'What a decline actually means' },
      { type: 'p', text: 'Card processors are underwriting risk, not assessing character. They are asking one question: if this merchant disappears tomorrow with money taken for goods not delivered, who pays the chargebacks? The answer is the processor. So they model the probability and refuse anything above a threshold.' },
      { type: 'p', text: 'Things that push you over that threshold have nothing to do with whether you are a good business:' },
      { type: 'ul', items: [
        'Selling digital goods that are delivered instantly and cannot be recovered.',
        'A high average order value with no trading history.',
        'Buyers concentrated in countries with high fraud rates, even if you are not in one.',
        'An industry with a historically high dispute rate — gaming, subscriptions, coaching, anything that looks like it could be a trial trap.',
        'Being registered somewhere the processor does not have an acquiring relationship.',
      ] },
      { type: 'h2', text: 'The things that do not work' },
      { type: 'p', text: 'Before the useful part, the three things people try first and regret.' },
      { type: 'h3', text: 'Applying again with different wording' },
      { type: 'p', text: 'Underwriting keeps a record. Reapplying with the same entity and a softened description usually gets a faster no, and sometimes gets the related accounts closed too.' },
      { type: 'h3', text: 'Using someone else account' },
      { type: 'p', text: 'This is the one that ends worst. The account holder carries the chargebacks, the processor treats it as misrepresentation, and when it unwinds it takes their account with it.' },
      { type: 'h3', text: 'Asking buyers to send PayPal Friends and Family' },
      { type: 'p', text: 'It breaches PayPal terms for commercial payments, it strips your buyer of any protection, and PayPal does reverse and limit over it. We support a manual PayPal rail and we still will not tell you to ask for Friends and Family.' },
      { type: 'h2', text: 'What does work: stop needing approval' },
      { type: 'p', text: 'Every rail that can decline you has one thing in common — somebody is taking settlement risk on your behalf. Rails where nobody takes that risk cannot refuse you, because there is nothing to refuse.' },
      { type: 'h3', text: 'Crypto straight to your own wallet' },
      { type: 'p', text: 'No account, no application, no underwriting. The buyer sends to an address you control. It is irreversible, which means no chargebacks ever, and it requires your buyer to already hold crypto.' },
      { type: 'h3', text: 'Card payments that settle to crypto' },
      { type: 'p', text: 'On-ramps let the buyer pay by card while you receive crypto at your own address. The on-ramp carries the card risk, not you. In practice this is the closest thing to card acceptance without a merchant account — a Bitcoin address is the only requirement.' },
      { type: 'h3', text: 'Bank transfer' },
      { type: 'p', text: 'Unglamorous and slow, and the fee on a large invoice is a rounding error next to card fees. Business buyers expect it. You match the reference against your statement and mark the order paid.' },
      { type: 'h3', text: 'The conversation' },
      { type: 'p', text: 'In a lot of markets the highest-converting checkout is a WhatsApp thread. The buyer taps one button, lands in a conversation that already has their order reference in it, and you agree payment like humans.' },
      { type: 'note', text: 'None of these are as convenient as a card button that settles itself. They are, however, available to you right now, and a slow payment you receive beats an instant one you are refused.' },
      { type: 'h2', text: 'The honest trade-off' },
      { type: 'p', text: 'Rails that settle themselves cost you approval and chargeback risk. Rails nobody can decline cost you manual work — somebody has to look at a transaction and confirm it. That is a real cost and you should price it in.' },
      { type: 'p', text: 'The way most merchants in this position end up working is to run several at once: whatever automatic rail they can get, plus two or three manual ones that catch the buyers the first one turns away. That is what MethodePay is built to do — eighteen rails, switched on individually, all on one checkout.' },
      { type: 'cta', text: 'See every rail, what it needs and what it costs you', href: '/payments' },
    ],
  },

  {
    slug: 'accept-payments-without-merchant-account',
    title: 'How to accept payments online without a merchant account',
    description:
      'Four ways to take money on a website with no merchant account, no business registration and no underwriting — and what each one actually costs you.',
    date: '2026-11-17',
    updated: '2026-11-19',
    readingTime: 7,
    tags: ['Getting paid', 'Guides'],
    excerpt:
      'A merchant account is one way to get paid, not the only one. Here are four that need nothing but an address or a phone number.',
    body: [
      { type: 'p', text: 'A merchant account exists so a bank can advance you money before a card settles, and claw it back if the buyer disputes. If you do not need that advance, you do not strictly need the account — you need a way for money to reach you.' },
      { type: 'h2', text: '1. Crypto to a wallet you control' },
      { type: 'p', text: 'What you need: one receive address per coin and network. That is the whole setup.' },
      { type: 'p', text: 'The buyer sees the address, a QR code and a reference. They send, they paste the transaction ID, you check the chain. Irreversible in both directions — nobody can chargeback you, and you cannot undo a mistake.' },
      { type: 'note', text: 'Use a self-custodial wallet, not an exchange deposit address. Exchanges read third-party deposits as merchant activity and freeze accounts over it. This is the single most common way people lose money doing this.' },
      { type: 'h2', text: '2. An on-ramp, so buyers can still use a card' },
      { type: 'p', text: 'The hard part of dropping card acceptance is that most buyers only have a card. On-ramps solve this: the buyer pays by card or a local method, the on-ramp handles the regulated bit, and you receive crypto.' },
      { type: 'p', text: 'You need a wallet address. The buyer may face an identity check, which is worth warning them about before they start rather than mid-payment, because that is where people abandon.' },
      { type: 'h2', text: '3. Bank transfer with a reference' },
      { type: 'p', text: 'Publish your account details and give every order a unique reference. The buyer quotes it, you match it against your statement.' },
      { type: 'p', text: 'One to three days, almost no fee on large amounts, no chargebacks. For B2B invoices this is often what the buyer wanted anyway.' },
      { type: 'h2', text: '4. Chat' },
      { type: 'p', text: 'In large parts of the world, selling happens in WhatsApp. The buyer taps a button on your page, an order is recorded, and the thread opens with the reference and amount already in it. You settle however you both prefer.' },
      { type: 'p', text: 'It does not scale past a certain volume and it converts better than anything else at low volume. Both are true.' },
      { type: 'h2', text: 'What it costs you' },
      { type: 'table', head: ['Rail', 'Setup', 'Settles', 'Your work per order'], rows: [
        ['Direct crypto', 'An address', 'Minutes', 'Check the chain'],
        ['On-ramp', 'An address', 'Minutes', 'None, or one check'],
        ['Bank transfer', 'Account details', '1–3 days', 'Match a reference'],
        ['WhatsApp', 'A phone number', 'Whenever you agree', 'A conversation'],
      ] },
      { type: 'p', text: 'The pattern worth noticing: the setup column is almost empty. What you are trading is ongoing manual effort for the absence of anyone who can refuse you.' },
      { type: 'cta', text: 'Compare every payment method side by side', href: '/payments' },
    ],
  },

  {
    slug: 'chargebacks-and-irreversible-rails',
    title: 'Chargebacks, and the rails that do not have them',
    description:
      'How a chargeback actually works, what it costs beyond the refund, and why irreversible payment rails change the economics of selling online.',
    date: '2026-11-12',
    readingTime: 6,
    tags: ['Risk', 'Card processing'],
    excerpt:
      'The refund is the small part. Here is what a chargeback really costs, and what changes when a payment cannot be reversed.',
    body: [
      { type: 'p', text: 'A chargeback is not a refund. A refund is you deciding to give money back. A chargeback is the buyer telling their bank the charge was wrong, and the bank taking it from your processor, who takes it from you.' },
      { type: 'h2', text: 'What it costs' },
      { type: 'ul', items: [
        'The money, reversed.',
        'A fee, typically fifteen to twenty-five dollars, win or lose.',
        'Your time assembling evidence, usually against a deadline.',
        'A mark on your chargeback ratio.',
      ] },
      { type: 'p', text: 'That last one is what actually hurts. Cross roughly one percent and processors place you in a monitoring programme; stay there and they close you. The fee is annoying; the ratio is existential.' },
      { type: 'h2', text: 'Friendly fraud' },
      { type: 'p', text: 'A large share of disputes are not fraud at all. The buyer forgot, or did not recognise the name on the statement, or found it easier to call the bank than to email you. You lose those as often as not, because the system is designed to favour the cardholder.' },
      { type: 'h2', text: 'Rails that cannot be reversed' },
      { type: 'p', text: 'Crypto, cash over a counter, and a completed bank transfer have no mechanism for the payer to claw funds back unilaterally. There is no dispute button because there is no intermediary holding the money.' },
      { type: 'p', text: 'This changes the economics in three ways. Your chargeback ratio stops being a thing you manage. You can sell to countries a card processor treats as high risk. And you can accept orders large enough that the dispute risk would have made them not worth taking.' },
      { type: 'h2', text: 'The cost side' },
      { type: 'p', text: 'Irreversibility cuts both ways. Your buyer has no recourse if you do not deliver, which means they are trusting you more than a card buyer has to. Earn it: say clearly what happens after payment, respond quickly, and publish a refund policy you actually honour — a voluntary refund on an irreversible rail is a new payment you choose to send.' },
      { type: 'p', text: 'And somebody has to verify each payment. That is the trade: no disputes, but no automation either, unless you pair it with a rail that settles itself.' },
      { type: 'cta', text: 'See which rails are reversible and which are not', href: '/payments' },
    ],
  },

  {
    slug: 'accept-crypto-payments-safely',
    title: 'Accepting crypto payments without losing money',
    description:
      'The practical mistakes that cost merchants real money when taking crypto — wrong networks, exchange deposit addresses, stale quotes — and how to avoid each.',
    date: '2026-11-05',
    readingTime: 7,
    tags: ['Crypto', 'Guides'],
    excerpt:
      'Taking crypto is easy. Taking it without losing some is a handful of specific habits.',
    body: [
      { type: 'p', text: 'Accepting crypto is genuinely simple: you publish an address, somebody sends to it. The complications are all in the details, and every one of them below has cost somebody their money.' },
      { type: 'h2', text: 'The network is part of the address' },
      { type: 'p', text: 'USDT on TRC20 and USDT on ERC20 are different tokens on different chains. Same name, different addresses, and a transfer sent to the wrong one is usually unrecoverable.' },
      { type: 'p', text: 'Always publish the coin and the network together, and store one address per pair rather than assuming a buyer will pick correctly.' },
      { type: 'h2', text: 'Never publish an exchange deposit address' },
      { type: 'p', text: 'This is the big one. Deposit addresses at an exchange are intended for your own funds. When money arrives from strangers, compliance reads it as operating a business through a personal account. Accounts get frozen and unfreezing means proving where every payment came from.' },
      { type: 'p', text: 'Use a self-custodial wallet for receiving and move funds to an exchange yourself if you need to convert.' },
      { type: 'h2', text: 'Quote for a window, not forever' },
      { type: 'p', text: 'If you price in dollars and settle in Bitcoin, the amount owed moves between the order and the transfer. Quote a rate that holds for a defined number of minutes and say so on the page. Fifteen is a reasonable default.' },
      { type: 'h2', text: 'Give every order a reference' },
      { type: 'p', text: 'Two buyers sending the same amount to the same address in the same hour is indistinguishable on-chain unless you asked each of them to tell you their transaction ID. Collect it, and tie it to the order.' },
      { type: 'h2', text: 'Decide what counts as paid' },
      { type: 'p', text: 'Seen in the mempool is not paid. Decide how many confirmations you need, write it down, and apply it consistently — more for large amounts. Then verify on a block explorer before releasing anything.' },
      { type: 'h2', text: 'What good looks like' },
      { type: 'ol', items: [
        'One address per coin and network, in a wallet you control.',
        'A QR code generated from that address so nobody mistypes it.',
        'A quote with a visible expiry.',
        'A unique reference, and a field for the transaction ID.',
        'A confirmation rule you follow every time.',
      ] },
      { type: 'p', text: 'MethodePay does the middle three for you: the QR is generated server-side from the address you entered, the quote window is configurable, and the reference is on every order.' },
      { type: 'cta', text: 'Read the direct crypto guide', href: '/payments/crypto' },
    ],
  },

  {
    slug: 'whatsapp-as-a-checkout',
    title: 'WhatsApp is a checkout, if you treat it like one',
    description:
      'Why chat converts better than a card form in many markets, and how to run it without losing orders in an inbox.',
    date: '2026-10-28',
    readingTime: 5,
    tags: ['Conversion', 'Chat'],
    excerpt:
      'Chat beats a card form in a lot of places. The failure mode is not conversion — it is record-keeping.',
    body: [
      { type: 'p', text: 'In large parts of Africa, South Asia, the Middle East and Latin America, buying something from a small business means messaging them. Not because people cannot use a card form, but because the conversation answers questions a form cannot.' },
      { type: 'h2', text: 'Why it converts' },
      { type: 'ul', items: [
        'The buyer can ask whether it will work for them before paying.',
        'Nobody is declined, because no processor is involved.',
        'Trust is personal: they are talking to a human, not a checkout.',
        'Payment can be whatever both of you already use.',
      ] },
      { type: 'h2', text: 'Why it goes wrong' },
      { type: 'p', text: 'The failure is never conversion. It is that nothing is written down. An order lives in a thread, the thread scrolls, and a week later you cannot say who paid, what for, or whether you delivered.' },
      { type: 'h2', text: 'Make the chat produce a record' },
      { type: 'p', text: 'The fix is to create the order before the conversation, not after. The buyer taps the button on your page; an order is recorded with a reference, product and amount; then the thread opens already containing those details.' },
      { type: 'p', text: 'Two things follow. You have a list of orders including the ones that never became a conversation — abandoned carts become visible instead of invisible. And when you do agree payment, you mark that order paid, which fires delivery and the receipt.' },
      { type: 'h2', text: 'Prefill the message' },
      { type: 'p', text: 'Open the thread with the order reference, product name and amount already in it. The buyer does not have to explain themselves and you do not have to ask. It sounds small; it is most of the friction.' },
      { type: 'h2', text: 'Know when to stop' },
      { type: 'p', text: 'Chat does not scale indefinitely. Past a few dozen orders a day it needs a person whose job it is. The usual path is to keep it as the rail that rescues sales an automatic one lost — the buyer who was declined, or who wants to ask one question first.' },
      { type: 'cta', text: 'Read the WhatsApp guide', href: '/payments/whatsapp' },
    ],
  },
]

export function post(slug) {
  return posts.find((p) => p.slug === slug) ?? null
}

export const sortedPosts = [...posts].sort((a, b) => (a.date < b.date ? 1 : -1))
