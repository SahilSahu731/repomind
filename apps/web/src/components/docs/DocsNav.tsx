"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavPage {
  slug: string;
  title: string;
  section: string;
}

/** Left navigation for the docs, grouped by section (RM-0804, 02 §10.5). */
export function DocsNav({ pages }: { pages: NavPage[] }) {
  const pathname = usePathname();
  const sections = [...new Set(pages.map((p) => p.section))];
  return (
    <nav aria-label="Docs" className="lx-docs-nav">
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
    </nav>
  );
}
