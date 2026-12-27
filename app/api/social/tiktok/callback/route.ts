import { rejectTrialBusinessAfterRollback } from "@/lib/billing/trial-business";
import { TrialBusinessError } from "@/lib/billing/trial-policy-errors";
import { saveProviderAccount } from "@/lib/social/save-account";
import { WorkspacePlanLimitError } from "@/lib/billing/workspace-limits";
import { refreshExpiry } from "@/lib/tiktok/token-refresh";
import { tikTokOAuthConfig } from "@/lib/tiktok/oauth-config";
import { cookies } from "next/headers";
import { tenantContext } from "@/lib/auth/context";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { encryptSecret } from "@/lib/security/crypto";
import { verifyTikTokOAuthState } from "@/lib/social/oauth-state";

export async function GET(req: Request) {
  let trialOrganizationId: string | undefined;
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://rumi-social-ai-saas-v14.vercel.app";

  try {
    const url = new URL(req.url);

    const code = url.searchParams.get("code");
    const stateValue = url.searchParams.get("state");
    const oauthError = url.searchParams.get("error");

    if (oauthError) {
      return NextResponse.redirect(
        `${appUrl}/settings?tiktok=cancelled`
      );
    }

    if (!code || !stateValue) {
      throw new Error("TIKTOK_OAUTH_RESPONSE_INVALID");
    }

    const clientKey = process.env.TIKTOK_CLIENT_KEY;
    const clientSecret = process.env.TIKTOK_CLIENT_SECRET;

    if (!clientKey) {
      throw new Error("TIKTOK_CLIENT_KEY_MISSING");
    }

    if (!clientSecret) {
      throw new Error("TIKTOK_CLIENT_SECRET_MISSING");
    }

    const state = verifyTikTokOAuthState(stateValue);
    if(state.environment)throw new Error("TIKTOK_OAUTH_RESPONSE_INVALID");
    const configured = tikTokOAuthConfig(appUrl);
    const redirectUri = state.redirectUri || configured.redirectUri;
    // Only accept the configured registered callback, never a URL from query input.
    if (redirectUri !== configured.redirectUri) throw new Error("TIKTOK_REDIRECT_URI_INVALID");
    if (url.origin !== new URL(appUrl).origin) {
      if (url.origin !== new URL(redirectUri).origin) throw new Error("TIKTOK_REDIRECT_URI_INVALID");
      // Relay back to the initiating host before reading its host-only session/state cookie.
      // The token exchange still uses TikTok's original registered redirect URI.
      const destination = new URL("/api/social/tiktok/callback/", appUrl);
      destination.searchParams.set("code", code);
      destination.searchParams.set("state", stateValue);
      const response = NextResponse.redirect(destination.toString());
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("Referrer-Policy", "no-referrer");
      return response;
    }
    const ctx=await tenantContext();
    if(ctx.role==="viewer"||ctx.userId!==state.userId||ctx.organizationId!==state.organizationId||(await cookies()).get("tiktok_oauth")?.value!==stateValue)throw new Error("TIKTOK_WORKSPACE_FORBIDDEN");

    const [membership, oauthUser] = await Promise.all([
      prisma.membership.findFirst({
        where: {
          userId: state.userId,
          organizationId: state.organizationId,
        },
      }),
      prisma.user.findUnique({
        where: { id: state.userId },
        select: { isSuperAdmin: true },
      }),
    ]);

    if ((!membership || membership.role === "viewer") && !oauthUser?.isSuperAdmin) {
      throw new Error("TIKTOK_WORKSPACE_FORBIDDEN");
    }


    // Exchange authorization code for TikTok tokens.
    const tokenRes = await fetch(
      "https://open.tiktokapis.com/v2/oauth/token/",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          client_key: clientKey,
          client_secret: clientSecret,
          code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
        cache: "no-store",
      }
    );

    const tokenResult = await tokenRes.json();

    if (!tokenRes.ok || !tokenResult.access_token) {
      throw new Error(
        `TIKTOK_TOKEN_EXCHANGE_FAILED: ${
          tokenResult.error_description ||
          tokenResult.error ||
          "TikTok token request failed"
        }`
      );
    }

    const accessToken = String(tokenResult.access_token);
    const openId = String(tokenResult.open_id || "");

    if (!openId) {
      throw new Error("TIKTOK_OPEN_ID_MISSING");
    }

    // Retrieve the connected TikTok account's basic profile.
    const userInfoUrl =
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url";

    const userRes = await fetch(userInfoUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
    });

    const userResult = await userRes.json();
    const tikTokUser = userResult?.data?.user;

    if (!userRes.ok || !tikTokUser?.open_id) {
      throw new Error(
        "TIKTOK_USER_INFO_FAILED"
      );
    }

    if(String(tikTokUser.open_id)!==openId)throw new Error("TIKTOK_OPEN_ID_MISMATCH");
    const tokenBundle = JSON.stringify({
      accessToken,
      refreshToken: tokenResult.refresh_token || null,
      expiresIn: tokenResult.expires_in || null,
      expiresAt: tokenResult.expires_in
        ? Date.now() + Number(tokenResult.expires_in) * 1000
        : null,
      refreshExpiresIn: tokenResult.refresh_expires_in || null,
      refreshExpiresAt: refreshExpiry(tokenResult.refresh_expires_in),
      scope: tokenResult.scope || "user.info.basic",
      tokenType: tokenResult.token_type || "Bearer",
      openId,
    });

    const encryptedToken = encryptSecret(tokenBundle);

    trialOrganizationId = state.organizationId;
    await saveProviderAccount(state.organizationId, "tiktok", openId, tikTokUser.display_name || "TikTok", encryptedToken, !!oauthUser?.isSuperAdmin);

    const response=NextResponse.redirect(`${appUrl}/settings?tiktok=connected`);
    response.cookies.set("tiktok_oauth","",{path:"/api/social/tiktok",maxAge:0});
    return response;
  } catch (error) {
    if(error instanceof TrialBusinessError && trialOrganizationId)await rejectTrialBusinessAfterRollback(trialOrganizationId).catch(()=>console.error("TRIAL_BUSINESS_REJECTION_PENDING"));
    console.error("TikTok OAuth callback failed", error);

    const message =
      error instanceof Error ? error.message : "UNKNOWN_ERROR";

    const reason = error instanceof TrialBusinessError ? "trial_used" : error instanceof WorkspacePlanLimitError ? "plan_limit" : message.startsWith("TIKTOK_TOKEN_EXCHANGE_FAILED")
      ? "token_exchange"
      : message.startsWith("TIKTOK_USER_INFO_FAILED")
      ? "user_info"
      : message.startsWith("TIKTOK_WORKSPACE_FORBIDDEN")
      ? "workspace"
      : message.includes("TOKEN_ENCRYPTION_KEY_MISSING")
      ? "encryption_key_missing"
      : "callback";

    return NextResponse.redirect(
      `${appUrl}/settings?tiktok=error&reason=${reason}`
    );
  }
}
