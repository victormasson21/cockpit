// startReview.ts — runs Claude's /code-review on a PR in a new scratch terminal.
import { homeDir } from "@tauri-apps/api/path";
import { useSettings } from "../../settings/store";
import type { PrReviewItem } from "../../settings/types";
import { claudeAutostart } from "../../worktrees/claudeCmd";
import { ptyPane } from "../../worktrees/ptyPane";

// Spawns the PTY here rather than on pane mount, so the review runs while the Cockpit view (which
// shows no panels) is open. The pane attaches to the live PTY later and resizes it to fit.
export async function startReview({ url, repo, number }: PrReviewItem): Promise<void> {
  const cwd = await homeDir();
  const { addScratch, renameScratch, placeNewEntity } = useSettings.getState();
  const id = addScratch();
  renameScratch(id, `Review ${repo} #${number}`);
  placeNewEntity(id, "cockpit");
  await ptyPane(id, "shell").ensure({ cwd, autostartCmd: claudeAutostart(`/code-review ${url}`), cols: 80, rows: 24 });
}
