"use client";

import { useRef } from "react";
import { useScrollProgress } from "./useScrollProgress";

/** Product shot that starts tipped back in 3D and lays flat as it scrolls into view. */
export function TiltStage({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useScrollProgress(ref, "--p", 0.75, -0.05);
  return (
    <div ref={ref} className="lx-stage">
      <div className="lx-stage-glow" aria-hidden="true" />
      <div className="lx-stage-inner">{children}</div>
    </div>
  );
}
