import { redirect } from "next/navigation";
import { homeFor } from "@/lib/auth/roles";
import { getSession } from "@/lib/auth/session";

export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.profile.mustChangePassword) redirect("/change-password");
  redirect(homeFor(session.profile.role));
}
