// ScratchBody.tsx — a slot of independent login-shell panes: one always, more via + Scratch (no repo/branch, no chips/path/links).
import { useEffect, useState } from "react";
import { homeDir } from "@tauri-apps/api/path";
import { useSettings } from "../../settings/store";
import { closePane } from "../../worktrees/paneLifecycle";
import { EMPTY_PANE_SET, MAX_EXTRAS, isPaneOpen, paneTitle } from "../../worktrees/paneSet";
import { mainRole } from "../../worktrees/ptyId";
import { PlusIcon } from "../icons";
import { WorktreePane } from "./WorktreePane";

export function ScratchBody({ scratchId }: { scratchId: string }) {
  const paneSet = useSettings((s) => s.worktreePanes[scratchId]) ?? EMPTY_PANE_SET;
  const addShellPane = useSettings((s) => s.addShellPane);
  const toggleWorktreePane = useSettings((s) => s.toggleWorktreePane);
  const expandWorktreePane = useSettings((s) => s.expandWorktreePane);
  const renameWorktreePane = useSettings((s) => s.renameWorktreePane);
  // The shell needs a real cwd; default it to the user's home (resolved once via the Tauri path API).
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => { homeDir().then(setHome).catch(() => setHome("")); }, []);
  if (home === null) return <div className="wt-col__empty">starting terminal…</div>;

  const main = mainRole(scratchId);
  const full = paneSet.extras.length >= MAX_EXTRAS;
  return (
    <div className="wt-col__body">
      <div className="wt-col__panes">
        {[main, ...paneSet.extras].map((role) => (
          <WorktreePane
            key={role}
            icon={<span className="wt-ico wt-ico--terminal" aria-hidden />}
            worktreeId={scratchId} role={role} cwd={home}
            title={paneTitle(paneSet, role, "Terminal")}
            onRename={(title) => renameWorktreePane(scratchId, role, title)}
            open={isPaneOpen(paneSet, role)}
            onToggle={() => toggleWorktreePane(scratchId, role)}
            // A lone pane has no siblings to collapse, so it gets no expand button.
            onExpand={paneSet.extras.length > 0 ? () => expandWorktreePane(scratchId, role) : undefined}
            // The first shell keeps the built-in close (a fresh prompt); an added one leaves the column.
            onClose={role === main ? undefined : () => { void closePane(scratchId, role); }}
          />
        ))}
      </div>
      <div className="wt-col__actions">
        <button
          className="wt-col__action"
          disabled={full}
          title={full ? `max ${MAX_EXTRAS} extra terminals` : "add a terminal in this column"}
          onClick={() => addShellPane(scratchId)}
        ><PlusIcon /> Scratch</button>
      </div>
    </div>
  );
}
