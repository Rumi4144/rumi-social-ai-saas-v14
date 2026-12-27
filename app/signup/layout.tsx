import { redirect } from "next/navigation";
import { auth } from "@/auth";

export const metadata = {
  title: "Start free",
  description:
    "Verify your email, choose a monthly plan and confirm your card to start five days with 100 trial credits. Your selected plan then starts unless cancelled.",
};

export default async function SignupLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user) redirect("/post-login");
  return children;
}
