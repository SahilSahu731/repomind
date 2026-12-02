import { NextResponse } from "next/server";

/** Unknown `/-/…` paths belong to GitHub's legacy `-` account (05 §10.2 rule 5). */
export async function GET(_req: Request, ctx: { params: Promise<{ rest: string[] }> }) {
  const { rest } = await ctx.params;
  return NextResponse.redirect(`https://github.com/-/${rest.map(encodeURIComponent).join("/")}`, 307);
}
