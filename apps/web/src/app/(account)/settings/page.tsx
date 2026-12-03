import type { Metadata } from "next";
import { Card, ThemeToggle } from "@repomind/ui";
import { requireUser } from "@/lib/auth";
import { DangerZone, SignOutButton } from "./SettingsActions";

export const metadata: Metadata = { title: "Settings" };

/** Settings (RM-0705): read-only GitHub profile, sign out, and account deletion. */
export default async function SettingsPage() {
  const user = await requireUser("/settings");
  return (
    <>
      <h1>Settings</h1>
      <Card>
        <h2>Profile</h2>
        <div className="acct-profile">
          {user.image && (
            // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar.
            <img src={user.image} alt="" width={56} height={56} />
          )}
          <dl className="acct-dl">
            <dt>Name</dt>
            <dd>{user.name ?? "Not set"}</dd>
            <dt>GitHub</dt>
            <dd>
              <a href={`https://github.com/${user.login}`} rel="noopener noreferrer" target="_blank">
                @{user.login}
              </a>
            </dd>
            <dt>Email</dt>
            <dd>{user.row?.email ?? "Not shared"}</dd>
          </dl>
        </div>
        <p className="acct-muted" style={{ marginTop: 12 }}>
          This comes from GitHub and updates each time you sign in.
        </p>
        <div className="acct-row">
          <SignOutButton />
        </div>
      </Card>
      <Card>
        <h2>Appearance</h2>
        <p className="acct-muted">Light, dark, or follow your system. Applies to maps and your account pages.</p>
        <div className="acct-row">
          <ThemeToggle />
        </div>
      </Card>
      <Card className="acct-danger">
        <h2>Delete account</h2>
        <p className="acct-muted">
          You&apos;re signed out at once and your GitHub tokens are deleted. Everything else tied to your account is removed for good after 30
          days. Public maps stay, because they belong to their repositories, not to you.
        </p>
        <DangerZone />
      </Card>
    </>
  );
}
