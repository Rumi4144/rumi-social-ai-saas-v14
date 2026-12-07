import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { hashShareToken } from "@/lib/agency/share";
import CampaignApprovalReview from "@/components/CampaignApprovalReview";
import PortalPrintButton from "@/components/PortalPrintButton";

function PortalNotice({
  title,
  body,
}: {
  title: string;
  body: string;
}) {
  return (
    <div className="portal">
      <div className="portalbrand">RUMI SOCIAL AI</div>
      <h1>{title}</h1>
      <p>{body}</p>
      <p>
        <Link className="button" href="/">
          Back to homepage
        </Link>
      </p>
      <p>
        <a href="mailto:rumi@rumiguitars.com">Contact support</a>
        {" · "}
        <Link href="/login">Sign in</Link>
      </p>
    </div>
  );
}

export default async function Portal({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const share = await prisma.approvalShare.findUnique({
    where: { tokenHash: hashShareToken(token) },
  });

  if (!share) {
    return (
      <PortalNotice
        title="This review link is no longer available."
        body="Ask the person who shared it for a fresh link, or contact support if you still need access."
      />
    );
  }

  if (share.expiresAt < new Date()) {
    return (
      <PortalNotice
        title="This review link has expired."
        body="Ask the person who shared it to send a new review link when the posts are ready again."
      />
    );
  }

  const campaign = await prisma.campaign.findFirst({
    where: {
      id: share.campaignId,
      brand: { organizationId: share.organizationId },
    },
    include: {
      items: { orderBy: { createdAt: "asc" } },
      brand: true,
    },
  });

  if (!campaign) {
    return (
      <PortalNotice
        title="This review link is no longer available."
        body="The posts for this link could not be found. Ask the person who shared it to send a new one."
      />
    );
  }

  if (!campaign.items.length) {
    return (
      <div className="portal">
        <div className="portalbrand">READY FOR YOUR REVIEW</div>
        <h1>{campaign.title}</h1>
        <p>
          Prepared for <b>{campaign.brand.name}</b>. There are no posts ready to review on this link yet.
        </p>
        <p role="status">
          Ask the person who shared this link to finish the pack, then open the link again.
        </p>
        <p>
          <a href="mailto:rumi@rumiguitars.com">Contact support</a>
          {" · "}
          <Link href="/">Back to homepage</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="portal">
      <div className="portalbrand">READY FOR YOUR REVIEW</div>
      <h1>{campaign.title}</h1>
      <p>
        Prepared for <b>{campaign.brand.name}</b>. Approve what looks right, or request changes—nothing goes live from this page.
      </p>
      <PortalPrintButton />
      <CampaignApprovalReview
        token={token}
        items={campaign.items.map(({ id, headline, caption, platform, type, mediaUrl }) => ({
          id,
          headline,
          caption,
          platform,
          type,
          mediaUrl,
        }))}
        allowComments={share.allowComments}
        status={share.status}
      />
    </div>
  );
}
