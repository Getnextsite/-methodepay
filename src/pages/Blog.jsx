import { Link } from 'react-router-dom'
import useSeo from '../lib/useSeo.js'
import CtaBand from '../components/CtaBand.jsx'
import { sortedPosts } from '../data/posts.js'

const ORIGIN = 'https://www.methodepay.com'
const DESCRIPTION =
  'Practical writing about getting paid when card processors say no: declines, chargebacks, crypto settlement and the payment methods that work where cards do not.'

export function formatDate(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Blog',
  name: 'MethodePay blog',
  description: DESCRIPTION,
  url: `${ORIGIN}/blog`,
  blogPost: sortedPosts.map((p) => ({
    '@type': 'BlogPosting',
    headline: p.title,
    description: p.description,
    datePublished: p.date,
    dateModified: p.updated ?? p.date,
    url: `${ORIGIN}/blog/${p.slug}`,
  })),
}

function PostMeta({ entry }) {
  return (
    <p className="mt-3 text-sm text-zinc-500">
      <time dateTime={entry.date}>{formatDate(entry.date)}</time>, {entry.readingTime} minute read
    </p>
  )
}

export default function Blog() {
  useSeo({
    title: 'Blog: getting paid when the usual ways say no',
    description: DESCRIPTION,
    path: '/blog',
    jsonLd,
  })

  const [lead, ...rest] = sortedPosts

  return (
    <>
      <header className="bg-pine text-pure">
        <div className="container-page pb-14 pt-12 sm:pb-20 sm:pt-20">
          <h1 className="max-w-4xl text-4xl font-extrabold leading-[1.05] sm:text-6xl">Getting paid when the usual ways say no</h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-pure/85">{DESCRIPTION}</p>
        </div>
      </header>

      <div className="container-page">
        <article className="py-12 sm:py-16">
          <h2 className="max-w-4xl text-3xl font-extrabold leading-[1.08] sm:text-4xl">
            <Link to={`/blog/${lead.slug}`} className="rounded text-white underline-offset-4 hover:underline">
              {lead.title}
            </Link>
          </h2>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-zinc-400">{lead.excerpt}</p>
          <PostMeta entry={lead} />
        </article>

        <ul>
          {rest.map((p) => (
            <li key={p.slug} className="grid gap-x-10 gap-y-2 border-t border-white/[0.14] py-7 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
              <div>
                <h2 className="text-xl font-bold leading-snug">
                  <Link to={`/blog/${p.slug}`} className="rounded text-white underline-offset-4 hover:underline">
                    {p.title}
                  </Link>
                </h2>
                <PostMeta entry={p} />
              </div>
              <p className="text-[16px] leading-relaxed text-zinc-400">{p.excerpt}</p>
            </li>
          ))}
        </ul>
      </div>

      <CtaBand />
    </>
  )
}
