"use client";

import { useRef, useState } from "react";

/** A `<pre>` with a Copy button (RM-0804). The copied text is the block's visible text. */
export function CodeBlock(props: React.ComponentProps<"pre">) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div className="lx-code">
      <pre ref={ref} tabIndex={0} {...props} />
      <button
        type="button"
        className="lx-code-copy"
        aria-label={copied ? "Copied" : "Copy code"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(ref.current?.innerText.replace(/\n$/, "") ?? "");
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          } catch {
            // Clipboard refused (insecure context): the text is still selectable.
          }
        }}
      >
        <span aria-hidden="true">{copied ? "Copied" : "Copy"}</span>
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </div>
  );
}
