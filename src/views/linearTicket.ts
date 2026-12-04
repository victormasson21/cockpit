// linearTicket.ts — pure: turn a pasted Linear ticket id into its issue URL. No IO.
const LINEAR_ISSUE_BASE = "https://linear.app/elder/issue/";

// Null for blank input, so the caller can treat an empty submit as a no-op.
export function linearTicketUrl(raw: string): string | null {
  const id = raw.trim();
  return id ? `${LINEAR_ISSUE_BASE}${encodeURIComponent(id)}` : null;
}
