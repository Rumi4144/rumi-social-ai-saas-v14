import { redirect } from "next/navigation";
import { auth } from "@/auth";

export const metadata = {
  title: "Forgot password",
  description: "Reset your Rumi Social AI password and get back to this week's posts.",
};

export default async function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user) redirect("/post-login");
  return children;
}
