"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#000", color: "#fff", fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "24px" }}>
          <div style={{ width: "100%", maxWidth: "720px", padding: "64px 0", textAlign: "center" }}>
            <p style={{ fontFamily: "monospace", fontSize: "10px", letterSpacing: ".14em", textTransform: "uppercase", color: "#e2c27e" }}>RepoMind · System interruption</p>
            <h1 style={{ margin: "24px auto 0", maxWidth: "620px", fontSize: "clamp(38px, 7vw, 64px)", fontWeight: 500, lineHeight: 1.04, letterSpacing: "-.045em" }}>We lost the map for a moment.</h1>
            <p style={{ margin: "24px auto 0", maxWidth: "520px", fontSize: "16px", lineHeight: 1.65, color: "rgba(255,255,255,.65)" }}>The error has been recorded when monitoring is configured. You can safely retry without changing any repository.</p>
            {error.digest ? <p style={{ marginTop: "16px", fontFamily: "monospace", fontSize: "11px", color: "rgba(255,255,255,.5)" }}>Reference · {error.digest}</p> : null}
            <button type="button" onClick={() => unstable_retry()} style={{ marginTop: "32px", minHeight: "48px", border: 0, borderRadius: "999px", background: "#fff", color: "#1a0a10", padding: "0 26px", fontSize: "15px", fontWeight: 500, cursor: "pointer" }}>Try RepoMind again</button>
          </div>
        </main>
      </body>
    </html>
  );
}
