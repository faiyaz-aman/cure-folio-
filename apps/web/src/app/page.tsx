import { redirect } from "next/navigation";
import { LandingPage } from "@/components/landing/LandingPage";
import { resolveViewer } from "@/lib/auth/guards";

export default async function HomePage() {
  const viewer = await resolveViewer();
  if (viewer.role === "staff") redirect("/staff");
  if (viewer.role === "patient") redirect("/patient");
  return <LandingPage />;
}
