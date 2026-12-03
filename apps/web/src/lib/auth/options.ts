import "server-only";
import type { NextAuthOptions } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import { upsertUserFromGitHub } from "@repomind/db";
import { captureServer } from "@/lib/analyticsServer";
import { getCallbackPath } from "@/lib/authCallback";
import { env } from "@/lib/env";
import { getRepomindDb } from "@/lib/repomindDb";
import { isGitHubAuthProfile } from "@/types/auth";
import { storeTokens } from "./tokens";

/**
 * NextAuth v4 on the new schema (RM-0701, 04 §3.10, ADR-008): GitHub sign-in with the App's OAuth
 * client, JWT sessions carrying `users.id` and the GitHub id, tokens encrypted in `user_github_tokens`.
 */
export const authOptions: NextAuthOptions = {
  secret: env.NEXTAUTH_SECRET,
  providers: [
    GitHubProvider({
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      profile: (p) => ({ id: String(p.id), name: p.name || p.login, email: p.email ?? null, image: p.avatar_url }),
    }),
  ],
  callbacks: {
    // Sign-in needs the database; without one we refuse rather than issue a session with no user.
    signIn: ({ account, profile }) => account?.provider === "github" && isGitHubAuthProfile(profile) && getRepomindDb() !== null,

    async jwt({ token, account, profile }) {
      if (account?.provider !== "github" || !isGitHubAuthProfile(profile)) return token;
      const db = getRepomindDb();
      if (!db) return token;
      const { user, created } = await upsertUserFromGitHub(db.db, {
        githubUserId: Number(profile.id),
        login: profile.login,
        name: profile.name ?? null,
        avatarUrl: profile.avatar_url ?? null,
        email: profile.email ?? null,
      });
      token.id = user.id;
      token.githubUserId = String(user.githubUserId);
      token.githubUsername = user.login;
      if (typeof account.access_token === "string") {
        const a = account as typeof account & { refresh_token?: string; refresh_token_expires_in?: number };
        await storeTokens(db.db, user.id, {
          accessToken: account.access_token,
          expiresAt: typeof account.expires_at === "number" ? account.expires_at : null,
          refreshToken: typeof a.refresh_token === "string" ? a.refresh_token : null,
          refreshTokenExpiresAt: typeof a.refresh_token_expires_in === "number" ? Math.floor(Date.now() / 1000) + a.refresh_token_expires_in : null,
        });
      }
      captureServer(created ? "signed_up" : "signed_in", {});
      return token;
    },

    session({ session, token }) {
      if (!session.user || typeof token.id !== "string" || !token.githubUserId) {
        // A session without a RepoMind user is a signed-out session.
        const { user: _signedOut, ...anonymous } = session;
        return anonymous;
      }
      session.user.id = token.id;
      session.user.githubUserId = token.githubUserId;
      session.user.githubUsername = token.githubUsername ?? "github-user";
      return session;
    },

    redirect: ({ url, baseUrl }) => new URL(getCallbackPath(url, baseUrl), baseUrl).href,
  },
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
};
