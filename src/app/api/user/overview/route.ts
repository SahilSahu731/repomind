import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { fail, ok } from "@/lib/api";
import { getApiError } from "@/lib/errors";
import { getAccountOverview } from "@/lib/accountOverview";

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      const error = getApiError("UNAUTHORIZED");
      return fail(error.code, error.message, error.status);
    }

    return ok(await getAccountOverview(session.user));
  } catch {
    const error = getApiError(
      "ANALYSIS_FAILED",
      "Your account overview could not be loaded"
    );
    return fail(error.code, error.message, error.status);
  }
}
