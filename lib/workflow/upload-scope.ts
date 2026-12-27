"use client";
import { useEffect, useRef } from "react";

// A pending decode or transfer belongs to the workspace and permission that
// started it. Loading a fresh catalog preserves the last known permission;
// a confirmed denial invalidates presenter operations immediately.
export function useUploadScope(organizationId: string | undefined, presenterAllowed: boolean | undefined) {
  const state = useRef({ organizationId, presenterAllowed: presenterAllowed === true, scopeRevision: 0, presenterRevision: 0, presenterSequence: 0, otherSequence: 0, mounted: true });
  const current = state.current;
  if (current.organizationId !== organizationId) {
    current.organizationId = organizationId; current.presenterAllowed = presenterAllowed === true;
    ++current.scopeRevision; ++current.presenterRevision;
  } else if (presenterAllowed !== undefined && current.presenterAllowed !== presenterAllowed) {
    current.presenterAllowed = presenterAllowed; ++current.presenterRevision;
  }
  useEffect(() => { state.current.mounted = true; return () => { state.current.mounted = false; ++state.current.scopeRevision; }; }, []);
  return {
    scopeRevision: current.scopeRevision,
    presenterRevision: current.presenterRevision,
    begin(requiresPresenter = false) {
      const started = state.current;
      if (!started.organizationId || !started.mounted || requiresPresenter && !started.presenterAllowed) return null;
      const channel = requiresPresenter ? "presenterSequence" : "otherSequence";
      const scopeRevision = started.scopeRevision, presenterRevision = started.presenterRevision, sequence = ++started[channel];
      return () => {
        const latest = state.current;
        return latest.mounted && latest[channel] === sequence && latest.scopeRevision === scopeRevision &&
          (!requiresPresenter || latest.presenterAllowed && latest.presenterRevision === presenterRevision);
      };
    },
  };
}
