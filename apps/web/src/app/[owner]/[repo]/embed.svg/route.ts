import type { NextRequest } from "next/server";
import { embedHandlers } from "@/lib/embed/live";

/** README diagram (RM-0901), 04 §3.6. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ owner: string; repo: string }> }) {
  return embedHandlers().embed(req, ctx);
}
