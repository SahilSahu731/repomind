import { BrandMark } from "@/components/BrandMark";

/** The RepoMind wordmark: a square mark and a lowercase name, in the current text colour. */
export function Logo({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center font-medium ${className}`} style={{ gap: size * 0.34 }}>
      <span className="grid flex-none place-items-center rounded-[22%] bg-current" style={{ width: size, height: size }} aria-hidden>
        <BrandMark className="size-[74%] text-[var(--logo-cut,#000)]" />
      </span>
      <span className="leading-none tracking-[-0.035em]" style={{ fontSize: size * 0.86 }}>
        repomind
      </span>
    </span>
  );
}
