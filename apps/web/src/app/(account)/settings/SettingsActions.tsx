"use client";

import { signOut } from "next-auth/react";
import { useState } from "react";
import { Button, ConfirmDialog } from "@repomind/ui";

export function SignOutButton() {
  return <Button onClick={() => void signOut({ callbackUrl: "/" })}>Sign out</Button>;
}

export function DangerZone() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/-/api/v1/me", { method: "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
      await signOut({ callbackUrl: "/?deleted=1" });
    } catch {
      setBusy(false);
      setError("We couldn't delete your account. Please try again.");
    }
  };
  return (
    <div className="acct-row">
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete account…
      </Button>
      {error && (
        <p role="alert" className="acct-muted">
          {error}
        </p>
      )}
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={() => void confirm()} title="Delete your account" phrase="delete" busy={busy}>
        This signs you out and removes your account. Type <strong>delete</strong> to confirm.
      </ConfirmDialog>
    </div>
  );
}
