// CreateWorktreeButton.tsx — the app-wide "turn this item into a worktree" affordance (the logo).
// On click it hands the item's input to the shared deduce→create flow.
import type { MouseEvent } from "react";
import { useSettings } from "../settings/store";
import type { WorktreeSource } from "../worktrees/worktreeContext";
import { Logo } from "./Logo";
import "./CreateWorktreeButton.css";

type View = "cockpit" | "worktrees";

export function CreateWorktreeButton({
  source, view, getInput, title = "Create worktree",
}: {
  source: WorktreeSource;
  view: View;
  getInput: () => string;
  title?: string;
}) {
  const startDeduceWorktree = useSettings((s) => s.startDeduceWorktree);
  const onClick = (e: MouseEvent) => {
    e.stopPropagation(); // don't trigger the row's own click
    const input = getInput().trim();
    if (input) startDeduceWorktree(input, view, source);
  };
  return (
    <button className="create-wt-btn" aria-label={title} title={title} onClick={onClick}>
      <Logo size={14} className="create-wt-btn__ico" />
      <span className="create-wt-btn__label">Add</span>
    </button>
  );
}
