"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

interface NavPage {
  slug: string;
  title: string;
  section: string;
}

/** Left navigation for the docs, grouped by section (RM-0804, 02 §10.5). */
export function DocsNav({ pages }: { pages: NavPage[] }) {
  const pathname = usePathname();
  // Phones only: the list is long, so it stays closed until asked for. Wider screens always show it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const sections = [...new Set(pages.map((p) => p.section))];
  return (
    <nav aria-label="Docs pages" className="lx-docs-nav" data-open={open || undefined}>
      <button type="button" className="lx-docs-toggle" aria-expanded={open} aria-controls="docs-pages" onClick={() => setOpenOn(open ? null : pathname)}>
        {open ? "Hide all pages" : "All pages"}
      </button>
      <div id="docs-pages" className="lx-docs-sections">
      {sections.map((s) => (
        <div key={s}>
          <p className="lx-docs-nav-h">{s}</p>
          <ul>
            {pages
              .filter((p) => p.section === s)
              .map((p) => {
                const href = `/-/docs/${p.slug}`;
                return (
                  <li key={p.slug}>
                    <Link href={href} aria-current={pathname === href ? "page" : undefined}>
                      {p.title}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
      </div>
    </nav>
  );
}
