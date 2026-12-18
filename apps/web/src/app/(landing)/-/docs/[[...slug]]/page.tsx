import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DOCS, docBySlug } from "@/content/docs/registry";
import { docHeadings } from "@/lib/docs";

type Props = { params: Promise<{ slug?: string[] }> };

// Unknown slugs render on demand and hit notFound(); with `dynamicParams = false` they would fall
// through to the map routes, which send `/-/…` paths to GitHub.
export const dynamicParams = true;

export function generateStaticParams() {
  return [{ slug: [] }, ...DOCS.map((d) => ({ slug: [d.slug] }))];
}

function pageFor(slug: string[] | undefined) {
  if (!slug || slug.length === 0) return null;
  if (slug.length !== 1) notFound();
  const doc = docBySlug(slug[0]!);
  if (!doc) notFound();
  return doc;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const doc = pageFor((await params).slug);
  if (!doc) {
    return {
      title: "Docs",
      description: "How to use RepoMind: the URL swap, reading the map, accuracy and limits, privacy, and answers to common questions.",
      alternates: { canonical: "/-/docs" },
    };
  }
  return {
    title: `${doc.title} · Docs`,
    description: doc.description,
    alternates: { canonical: `/-/docs/${doc.slug}` },
    openGraph: { title: `${doc.title} · RepoMind docs`, description: doc.description, images: "/opengraph-image" },
  };
}

/** One docs page from `src/content/docs/{slug}.mdx`, or the overview at `/-/docs` (RM-0804). */
export default async function DocsPage({ params }: Props) {
  const doc = pageFor((await params).slug);

  if (!doc) {
    return (
      <article className="lx-docs-article">
        <header className="lx-page-head">
          <h1>Docs</h1>
          <p>How to use RepoMind, what the map shows, and what the engine can and can&rsquo;t see.</p>
        </header>
        <ul className="lx-docs-cards">
          {DOCS.map((d) => (
            <li key={d.slug}>
              <Link href={`/-/docs/${d.slug}`}>
                <strong>{d.title}</strong>
                <span>{d.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      </article>
    );
  }

  const { default: Content } = (await import(`@/content/docs/${doc.slug}.mdx`)) as { default: React.ComponentType };
  const headings = docHeadings(doc.slug).filter((h) => h.level === 2);
  const index = DOCS.findIndex((d) => d.slug === doc.slug);
  const prev = DOCS[index - 1];
  const next = DOCS[index + 1];

  return (
    <div className="lx-docs-body">
      <article className="lx-docs-article">
        <header className="lx-page-head">
          <h1>{doc.title}</h1>
          <p>{doc.description}</p>
        </header>
        <div className="lx-prose">
          <Content />
        </div>
        <nav aria-label="Previous and next" className="lx-docs-pager">
          {prev ? (
            <Link href={`/-/docs/${prev.slug}`} rel="prev">
              <small>Previous</small>
              {prev.title}
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={`/-/docs/${next.slug}`} rel="next">
              <small>Next</small>
              {next.title}
            </Link>
          )}
        </nav>
      </article>
      {headings.length > 1 && (
        <nav aria-label="On this page" className="lx-docs-toc">
          <p className="lx-docs-nav-h">On this page</p>
          <ul>
            {headings.map((h) => (
              <li key={h.id}>
                <a href={`#${h.id}`}>{h.text}</a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
