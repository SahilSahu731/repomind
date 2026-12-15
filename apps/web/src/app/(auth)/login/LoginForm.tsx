"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { CircleNotch, GithubLogo } from "@phosphor-icons/react";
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
      title={
        <>
          Welcome to <span className="pf-faint">RepoMind.</span>
        </>
      }
      subtitle="Sign in with GitHub to keep your maps and follow the repositories you care about."
    >
      <button
        type="button"
        onClick={loginWithGitHub}
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className="pf-btn-brand pf-auth-github"
      >
        {isSubmitting ? <CircleNotch className="pf-spin" size={20} aria-hidden /> : <GithubLogo size={20} weight="fill" aria-hidden />}
        {isSubmitting ? "Opening GitHub…" : "Continue with GitHub"}
      </button>
      {error && (
        <p role="alert" className="pf-auth-error">
          {error}
        </p>
      )}
      <p className="pf-auth-note">
        Signing in only identifies you. Private repositories need a separate
        GitHub App installation, and you choose exactly which ones.
      </p>
    </AuthFrame>
  );
}
