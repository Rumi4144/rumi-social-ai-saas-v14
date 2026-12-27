import { readManagedTrialAccess } from "@/lib/billing/trial";
import { canManageBilling } from "@/lib/billing/access";
import TrialGuide from "@/components/trial/TrialGuide";
import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";
import ExtraWorkspace from "@/components/extras/ExtraWorkspace";
export default async function ExtrasPage(){
  const {context,recovery}=await studioPageContext();
  if(!context)return <StudioRecovery recovery={recovery!}/>;
  const trial=await readManagedTrialAccess(context.organizationId);
  if(trial.managed&&!trial.paid)return <TrialGuide canManageBilling={canManageBilling(context.role,context.isSuperAdmin)}/>;
  return <ExtraWorkspace/>;
}
