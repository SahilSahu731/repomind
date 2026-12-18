"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { DropdownMenu } from "@repomind/ui";

/**
 * The header's account control (RM-0706): "Sign in" when signed out; an avatar menu with
 * Dashboard, Settings, and Sign out when signed in. Keyboard accessible; Escape closes it.
 */
export function AccountMenu({ className }: { className?: string }) {
  const { data, status } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const user = data?.user;
  if (status === "loading") return <span className={`rm-account-placeholder ${className ?? ""}`} aria-hidden="true" />;
  if (!user) {
    const back = pathname && pathname !== "/login" ? `?callbackUrl=${encodeURIComponent(pathname)}` : "";
    return (
      <Link href={`/login${back}`} className={`rm-btn rm-btn-secondary rm-btn-sm ${className ?? ""}`}>
        Sign in
      </Link>
    );
  }
  const name = user.name ?? user.githubUsername ?? "Account";
  return (
    <span className={className}>
      <DropdownMenu
        label={`Account menu for ${name}`}
        trigger={
          <span className="rm-account-trigger">
            {user.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- GitHub avatars, tiny and already sized.
              <img src={`${user.image}${user.image.includes("?") ? "&" : "?"}s=48`} alt="" width={24} height={24} className="rm-avatar" />
            ) : (
              <span className="rm-avatar rm-avatar-fallback" aria-hidden="true">
                {name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="rm-account-name">{name}</span>
          </span>
        }
        items={[
          { id: "dashboard", label: "Dashboard", onSelect: () => router.push("/dashboard") },
          { id: "settings", label: "Settings", onSelect: () => router.push("/dashboard?settings=profile") },
          { id: "signout", label: "Sign out", onSelect: () => void signOut({ callbackUrl: "/" }) },
        ]}
      />
    </span>
  );
}
