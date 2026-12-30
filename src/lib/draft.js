import { signUpUrl } from './appUrl.js'

/**
 * The payment link a visitor sets up on the home page, on its way to a store.
 * It travels after "#" in the address, which browsers never send to a server.
 */
const KEY = 'mp-link-draft'

const STARTER_METHODS = ['whatsapp', 'crypto', 'bank_transfer', 'western_union']
const STARTER_DESIGNS = ['CLASSIC', 'LITE']

/** What the visitor picked that the Starter plan leaves out. */
export function missingOnStarter(draft) {
  const out = []
  if (draft.methods.length === 0) out.push('all 33 payment methods')
  else {
    const more = draft.methods.filter((m) => !STARTER_METHODS.includes(m)).length
    if (more) out.push(`${more} of the payment methods you picked`)
  }
  if (!STARTER_DESIGNS.includes(draft.design)) out.push(`the ${draft.design[0]}${draft.design.slice(1).toLowerCase()} design`)
  return out
}
export const planFor = (draft) => (missingOnStarter(draft).length ? 'professional' : 'starter')

const hash = (draft) => `#link=${encodeURIComponent(JSON.stringify(draft))}`
export const pricingUrl = (draft) => `/pricing${hash(draft)}`
export const planUrl = (plan, billing, draft) =>
  `${signUpUrl}?${draft ? 'from=link&' : ''}plan=${plan}&interval=${billing === 'monthly' ? 'month' : 'year'}${draft ? hash(draft) : ''}`

/** Takes the link out of the address, and keeps it for this tab so a reload does not lose it. */
export function takeDraft() {
  let raw = new URLSearchParams(window.location.hash.slice(1)).get('link')
  try {
    if (raw) {
      window.history.replaceState(window.history.state, '', window.location.pathname)
      window.sessionStorage.setItem(KEY, raw)
    } else raw = window.sessionStorage.getItem(KEY)
  } catch {
    // no storage: it still works until the page is reloaded
  }
  try {
    const d = JSON.parse(raw)
    if (!d || typeof d.title !== 'string' || typeof d.amount !== 'string' || !/^[A-Z]{3}$/.test(d.currency)) return null
    return {
      ...d,
      methods: Array.isArray(d.methods) ? d.methods.filter((m) => typeof m === 'string') : [],
      design: /^[A-Z]+$/.test(d.design) ? d.design : 'CLASSIC',
      image: typeof d.image === 'string' && d.image.startsWith('data:image/') ? d.image : undefined,
    }
  } catch {
    return null
  }
}
export function forgetDraft() {
  try {
    window.sessionStorage.removeItem(KEY)
  } catch {
    // nothing kept
  }
}

export function priceText(amount, currency) {
  const n = Number(String(amount).replace(',', '.'))
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(Number.isFinite(n) && n > 0 ? n : 0)
}
