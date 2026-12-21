/** Frame for the privacy policy and terms (RM-0805): title, date, and the MDX body. */
export function LegalArticle({ title, intro, updated, children }: { title: string; intro: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="lx-wrap lx-page">
      <header className="lx-page-head">
        <p className="lx-page-meta">
          Last updated <time dateTime={updated}>{new Date(`${updated}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}</time>
        </p>
        <h1>{title}</h1>
        <p>{intro}</p>
      </header>
      <article className="lx-prose">{children}</article>
    </div>
  );
}
