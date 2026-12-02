import type { NextRequest } from "next/server";
import { liveHandlers } from "@/lib/apiV1/routes";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return (await liveHandlers()).snapshot(req, ctx);
}
