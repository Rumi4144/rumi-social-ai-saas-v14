import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token")?.trim() || "";
  if (token.length < 20) {
    return NextResponse.json({ status: "invalid" as const });
  }

  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      email: true,
      acceptedAt: true,
      expiresAt: true,
      organization: { select: { name: true } },
    },
  });

  if (!invitation) {
    return NextResponse.json({ status: "invalid" as const });
  }

  if (invitation.acceptedAt) {
    return NextResponse.json({
      status: "accepted" as const,
      organizationName: invitation.organization.name,
    });
  }

  if (invitation.expiresAt < new Date()) {
    return NextResponse.json({
      status: "expired" as const,
      organizationName: invitation.organization.name,
    });
  }

  return NextResponse.json({
    status: "valid" as const,
    organizationName: invitation.organization.name,
    email: invitation.email.trim().toLowerCase(),
  });
}
