import { BrandMark } from "@/components/BrandMark";

/**
 * The RepoMind wordmark: the white-and-orange four-square mark on a transparent background
 * (white follows the current text colour), then the name. No tile behind the mark.
 */
export function Logo({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center font-medium ${className}`} style={{ gap: size * 0.4 }}>
      <BrandMark tight className="flex-none" style={{ width: size, height: size }} />
      <span className="leading-none tracking-[-0.035em]" style={{ fontSize: size * 0.86 }}>
        repomind
      </span>
    </span>
  );
}
