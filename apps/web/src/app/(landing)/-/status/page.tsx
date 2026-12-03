import type { Metadata } from "next";
import { StatusBoard } from "@/components/status/StatusBoard";
import { INCIDENTS } from "@/content/legal/incidents";

export const metadata: Metadata = {
  title: "Status",
  description: "Live health of RepoMind: the website, the database, the analysis workers, and the queue, plus recent incidents.",
  alternates: { canonical: "/-/status" },
};

const date = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

/** Live health from `/api/health` and the recent incidents (RM-0805, 08 §5). */
export default function StatusPage() {
  return (
    <div className="lx-wrap lx-page">
      <header className="lx-page-head">
        <h1>Status</h1>
        <p>Live health of the website, the database, and the workers that build maps.</p>
      </header>
      <div className="lx-prose">
        <StatusBoard />
        <h2 id="incidents">Recent incidents</h2>
        {INCIDENTS.length === 0 ? (
          <p>No incidents reported in the last 90 days.</p>
        ) : (
          <ul className="lx-incidents">
            {INCIDENTS.map((i) => (
              <li key={`${i.date}-${i.title}`}>
                <h3>{i.title}</h3>
                <p className="lx-page-meta">
                  <time dateTime={i.date}>{date(i.date)}</time> · {i.status}
                </p>
                <p>{i.summary}</p>
              </li>
            ))}
          </ul>
        )}
        <p>
          Something broken that isn&rsquo;t listed here? <a href="https://github.com/SahilSahu731/repomind/issues">Open an issue on GitHub</a>.
        </p>
      </div>
    </div>
  );
}
