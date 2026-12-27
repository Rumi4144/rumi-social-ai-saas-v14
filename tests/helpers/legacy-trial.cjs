// Unrelated feature fixtures represent existing workspaces without a managed
// TRIAL_ACCESS record. Managed trial policy has dedicated integration tests.
class TrialAccessError extends Error { constructor(message='Trial action unavailable.',status=403,code='TRIAL_GUIDE_REQUIRED'){super(message);this.status=status;this.code=code;} }
class TrialSchedulingError extends Error {}
class TrialBusinessError extends Error {}
const none=async()=>{};
module.exports={
 '@/lib/http/errors':{apiError:(error,fallback='Request failed')=>({body:{error:['UNAUTHENTICATED','FORBIDDEN','WORKSPACE_SUSPENDED','NO_WORKSPACE'].includes(error?.message)?error.message:fallback},status:error?.message==='UNAUTHENTICATED'?401:['FORBIDDEN','WORKSPACE_SUSPENDED'].includes(error?.message)?403:error?.message==='NO_WORKSPACE'?404:500})},
 '@/lib/billing/trial':{TrialAccessError,assertTrialGenerationAccess:none,assertTrialParentRecoveryAccess:none,readManagedTrialAccess:async()=>({managed:false,paid:false,status:'legacy',record:null,slots:[]})},
 '@/lib/billing/trial-errors':{TrialAccessError},
 '@/lib/billing/trial-policy-errors':{TrialSchedulingError,TrialBusinessError},
 '@/lib/billing/trial-scheduling':{TrialSchedulingError,reserveTrialSchedulingInTransaction:none},
 '@/lib/billing/trial-business':{TrialBusinessError,assertAndClaimTrialBusinessInTransaction:none,claimExistingTrialBusinessesInTransaction:none,rejectTrialBusinessAfterRollback:none},
};
