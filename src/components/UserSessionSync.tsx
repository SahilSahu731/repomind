"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { CREDITS_CHANGED_EVENT } from "@/lib/creditBalance";
import { useUserStore } from "@/lib/store/userStore";

export function UserSessionSync() {
  const { data: session, status } = useSession();
  const setUser = useUserStore((state) => state.setUser);
  const clearUser = useUserStore((state) => state.clearUser);

  useEffect(() => {
    if (status === "loading") return;
    if (!session?.user?.id) {
      clearUser();
      return;
    }

    const user = {
      id: session.user.id,
      name: session.user.name ?? null,
      email: session.user.email ?? null,
      image: session.user.image ?? null,
      plan: session.user.plan,
      creditsRemaining: session.user.creditsRemaining,
      githubUsername: session.user.githubUsername ?? null,
    };
    if (useUserStore.getState().user?.id !== user.id) setUser(user);

    let request: AbortController | undefined;
    async function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;

      try {
        const response = await fetch("/api/user/balance", { cache: "no-store", signal: controller.signal });
        const payload = (await response.json()) as
          | { success: true; data: { plan: typeof user.plan; creditsRemaining: number } }
          | { success: false };
        if (response.ok && payload.success && !controller.signal.aborted) {
          setUser({ ...user, plan: payload.data.plan, creditsRemaining: payload.data.creditsRemaining });
        }
      } catch {
        // Keep the latest known balance if storage is temporarily unavailable.
      }
    }

    void refresh();
    window.addEventListener(CREDITS_CHANGED_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      request?.abort();
      window.removeEventListener(CREDITS_CHANGED_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [clearUser, session, setUser, status]);

  return null;
}
