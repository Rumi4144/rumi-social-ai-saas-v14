import { redirect } from "next/navigation";
import { auth } from "@/auth";

export const metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user) redirect("/post-login");
  return children;
}
