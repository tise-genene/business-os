import { redirect } from "next/navigation";
import { getOptionalSession } from "@/modules/identity/cookies";

export default async function HomePage() {
  const session = await getOptionalSession();
  if (!session) {
    redirect("/login");
  }
  if (!session.actorContext) {
    redirect("/onboarding");
  }
  redirect("/dashboard");
}
