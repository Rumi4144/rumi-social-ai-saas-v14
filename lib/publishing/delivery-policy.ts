// Only remove the renderer's known trailing production note.
export function publicCaption(text: string) {
  return text.replace(/(?:^|\s+)Video draft:\s*moving scenes,\s*audio,\s*accessibility review and final export are still required\.?\s*$/i, "");
}

type Delivery = { status: string; scheduledFor: string };
export function historicalIssue(rows: Delivery[], now: number) {
  const open = rows.filter(row => !["published", "cancelled"].includes(row.status));
  return open.length > 0 && open.every(row =>
    ["failed", "verification_pending"].includes(row.status) &&
    Date.parse(row.scheduledFor) < now - 7 * 86400000
  );
}
