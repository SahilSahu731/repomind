import type { NextRequest } from "next/server";
import { z } from "zod";
import { corsOk, rejectDisallowedCorsOrigin, withCors } from "@/lib/cors";
import { getExtensionPrincipal } from "@/lib/extensionAuth";
import { getAnalysisResultByRepoId, getLatestCompletedRepo, getRepoByIdForUser } from "@/lib/supabaseDb";
import { generateWithGemini, hasGeminiKey } from "@/lib/ai";

const repoPart = z.string().regex(/^[\w.-]+$/);
const repository = z.object({ owner: repoPart, repo: repoPart, branch: z.string().min(1).max(255).optional() });
const comparisonInput = z.object({
  repoA: repository.extend({ reportId: z.string().min(1).optional() }),
  repoB: repository,
});

export async function OPTIONS(req: NextRequest) {
  return corsOk(req.headers.get("origin"));
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const originRejection = rejectDisallowedCorsOrigin(origin);
  if (originRejection) return originRejection;

  try {
    const principal = await getExtensionPrincipal(req);
    if (!principal) {
      return withCors(
        { success: false, error: { code: "UNAUTHORIZED", message: "Authentication required" } },
        origin,
        401
      );
    }

    if (!hasGeminiKey()) {
      return withCors(
        { success: false, error: { code: "AI_UNAVAILABLE", message: "AI service not configured" } },
        origin,
        503
      );
    }

    const body = comparisonInput.safeParse(await req.json().catch(() => null));
    if (!body.success) {
      return withCors(
        { success: false, error: { code: "INVALID_INPUT", message: "Missing repo info for comparison" } },
        origin,
        400
      );
    }

    const { repoA, repoB } = body.data;
    const urlA = `https://github.com/${repoA.owner}/${repoA.repo}`;
    const urlB = `https://github.com/${repoB.owner}/${repoB.repo}`;
    const [rowA, rowB] = await Promise.all([
      repoA.reportId
        ? getRepoByIdForUser(repoA.reportId, principal.id)
        : getLatestCompletedRepo(principal.id, urlA, repoA.branch),
      getLatestCompletedRepo(principal.id, urlB, repoB.branch),
    ]);

    if (!rowA || rowA.status !== "COMPLETE" || rowA.githubUrl.toLowerCase() !== urlA.toLowerCase() || !rowB) {
      return withCors(
        { success: false, error: { code: "NOT_FOUND", message: "Both repos must be analyzed first" } },
        origin,
        404
      );
    }

    const [analysisA, analysisB] = await Promise.all([
      getAnalysisResultByRepoId(rowA.id),
      getAnalysisResultByRepoId(rowB.id),
    ]);

    if (!analysisA || !analysisB) {
      return withCors(
        { success: false, error: { code: "NOT_FOUND", message: "Analysis results missing for one or both repos" } },
        origin,
        404
      );
    }

    // Use AI to generate comparison
    const prompt = `Compare these two GitHub repositories:

## Repository A: ${repoA.owner}/${repoA.repo}
Summary: ${analysisA.summary}
Tech Stack: ${JSON.stringify(analysisA.techStack)}
Architecture: ${JSON.stringify((analysisA.architecture as Record<string, unknown>)?.pattern ?? "unknown")}

## Repository B: ${repoB.owner}/${repoB.repo}
Summary: ${analysisB.summary}
Tech Stack: ${JSON.stringify(analysisB.techStack)}
Architecture: ${JSON.stringify((analysisB.architecture as Record<string, unknown>)?.pattern ?? "unknown")}

Provide a structured comparison as JSON with this format:
{
  "summary": "Brief comparison overview",
  "similarities": ["list of similarities"],
  "differences": ["list of differences"],
  "recommendation": "Which to use and when",
  "scores": {
    "repoA": { "codeQuality": 0-10, "documentation": 0-10, "maintainability": 0-10 },
    "repoB": { "codeQuality": 0-10, "documentation": 0-10, "maintainability": 0-10 }
  }
}`;

    const response = await generateWithGemini({ prompt, responseMimeType: "application/json" });
    const comparison = JSON.parse(response);

    return withCors(
      {
        success: true,
        data: {
          repoA: { owner: repoA.owner, repo: repoA.repo },
          repoB: { owner: repoB.owner, repo: repoB.repo },
          comparison,
        },
      },
      origin
    );
  } catch (error: unknown) {
    console.error("[ext/compare] Error:", error);
    return withCors(
      { success: false, error: { code: "COMPARE_FAILED", message: "Failed to compare repositories" } },
      origin,
      500
    );
  }
}
