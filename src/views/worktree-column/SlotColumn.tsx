// SlotColumn.tsx — one Worktrees-view column: picker + gear menu over a slot's entity body (a worktree or a scratch terminal).
import { useEffect, useState, type ReactNode } from "react";
import { useSettings } from "../../settings/store";
import { makePtyId } from "../../worktrees/ptyId";
import { resolveSlotEntity, type SlotEntity } from "../slots";
import { isPrimaryTree, claudeCwd, claudeLinkToAdd, addLink } from "../../worktrees/model";
import { latestClaudeSession } from "../../worktrees/api";
import { canRelocate } from "../../worktrees/relocate";
import { GearIcon, CloseIcon, PauseIcon, BinIcon, GhostIcon, PlayIcon, FolderIcon } from "../icons";
import { Dropdown } from "../Dropdown";
import { Logo } from "../Logo";
import type { DropdownGroup } from "../dropdownModel";
import { worktreeOption } from "../worktreeOption";
import { WorktreeBody } from "./WorktreeBody";
import { ScratchBody } from "./ScratchBody";
import { PendingBody } from "./PendingBody";
import { TeardownConfirm } from "./TeardownConfirm";
import { RelocateDialog } from "./RelocateDialog";
import { killPanes, liveRoles } from "../../worktrees/paneLifecycle";
import { ptyLiveIds } from "../../worktrees/ptyPane";
import { activityOf, type Activity } from "../../worktrees/activity";
import "./WorktreeColumn.css";

const SLOT_ICON_PX = 17;

// Runtime-activity glyphs for the picker rows. Same play glyph for displayed and running (dimmed),
// since both mean "alive"; pause + dimmed means nothing is running.
const ACTIVITY_ICON: Record<Activity, ReactNode> = {
  displayed: <PlayIcon />,
  running: <span className="wt-col__act--dim"><PlayIcon /></span>,
  paused: <span className="wt-col__act--dim"><PauseIcon /></span>,
};

// The pane that speaks for an entity: a worktree's claude pane, a scratch terminal's shell.
const mainPtyId = (entity: SlotEntity): string | null =>
  entity?.kind === "worktree" ? makePtyId(entity.worktree.id, "claude")
    : entity?.kind === "scratch" ? makePtyId(entity.scratch.id, "shell") : null;

export function SlotColumn({ value, onSelect, onClose, openPicker }: {
  value: string | null;
  onSelect: (id: string | null) => void;
  onClose: () => void;
  openPicker: boolean; // mount with the picker open (the column Cmd+W just added)
}) {
  // One selector per field, deliberately: this column owns the terminals, so a bare useSettings() would
  // remount nothing but re-render the whole subtree on every unrelated store write.
  const worktrees = useSettings((s) => s.cockpit.worktrees);
  const scratchTerminals = useSettings((s) => s.scratchTerminals);
  const pendingWorktrees = useSettings((s) => s.pendingWorktrees);
  const removeScratch = useSettings((s) => s.removeScratch);
  const removeWorktree = useSettings((s) => s.removeWorktree);
  const updateWorktree = useSettings((s) => s.updateWorktree);
  const renameScratch = useSettings((s) => s.renameScratch);
  const slots = useSettings((s) => s.slots);
  const ongoing = worktrees.filter((w) => w.status === "ongoing");
  const activeId = value;
  const entity = resolveSlotEntity(activeId, worktrees, scratchTerminals, pendingWorktrees);
  const [menuOpen, setMenuOpen] = useState(false);
  // Delete/Wipe open a confirmation dialog (worktree only); state is local to each column instance.
  const [confirm, setConfirm] = useState<"delete" | "wipe" | null>(null);
  const [relocating, setRelocating] = useState(false);
  // The open-picker request is one-shot: the Dropdown reads it as it mounts, then it is dropped so a
  // later remount of this column (a view switch) does not reopen the picker.
  const clearPickerSlot = useSettings((s) => s.clearPickerSlot);
  useEffect(() => {
    if (openPicker) clearPickerSlot();
  }, [openPicker, clearPickerSlot]);

  // Close removes the whole column (the Worktrees view reflows). Menu-driven removals funnel through here.
  const close = () => { setMenuOpen(false); onClose(); };

  // Pause: kill the worktree's live processes and unassign the slot; keep model + dir + branch.
  // Also reset the pane set — a paused worktree comes back Claude-only (re-showing it must not
  // silently re-run the dev server) that resumes its conversation on re-open. The ended conversation is
  // also linked; a failed lookup only costs the link, never the pause.
  const pauseActive = async () => {
    if (entity?.kind !== "worktree") return;
    setMenuOpen(false);
    const wt = entity.worktree;
    await killPanes(wt.id, liveRoles(wt.id));
    useSettings.getState().pauseWorktreePanes(wt.id);
    useSettings.getState().markRestored(wt.id);
    const sessionId = await latestClaudeSession(claudeCwd(wt))
      .catch((e) => { console.error("claude session lookup failed", e); return null; });
    const link = sessionId ? claudeLinkToAdd(wt.links, sessionId) : null;
    if (link) updateWorktree(wt.id, { links: addLink(wt.links, link) });
    close();
  };

  // Scratch Delete: stop every shell in the column, then drop the entity for good (removes it from the persisted scratch list; the store also clears the slot).
  const deleteScratch = async () => {
    if (entity?.kind !== "scratch") return;
    setMenuOpen(false);
    await killPanes(entity.scratch.id, liveRoles(entity.scratch.id));
    removeScratch(entity.scratch.id);
  };

  // A primary-tree entity is the user's own clone, so git teardown is off the table: `git worktree remove`
  // refuses a main working tree, and Wipe's `git branch -D` would aim at their trunk. Forget replaces both —
  // it drops cockpit's model row and leaves the repo untouched.
  const primary = entity?.kind === "worktree" && isPrimaryTree(entity.worktree);
  const forget = async () => {
    if (entity?.kind !== "worktree") return;
    setMenuOpen(false);
    const id = entity.worktree.id;
    await killPanes(id, liveRoles(id));
    removeWorktree(id);
  };

  // Picking an entity hands it the keyboard: its main pane takes focus once its terminal has spawned.
  // Re-picking what is already shown mounts nothing, so it must not leave a request behind.
  const requestPaneFocus = useSettings((s) => s.requestPaneFocus);
  const pick = (id: string) => {
    onSelect(id || null);
    const ptyId = mainPtyId(resolveSlotEntity(id, worktrees, scratchTerminals));
    if (ptyId && id !== activeId) requestPaneFocus(ptyId);
  };

  // Tint the column icon when this slot's attention-bearing pane (worktree's claude / scratch's shell) bells.
  const attnPtyId = mainPtyId(entity);
  const attention = useSettings((s) => (attnPtyId ? Boolean(s.attention[attnPtyId]) : false));
  // scratch → terminal glyph; worktree & empty slots → the logo, all coral while the slot needs attention.
  const icon = entity?.kind === "scratch"
    ? <span className={`wt-col__icon${attention ? " wt-col__icon--attention" : ""}`} aria-hidden />
    : <Logo size={SLOT_ICON_PX} className={`wt-col__logo${attention ? " wt-col__logo--attention" : ""}`} />;

  // Which PTYs are alive, refreshed as the picker opens: the answer only has to be true while the
  // list is on screen, so this is a local snapshot rather than a store slice or a poll.
  const [livePtyIds, setLivePtyIds] = useState<string[]>([]);
  const refreshActivity = () => { void ptyLiveIds().then(setLivePtyIds).catch(() => setLivePtyIds([])); };
  const displayedIds = slots.map((s) => s.id);
  const activityIcon = (id: string) => ACTIVITY_ICON[activityOf(id, { displayedIds, livePtyIds })];

  // Picker rows: clear-action + (synthetic pending) ungrouped, then Worktrees / Scratch groups.
  const pickerGroups: DropdownGroup[] = [
    { options: [
      { value: "", label: "Select…" },
      // A pending id isn't in the worktree/scratch lists — synthetic disabled row so the trigger reads sensibly.
      ...(entity?.kind === "pending" ? [{ value: entity.pending.id, label: `${entity.pending.status}…`, disabled: true }] : []),
    ]},
    { label: "Worktrees", options: ongoing.map((w) => ({ ...worktreeOption(w), icon: activityIcon(w.id) })) },
    ...(scratchTerminals.length > 0
      ? [{ label: "Scratch", options: scratchTerminals.map((s) => ({ value: s.id, label: s.title, icon: activityIcon(s.id) })) }]
      : []),
  ];

  // Rename wiring: worktree → persisted name; scratch → persisted title (the PTY still resets on restore); pending/empty → not editable.
  const editValue = entity?.kind === "worktree" ? entity.worktree.name
    : entity?.kind === "scratch" ? entity.scratch.title : undefined;
  const onRename = entity?.kind === "worktree" ? (t: string) => updateWorktree(entity.worktree.id, { name: t })
    : entity?.kind === "scratch" ? (t: string) => renameScratch(entity.scratch.id, t) : undefined;

  // The switcher = identity glyph + worktree dropdown.
  const switcher = (
    <>
      {icon}
      <Dropdown
        value={activeId} onChange={pick} groups={pickerGroups}
        placeholder="Select…" variant="heading" onRename={onRename} editValue={editValue}
        onOpen={refreshActivity} openOnMount={openPicker}
      />
    </>
  );

  return (
    <div className="wt-col">
      <div className="wt-col__header">
        {switcher}
        {/* The gear shows on empty slots too (Close only); pending tiles get no menu. */}
        {entity?.kind !== "pending" && (
          <div className="wt-col__menu">
            <button className="icon-btn wt-col__gear" aria-label="column settings" onClick={() => setMenuOpen((o) => !o)}><GearIcon /></button>
            {menuOpen && (
              <div className="wt-col__menu-pop" onMouseLeave={() => setMenuOpen(false)}>
                {/* Empty slot: only Close (removes the column). */}
                {!entity && <button onClick={close}><CloseIcon />Close</button>}
                {/* Close ⊂ Pause ⊂ Delete ⊂ Wipe — each removes one more attached thing. Scratch has no git. */}
                {entity && <button onClick={close}><CloseIcon />Close</button>}
                {entity?.kind === "worktree" ? (
                  <>
                    <button onClick={pauseActive}><PauseIcon />Pause</button>
                    {canRelocate(entity.worktree) && (
                      <button onClick={() => { setRelocating(true); setMenuOpen(false); }}><FolderIcon />Move to repo…</button>
                    )}
                    {primary ? (
                      <button className="wt-col__danger" onClick={forget}><BinIcon />Forget</button>
                    ) : (
                      <>
                        <button className="wt-col__danger" onClick={() => { setConfirm("delete"); setMenuOpen(false); }}><BinIcon />Delete</button>
                        <button className="wt-col__danger" onClick={() => { setConfirm("wipe"); setMenuOpen(false); }}><GhostIcon />Wipe</button>
                      </>
                    )}
                  </>
                ) : entity?.kind === "scratch" ? (
                  <button className="wt-col__danger" onClick={deleteScratch}><BinIcon />Delete</button>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>

      {!entity ? (
        <div className="wt-col__empty">Nothing in this slot.</div>
      ) : entity.kind === "worktree" ? (
        // Key on the component (not a wrapper div) so the remount preserves the .wt-col → .wt-col__body flex chain.
        <WorktreeBody key={entity.worktree.id} worktree={entity.worktree} />
      ) : entity.kind === "scratch" ? (
        <ScratchBody key={entity.scratch.id} scratchId={entity.scratch.id} />
      ) : (
        <PendingBody key={entity.pending.id} pending={entity.pending} />
      )}

      {confirm && entity?.kind === "worktree" && (
        <TeardownConfirm
          worktree={entity.worktree}
          action={confirm}
          onClose={() => setConfirm(null)}
          // removeWorktree (inside teardown) already clears the slot. Any non-fatal warning was already shown in the dialog.
          onDone={() => { setConfirm(null); close(); }}
        />
      )}
      {relocating && entity?.kind === "worktree" && (
        <RelocateDialog worktree={entity.worktree} onClose={() => setRelocating(false)} />
      )}
    </div>
  );
}
