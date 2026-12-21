import { redirect } from "next/navigation";
import { parseAccountTab } from "../shell";

/**
 * Settings live in a dialog over the app (like Claude's), not on a page. This route stays so old
 * links and the header menu keep working: it opens the dashboard with the dialog on the asked tab.
 */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  redirect(`/dashboard?settings=${parseAccountTab(Array.isArray(tab) ? tab[0] : tab) ?? "profile"}`);
}
