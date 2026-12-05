import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { EXPLORE_CACHE_TAG, repoNameTag, repoTag } from "@/lib/cacheTags";
import { env } from "@/lib/env";
import { hasBearer } from "@/lib/internalAuth";

/**
 * Worker → web: a snapshot is ready, refresh this repository's cached pages and data (05 §7.2
 * step 9, RM-0506). Route Handlers can't call `updateTag` (Server Actions only), so this uses
 * `revalidateTag` with `expire: 0`: the next visitor gets the new map rather than a stale one.
 */

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  repositoryId: z.uuid(),
  owner: z.string().regex(/^[\w.-]{1,100}$/).optional(),
  name: z.string().regex(/^[\w.-]{1,100}$/).optional(),
  /** A featured repository: explore and the sitemap list it, so refresh them too. */
  featured: z.boolean().optional(),
});

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!env.INTERNAL_API_SECRET)
    return NextResponse.json({ success: false, error: { code: "NOT_FOUND" } }, { status: 404, headers: noStore });
  if (!hasBearer(request.headers.get("authorization"), env.INTERNAL_API_SECRET))
    return NextResponse.json({ success: false, error: { code: "UNAUTHORIZED" } }, { status: 401, headers: noStore });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ success: false, error: { code: "INVALID_INPUT" } }, { status: 400, headers: noStore });

  const { repositoryId, owner, name, featured } = parsed.data;
  const tags = [repoTag(repositoryId), ...(owner && name ? [repoNameTag(owner, name)] : []), ...(featured ? [EXPLORE_CACHE_TAG] : [])];
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  return NextResponse.json({ success: true, data: { revalidated: tags } }, { headers: noStore });
}
