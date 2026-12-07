import { redirect } from "next/navigation";
import { auth } from "@/auth";

export const metadata = {
  title: "Sign in",
  description:
    "Sign in to review this week's posts and keep publishing with confidence.",
};

export default async function LoginLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user) redirect("/post-login");
  return children;
}
