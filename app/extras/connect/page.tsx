import { currentUserId } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { domainOf } from "@/lib/extras/routing";
import Connect from "./Connect";

export default async function Page() {
  const userId=await currentUserId();
  const user=await prisma.user.findUniqueOrThrow({where:{id:userId},select:{isSuperAdmin:true}});
  const brands=await prisma.brand.findMany({
    where:{organization:{status:"active",...(!user.isSuperAdmin ? {memberships:{some:{userId,role:{not:"viewer"}}}} : {})}},
    select:{id:true,name:true,websiteUrl:true,organizationId:true,organization:{select:{name:true}}},
    orderBy:{name:"asc"}
  });
  return <Connect user={userId} businesses={brands.map(b=>({
    id:b.id,name:b.name,workspace:b.organization.name,organizationId:b.organizationId,domain:domainOf(b.websiteUrl)
  }))}/>;
}
