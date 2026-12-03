"use client";

import { useRouter } from "next/navigation";
import { RepoUrlInput } from "@repomind/ui";
import { repoMindPath } from "@repomind/github";

/** The design-system repo input, wired to open the map (02 §8, 02 §10.5). */
export function MapRepoForm({ label, autoFocus }: { label?: string; autoFocus?: boolean }) {
  const router = useRouter();
  return (
    <RepoUrlInput
      {...(label ? { label } : {})}
      {...(autoFocus ? { autoFocus } : {})}
      onSubmit={(repo) => router.push(repoMindPath(repo))}
    />
  );
}
