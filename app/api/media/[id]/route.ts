import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";
import { signedCreativeOrganization } from "@/lib/publishing/creative-media-url";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const organizationId = signedCreativeOrganization(new URL(req.url)) ||
      (await tenantContext().catch(() => null))?.organizationId;
    if (!organizationId) return new NextResponse("Not found", { status: 404 });

    const asset = await prisma.mediaAsset.findFirst({
      where: { id, organizationId },
    });

    if (
      !asset ||
      asset.status !== "ready" ||
      !asset.url ||
      asset.kind !== "social_creative"
    ) {
      return new NextResponse("Not found", {
        status: 404,
      });
    }

    if (!asset.url.startsWith("data:")) {
      return NextResponse.redirect(asset.url, { headers: { "Cache-Control": "private, no-store" } });
    }

    const match = asset.url.match(
      /^data:([^;,]+)(?:;charset=[^;,]+)?;base64,(.+)$/s
    );

    if (!match) {
      return new NextResponse("Invalid media", {
        status: 500,
      });
    }

    const contentType = match[1];
    const bytes = Buffer.from(match[2], "base64");

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control":
          "private, no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (error) {
    console.error("MEDIA_SERVE_ERROR", error);

    return new NextResponse("Media error", {
      status: 500,
    });
  }
}
