import type { NextRequest } from "next/server";
import { liveExploreHandlers } from "@/lib/apiV1/exploreRoutes";

/** Static SVG mini-map of a public snapshot, for explore cards (RM-0803). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return (await liveExploreHandlers()).thumbnail(req, ctx);
}
