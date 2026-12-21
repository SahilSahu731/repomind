import { DocsNav } from "@/components/docs/DocsNav";
import { DocsSearch } from "@/components/docs/DocsSearch";
import { DOCS } from "@/content/docs/registry";
import { docsSearchIndex } from "@/lib/docs";

/** Docs frame (RM-0804, 02 §10.5): search and left navigation, then the page. */
export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="lx-wrap lx-page lx-docs">
      <aside className="lx-docs-side">
        <DocsSearch index={docsSearchIndex()} />
        <DocsNav pages={DOCS.map(({ slug, title, section }) => ({ slug, title, section }))} />
      </aside>
      <div className="lx-docs-main">{children}</div>
    </div>
  );
}
