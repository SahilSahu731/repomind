"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { pageviewProperties, track } from "@/lib/analytics";

/** Sends `$pageview` on every route change: the first step of the funnel (RM-0807, 09 §9). */
export function PageviewTracker() {
  const pathname = usePathname();
  useEffect(() => {
    track("$pageview", pageviewProperties(pathname, window.location.search, document.referrer));
  }, [pathname]);
  return null;
}
