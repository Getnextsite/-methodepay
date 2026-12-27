import { Link } from 'react-router-dom'

/** Closing band. Sits directly on the footer, which shares its colour. */
export default function CtaBand({
  title = 'Your first payment link takes about a minute',
  sub = 'Say what you sell, set the amount and choose where the money goes. Free to build and preview, no card needed.',
}) {
  return (
    <section className="mt-20 border-b border-pure/15 bg-pine text-pure sm:mt-28">
      <div className="container-page grid gap-8 py-16 sm:py-20 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <h2 className="max-w-2xl text-3xl font-extrabold leading-[1.08] sm:text-5xl">{title}</h2>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-pure/80">{sub}</p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link to="/#create-link" className="btn-primary">
            Create a payment link
          </Link>
          <Link to="/pricing" className="btn border border-pure/30 text-pure hover:border-pure/70">
            Compare plans
          </Link>
        </div>
      </div>
    </section>
  )
}
