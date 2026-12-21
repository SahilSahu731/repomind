import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MapRepoForm } from "@/components/MapRepoForm";
import { exploreQuerySchema, frameworkLabel } from "@/lib/explore";
import { loadExploreOrNull } from "@/lib/exploreServer";
import { ExploreGrid } from "./ExploreGrid";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const fw = typeof (await searchParams).framework === "string" ? ((await searchParams).framework as string) : null;
  const title = fw ? `Explore ${frameworkLabel(fw)} repository maps` : "Explore repository maps";
  return {
    title,
    description: "Interactive import maps of popular JavaScript and TypeScript repositories, computed from their real imports. Filter by framework and open any map.",
    // Filtered views are variations of one page.
    alternates: { canonical: "/explore" },
  };
}

/** `/explore` (RM-0803, 01 §8 F4, 02 §10.5): search, framework chips, and a card grid. */
export default async function ExplorePage({ searchParams }: Props) {
  const raw = await searchParams;
  const parsed = exploreQuerySchema.safeParse({ ...(typeof raw.framework === "string" ? { framework: raw.framework } : {}) });
  const framework = parsed.success ? (parsed.data.framework ?? null) : null;
  const data = await loadExploreOrNull({ ...(framework ? { framework } : {}), limit: 200 });

  return (
    <div className="lx-wrap lx-page lx-explore">
      <header className="lx-page-head">
        <h1>Explore</h1>
        <p>Maps of popular JavaScript and TypeScript repositories, ready to open. Every arrow is a real import.</p>
      </header>

      {data === null ? (
        <div className="lx-explore-unavailable" role="status">
          <p>Featured maps can&rsquo;t be loaded right now. You can still map any public repository:</p>
          <MapRepoForm />
        </div>
      ) : (
        <>
          {data.frameworks.length > 0 && (
            <nav aria-label="Filter by framework" className="lx-fchips">
              <Link href="/explore" className="lx-fchip" aria-current={framework === null ? "page" : undefined}>
                All
              </Link>
              {data.frameworks.map((f) => (
                <Link
                  key={f.id}
                  href={`/explore?framework=${encodeURIComponent(f.id)}`}
                  className="lx-fchip"
                  aria-current={framework === f.id ? "page" : undefined}
                >
                  {f.label} <span aria-hidden="true">{f.count}</span>
                  <span className="sr-only">({f.count} repositories)</span>
                </Link>
              ))}
            </nav>
          )}
          {data.items.length === 0 ? (
            <div className="lx-explore-unavailable">
              <p>
                {framework ? `No featured ${frameworkLabel(framework)} maps yet. ` : "No featured maps yet. "}
                Map any public repository:
              </p>
              <MapRepoForm />
            </div>
          ) : (
            <Suspense>
              <ExploreGrid cards={data.items} />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}
