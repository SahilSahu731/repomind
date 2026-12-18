"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Input } from "@repomind/ui";
import { compareHref, isRefLike } from "@/lib/compare/spec";

/** Two refs and a button. An empty base means the default branch. */
export function CompareForm({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const [base, setBase] = useState("");
  const [head, setHead] = useState("");
  const [tried, setTried] = useState(false);
  const baseOk = base.trim() === "" || isRefLike(base.trim());
  const headOk = isRefLike(head.trim());
  return (
    <form
      className="rm-cmp-form"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (baseOk && headOk) router.push(compareHref(owner, repo, base.trim() || null, head.trim()));
      }}
    >
      <label className="rm-field">
        <span>Base</span>
        <Input value={base} onChange={(e) => setBase(e.target.value)} placeholder="Default branch" spellCheck={false} autoCapitalize="off" invalid={tried && !baseOk} />
      </label>
      <span className="rm-cmp-arrow" aria-hidden="true">
        …
      </span>
      <label className="rm-field">
        <span>Compare with</span>
        <Input value={head} onChange={(e) => setHead(e.target.value)} placeholder="Branch, tag or commit" spellCheck={false} autoCapitalize="off" invalid={tried && !headOk} required />
      </label>
      <Button variant="primary" type="submit">
        Compare
      </Button>
      {tried && !(baseOk && headOk) && (
        <p role="alert" className="rm-cmp-problem">
          Enter a branch, tag or commit as it appears on GitHub, such as <code>main</code>, <code>v2.0.0</code> or <code>a1b2c3d</code>.
        </p>
      )}
    </form>
  );
}
