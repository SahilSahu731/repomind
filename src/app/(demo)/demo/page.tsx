import { redirect } from "next/navigation";

// The public demo has been retired: the workspace requires a GitHub sign-in.
export default function DemoPage() {
  redirect("/login?callbackUrl=%2Fuser%2Fdashboard");
}
