import { NextResponse } from "next/server";
import { isValidOwner } from "@repomind/github";

/** `/{owner}` isn't ours: send people to the GitHub profile (05 §10.2 rule 3). */
export async function GET(_req: Request, ctx: { params: Promise<{ owner: string }> }) {
  const { owner } = await ctx.params;
  if (!isValidOwner(owner)) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(`https://github.com/${owner}`, 307);
}
