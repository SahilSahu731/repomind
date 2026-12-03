import type { Metadata } from "next";
import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";
import { MapRepoForm } from "@/components/MapRepoForm";

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: true } };

/** 02 §10.5: a short sentence, a link home, and a repo URL input. Both themes via the UI tokens. */
export default function NotFound() {
  return (
    <main id="main-content" className="rm-notfound rm-light">
      <div className="rm-notfound-card">
        <Link href="/" className="rm-notfound-brand" aria-label="RepoMind home">
          <BrandMark className="rm-notfound-mark" />
          RepoMind
        </Link>
        <p className="rm-notfound-code">404 · Page not found</p>
        <h1>We couldn&rsquo;t find that page.</h1>
        <p className="rm-notfound-text">
          The address may be mistyped, or the page has moved. To map a repository, enter it below.
        </p>
        <MapRepoForm label="GitHub repository to map" />
        <p className="rm-notfound-links">
          <Link href="/">Go to the home page</Link>
          <span aria-hidden="true">·</span>
          <Link href="/explore">Explore featured maps</Link>
          <span aria-hidden="true">·</span>
          <Link href="/-/docs">Read the docs</Link>
        </p>
      </div>
    </main>
  );
}
