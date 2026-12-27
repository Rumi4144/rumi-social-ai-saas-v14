import { NextResponse } from "next/server";
import { PresenterAccessError } from "@/lib/presenter/errors";
import { TrialAccessError } from "@/lib/billing/trial-errors";
import { TrialBusinessError, TrialSchedulingError } from "@/lib/billing/trial-policy-errors";
export function apiError(error: unknown, fallback = "Request failed") {
  if (error instanceof PresenterAccessError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  if (error instanceof TrialAccessError || error instanceof TrialBusinessError || error instanceof TrialSchedulingError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  const message = error instanceof Error ? error.message : fallback;
  const status = message === "UNAUTHENTICATED" ? 401 : ["FORBIDDEN", "WORKSPACE_SUSPENDED"].includes(message) ? 403 : message === "NO_WORKSPACE" ? 404 : 500;
  return NextResponse.json({ error: status === 500 ? fallback : message }, { status });
}
