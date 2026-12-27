export class TrialSchedulingError extends Error {
  readonly status = 403;
  constructor(message: string, readonly code = "TRIAL_SCHEDULING_LIMIT") { super(message); }
}
export class TrialBusinessError extends Error {
  readonly status = 403;
  readonly code = "TRIAL_BUSINESS_USED";
  constructor() { super("This social business account has already used a Rumi free trial. Choose a paid plan to connect it here."); }
}
