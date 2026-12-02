import type { NextRequest } from "next/server";
import { liveHandlers } from "@/lib/apiV1/routes";

export async function POST(req: NextRequest, ctx: { params: Promise<{ owner: string; repo: string }> }) {
  return (await liveHandlers()).ensure(req, ctx);
}
