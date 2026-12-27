import { Link, useParams } from 'react-router-dom'
import useSeo, { faqSchema } from '../lib/useSeo.js'
import CtaBand from '../components/CtaBand.jsx'
import Faq from '../components/Faq.jsx'
import NotFound from './NotFound.jsx'
import { post, sortedPosts } from '../data/posts.js'
import { formatDate } from './Blog.jsx'

const ORIGIN = 'https://www.methodepay.com'

export default function BlogPost() {
  const { slug } = useParams()
  const entry = post(slug)
  if (!entry) return <NotFound />
  return <Article entry={entry} />
}

/** Renders the structured body blocks. Keeps authoring in data, not JSX. */
function Block({ block }) {
  switch (block.type) {
    case 'h2':
      return <h2>{block.text}</h2>
    case 'h3':
      return <h3>{block.text}</h3>
    case 'ul':
      return (
        <ul>
          {block.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )
    case 'ol':
      return (
        <ol>
          {block.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ol>
      )
    case 'note':
      return (
        <aside className="mt-7 border-l-4 border-note bg-ink-800 p-5 text-[15.5px] leading-relaxed text-zinc-200">
          {block.text}
        </aside>
      )
    case 'table':
      return (
        <div className="mt-7 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr>
                {block.head.map((h) => (
                  <th
                    key={h}
                    className="border-b border-white/10 pb-2.5 pr-5 text-sm font-semibold text-zinc-500"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row[0]}>
                  {row.map((cell, i) => (
                    <td
                      key={i}
                      className={`border-b border-white/[0.12] py-3 pr-5 align-top ${
                        i === 0 ? 'font-semibold text-white' : 'text-zinc-400'
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'cta':
      return (
        <p className="mt-8">
          <Link to={block.href} className="btn-primary !text-pine-900 !no-underline">
            {block.text}
          </Link>
        </p>
      )
    case 'links':
      return (
        <>
          <h3>{block.title}</h3>
          <ul>
            {block.items.map((l) => (
              <li key={l.href}>{l.href.startsWith('/') ? <Link to={l.href}>{l.text}</Link> : <a href={l.href} rel="noopener">{l.text}</a>}</li>
            ))}
          </ul>
        </>
      )
    default:
      return <p>{block.text}</p>
  }
}

const schemas = new Map(sortedPosts.map((p) => [p.slug, schemaFor(p)]))
const schemaOf = (entry) => schemas.get(entry.slug)

/** Built once per post, so the object stays the same between renders. */
function schemaFor(entry) {
  const article = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: entry.title,
    description: entry.description,
    datePublished: entry.date,
    dateModified: entry.updated ?? entry.date,
    author: { '@type': 'Organization', name: 'MethodePay', url: ORIGIN },
    publisher: { '@type': 'Organization', name: 'MethodePay', url: ORIGIN },
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${ORIGIN}/blog/${entry.slug}` },
    keywords: entry.tags.join(', '),
  }
  return entry.faqs ? [article, faqSchema(entry.faqs)] : article
}

function Article({ entry }) {
  const more = sortedPosts.filter((p) => p.slug !== entry.slug).slice(0, 2)

  useSeo({
    title: entry.title,
    description: entry.description,
    path: `/blog/${entry.slug}`,
    jsonLd: schemaOf(entry),
  })

  return (
    <>
      <header className="bg-pine text-pure">
        <div className="container-page pb-14 pt-10 sm:pb-20 sm:pt-16">
          <Link to="/blog" className="rounded text-sm font-semibold text-pure/80 underline underline-offset-4 hover:text-pure">
            All articles
          </Link>
          <h1 className="mt-6 max-w-4xl text-4xl font-extrabold leading-[1.05] sm:text-5xl">{entry.title}</h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-pure/85">{entry.excerpt}</p>
          <p className="mt-6 text-sm text-pure/75">
            <time dateTime={entry.date}>{formatDate(entry.date)}</time>, {entry.readingTime} minute read
            {entry.updated && entry.updated !== entry.date ? `, updated ${formatDate(entry.updated)}` : ''}
          </p>
        </div>
      </header>

      <article className="container-page grid gap-12 pt-12 sm:pt-16 lg:grid-cols-[1fr_18rem] lg:items-start">
        <div className="prose-mp min-w-0 max-w-[44rem] [&>:first-child]:mt-0">
          {entry.body.map((block, i) => (
            <Block key={i} block={block} />
          ))}
          {entry.faqs ? (
            <>
              <h2 className="!mb-5">Common questions</h2>
              <Faq items={entry.faqs} defaultOpenFirst={false} />
            </>
          ) : null}
        </div>

        <aside className="lg:sticky lg:top-24">
          <div className="glass p-5">
            <p className="text-sm font-bold text-white">Take payments this week</p>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              WhatsApp, crypto and bank transfer need no processor approval.
            </p>
            <Link to="/#create-link" className="btn-primary mt-4 w-full">
              Create a payment link
            </Link>
          </div>

          {more.length > 0 ? (
            <nav className="glass mt-4 p-5" aria-label="More posts">
              <p className="text-sm font-bold text-white">
                Read next
              </p>
              <ul className="mt-3 grid gap-3">
                {more.map((p) => (
                  <li key={p.slug}>
                    <Link
                      to={`/blog/${p.slug}`}
                      className="block text-sm font-medium leading-snug text-zinc-300 hover:text-white"
                    >
                      {p.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </aside>
      </article>

      <CtaBand />
    </>
  )
}
