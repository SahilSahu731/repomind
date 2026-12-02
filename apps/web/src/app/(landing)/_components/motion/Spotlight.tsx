"use client";

import { useRef } from "react";

/** A section whose soft light follows the pointer. Pure CSS variables, no re-renders. */
export function Spotlight({ children, className, id, ...rest }: React.HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLElement>(null);
  return (
    <section
      ref={ref}
      id={id}
      className={className ? `lx-spot ${className}` : "lx-spot"}
      onPointerMove={(e) => {
        const r = ref.current!.getBoundingClientRect();
        ref.current!.style.setProperty("--mx", `${e.clientX - r.left}px`);
        ref.current!.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
      {...rest}
    >
      {children}
    </section>
  );
}
