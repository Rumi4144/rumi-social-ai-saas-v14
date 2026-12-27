/** Safe shared error contract; no presenter images or server configuration. */
export class PresenterAccessError extends Error {
  constructor(message = "Choose a presenter included in this workspace's subscription.", public status = 403, public code = "PRESENTER_NOT_ALLOWED") {
    super(message);
    this.name = "PresenterAccessError";
  }
}
