import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";
import { canManageBilling } from "@/lib/billing/access";
import TrialGuide from "@/components/trial/TrialGuide";
export default async function TrialPage(){const {context,recovery}=await studioPageContext();if(!context)return <StudioRecovery recovery={recovery!}/>;return <TrialGuide canManageBilling={canManageBilling(context.role,context.isSuperAdmin)}/>;}
