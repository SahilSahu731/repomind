import type { NextRequest } from "next/server";
import { liveExploreHandlers } from "@/lib/apiV1/exploreRoutes";

/** `GET /-/api/v1/explore?framework=&cursor=&limit=` (RM-0803, 05 §9.2). */
export async function GET(req: NextRequest) {
  return (await liveExploreHandlers()).explore(req);
}
