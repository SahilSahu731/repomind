"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { Github, LoaderCircle } from "lucide-react";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { getCallbackPath } from "@/lib/authCallback";

/** One plain message per NextAuth error code (RM-0702). Exported for tests. */
export function authErrorMessage(error: string | null): string | null {
  if (!error) return null;
  if (error === "SessionRequired") return "Please sign in to continue.";
  if (error === "Verification") return "That sign-in link has expired. Please try again.";
  if (error === "AccessDenied") return "GitHub authorization was declined. Please try again.";
  if (["OAuthCallback", "Callback", "OAuthCreateAccount", "EmailCreateAccount"].includes(error))
    return "GitHub sign-in couldn’t finish. Please try again.";
  if (error === "OAuthSignin") return "We couldn’t open GitHub sign-in. Please try again.";
  if (error === "Configuration") return "GitHub sign-in is temporarily unavailable. Please try again shortly.";
  if (error === "OAuthAccountNotLinked")
    return "This GitHub account couldn’t be linked. Try the GitHub account you used before.";
  return "Sign-in didn’t complete. Please try again.";
}

export function LoginForm() {
  const searchParams = useSearchParams();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const error = localError ?? authErrorMessage(searchParams.get("error"));

  async function loginWithGitHub() {
    if (isSubmitting) return;
    setLocalError(null);
    setIsSubmitting(true);
    try {
      const callbackUrl = getCallbackPath(searchParams.get("callbackUrl"), window.location.origin);
      await signIn("github", { callbackUrl });
    } catch {
      setLocalError("GitHub sign-in could not be reached. Please try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <AuthFrame
      title="Your codebase, understood."
      subtitle="Map the architecture, trace dependencies, and find where to start — in any repository."
    >
      <button
        type="button"
        onClick={loginWithGitHub}
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className="auth-github"
      >
        {isSubmitting ? <LoaderCircle className="auth-spin" size={20} /> : <Github size={20} />}
        {isSubmitting ? "Opening GitHub…" : "Continue with GitHub"}
      </button>
      {error && (
        <p role="alert" className="auth-error">
          {error}
        </p>
      )}
      <p className="auth-note">
        Signing in only identifies you. Private repositories need a separate
        GitHub App installation, and you choose exactly which ones.
      </p>
    </AuthFrame>
  );
}
