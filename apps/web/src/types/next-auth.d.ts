import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user?: DefaultSession["user"] & {
      /** RepoMind user id (UUID). */
      id: string;
      githubUserId: string;
      githubUsername: string;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    githubUserId?: string;
    githubUsername?: string;
  }
}
