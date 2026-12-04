export type Status = "draft" | "pending_review" | "approved" | "published" | "rejected";

// Allowed moves. Editors cannot approve, reject or publish; admins can do everything.
const MOVES: Record<Status, { to: Status; label: string; adminOnly: boolean }[]> = {
  draft: [{ to: "pending_review", label: "Send for review", adminOnly: false }],
  pending_review: [
    { to: "approved", label: "Approve", adminOnly: true },
    { to: "rejected", label: "Reject", adminOnly: true },
    { to: "draft", label: "Back to draft", adminOnly: false },
  ],
  approved: [
    { to: "published", label: "Publish", adminOnly: true },
    { to: "pending_review", label: "Back to review", adminOnly: true },
  ],
  published: [{ to: "approved", label: "Unpublish", adminOnly: true }],
  rejected: [{ to: "draft", label: "Reopen as draft", adminOnly: false }],
};

export const STATUS_LABEL: Record<Status, string> = {
  draft: "Draft", pending_review: "Pending review", approved: "Approved",
  published: "Published", rejected: "Rejected",
};

export function movesFor(status: Status, role: string) {
  return MOVES[status].filter((m) => !m.adminOnly || role === "admin");
}

export function canMove(from: Status, to: Status, role: string) {
  return movesFor(from, role).some((m) => m.to === to);
}
