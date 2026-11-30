export function canManageBilling(role: string, isSuperAdmin = false) { return isSuperAdmin || role === "owner" || role === "admin" || role === "superadmin"; }
export function billingBaseUrl(env: NodeJS.ProcessEnv = process.env) {
  let value = env.NEXT_PUBLIC_APP_URL;
  if (env.VERCEL_ENV === "preview") {
    // The branch hostname is stable across redeployments and preserves preview cookies.
    const hostname = env.VERCEL_BRANCH_URL || env.VERCEL_URL;
    if (!hostname) throw new Error("Billing preview return address is not configured.");
    value = `https://${hostname}`;
  }
  if (!value) throw new Error("Billing return address is not configured.");
  const url = new URL(value);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("Invalid billing return address.");
  return url.origin;
}
