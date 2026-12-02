import { Fragment } from "react";
import { SparkGlyph } from "../icons/Glyphs";

const REPOS = [
  "vercel/next.js",
  "facebook/react",
  "sindresorhus/ky",
  "honojs/hono",
  "vitejs/vite",
  "TanStack/query",
  "withastro/astro",
  "colinhacks/zod",
  "trpc/trpc",
  "prisma/prisma",
  "remix-run/react-router",
  "supabase/supabase",
];

/** An endless strip of the kind of repositories RepoMind is made for. Pauses on hover. */
export function RepoMarquee() {
  const row = (hidden: boolean) => (
    <div className="lx-marquee-row" aria-hidden={hidden || undefined}>
      {REPOS.map((r) => (
        <Fragment key={r}>
          <span className="lx-marquee-item">
            <span>{r.split("/")[0]}/</span>
            {r.split("/")[1]}
          </span>
          <SparkGlyph size={14} className="lx-marquee-sep" />
        </Fragment>
      ))}
    </div>
  );
  return (
    <section className="lx-marquee-sec" aria-label="Made for repositories like these">
      <p className="lx-marquee-label">Made for repositories like</p>
      <div className="lx-marquee">
        {row(false)}
        {row(true)}
      </div>
    </section>
  );
}
