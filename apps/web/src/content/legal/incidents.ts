/**
 * Recent incidents for `/-/status` (RM-0805). Newest first. Add an entry for anything users
 * noticed (07 §7 step 5); the full write-up goes in roadmap/incidents/.
 */
export interface Incident {
  /** ISO date the incident started. */
  date: string;
  title: string;
  /** One or two plain sentences: what happened, what we did. */
  summary: string;
  status: "resolved" | "monitoring" | "investigating";
}

export const INCIDENTS: Incident[] = [];
