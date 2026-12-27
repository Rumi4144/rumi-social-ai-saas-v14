// Unrestricted presenter access for existing tests of unrelated lab behavior.
// Presenter tenancy/tier/provenance enforcement has dedicated integration tests.
class PresenterAccessError extends Error { constructor(message = 'Presenter unavailable.', status = 403, code = 'PRESENTER_NOT_ALLOWED') { super(message); this.status = status; this.code = code; } }
module.exports = {
  catalog: { PresenterAccessError },
  presenters: {
    assertLabPresenterAccess: async () => {}, assertLabCustomPresenterAccess: async () => {}, identifyLabPresenterUpload: async () => undefined,
    resolveLabPresenterReference: async (_org, asset) => ({ image: asset?.url }),
  },
};
