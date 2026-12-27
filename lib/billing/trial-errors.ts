export class TrialAccessError extends Error{constructor(message:string,public status=403,public code="TRIAL_GUIDE_REQUIRED"){super(message);this.name="TrialAccessError";}}
