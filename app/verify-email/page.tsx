import { redirect } from "next/navigation";
import { auth } from "@/auth";
import VerifyEmail from "./verify-email";

export const metadata = {
  title: "Unlock your free week",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const session = await auth();
  if (session?.user) redirect("/post-login");
  const { token } = await searchParams;
  return <VerifyEmail token={typeof token === "string" ? token : ""} />;
}
