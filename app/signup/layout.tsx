import { redirect } from "next/navigation";
import { auth } from "@/auth";

export const metadata = {
  title: "Start free",
  description:
    "Verify your email to unlock 100 trial credits. No card required—and you approve every post before anything goes live.",
};

export default async function SignupLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user) redirect("/post-login");
  return children;
}
