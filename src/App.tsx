// App.tsx — app shell: loads settings, renders the themed header (view switcher + new-worktree) and the active view.
import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { dropCommand } from "./worktrees/drop";
import { writePty } from "./worktrees/ptyPane";
import { focusNextPanel, focusPane } from "./worktrees/paneFocus";
import { makePtyId } from "./worktrees/ptyId";
import { hasFreeSlot } from "./views/slots";
import { loadSettings } from "./settings/api";
import { versionLabel } from "./version";
import { slackInit } from "./tiles/slack/api";
import { primeNotifications, startAttentionNotifier } from "./worktrees/attentionNotifier";
import { useSettings } from "./settings/store";
import { WorktreesView } from "./views/WorktreesView";
import { CockpitView } from "./views/CockpitView";
import { BackgroundLayer } from "./background/BackgroundLayer";
import { NewWorktreeModal } from "./views/NewWorktreeModal";
import { SettingsModal } from "./views/SettingsModal";
import { GearIcon } from "./views/icons";
import { ThemeToggle } from "./views/ThemeToggle";
import { Logo } from "./views/Logo";
import { HeaderLinear } from "./views/HeaderLinear";
import { HeaderTimer } from "./tiles/timer/HeaderTimer";
import { useTimer } from "./tiles/timer/timerStore";
import "./App.css";

type View = "cockpit" | "worktrees";
const VIEWS: { id: View; label: string }[] = [
  { id: "cockpit", label: "Cockpit" },
  { id: "worktrees", label: "Worktrees" },
];

// normalizeView: map the persisted defaultView (incl. legacy ids) onto a current view id.
function normalizeView(v: string): View {
  return v === "cockpit" ? v : "worktrees";
}

function App() {
  const loaded = useSettings((s) => s.loaded);
  const init = useSettings((s) => s.init);
  const worktreeError = useSettings((s) => s.worktreeError);
  const clearWorktreeError = useSettings((s) => s.clearWorktreeError);
  const timerRunning = useTimer((s) => s.running);
  const tickTimer = useTimer((s) => s.tick);
  const fontScale = useSettings((s) => s.fontScale);
  const zoomIn = useSettings((s) => s.zoomIn);
  const zoomOut = useSettings((s) => s.zoomOut);
  const resetZoom = useSettings((s) => s.resetZoom);
  const addPickerSlot = useSettings((s) => s.addPickerSlot);
  const requestPaneFocus = useSettings((s) => s.requestPaneFocus);
  const addScratch = useSettings((s) => s.addScratch);
  const placeNewEntity = useSettings((s) => s.placeNewEntity);
  const setDefaultView = useSettings((s) => s.setDefaultView);
  const [view, setView] = useState<View>("worktrees");
  // The notepad's claude pane: session-only, held here because CockpitView unmounts on a view switch
  // while the PTY keeps running; a forgotten pane would still bell with nothing on screen.
  const [notepadClaudeDir, setNotepadClaudeDir] = useState<string | null>(null);
  // Every deliberate view switch also persists it: reopening the app lands where you left off.
  // (The load effect below intentionally uses the raw setter — restoring is not a switch.)
  const changeView = (v: View) => { setView(v); setDefaultView(v); };
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [linearOpen, setLinearOpen] = useState(false);
  // App version for the header tag; import.meta.env.DEV distinguishes local dev from a packaged build.
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
  }, []);

  // Desktop notification when a background pane bells. Primed here so the OS permission prompt does not
  // land on the user's first real "Input required".
  useEffect(() => {
    void primeNotifications();
    return startAttentionNotifier();
  }, []);

  // Drive the countdown here (App never unmounts), so the timer keeps ticking across view switches.
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(tickTimer, 1000);
    return () => clearInterval(id);
  }, [timerRunning, tickTimer]);

  // Push the zoom multiplier onto <html> so every --fs-* token (calc(base * var(--font-scale))) recomputes.
  useEffect(() => {
    document.documentElement.style.setProperty("--font-scale", String(fontScale));
  }, [fontScale]);

  // Global text-zoom shortcuts (the app's first): Cmd/Ctrl +, -, 0. macOS delivers "+" as key "=".
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === "=" || e.key === "+") { e.preventDefault(); zoomIn(); }
      else if (e.key === "-") { e.preventDefault(); zoomOut(); }
      else if (e.key === "0") { e.preventDefault(); resetZoom(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomIn, zoomOut, resetZoom]);

  // Cmd+T: a scratch terminal in a free panel, focused so typing can start at once. Never evicts a
  // shown panel (unlike the header's Terminal button): with every slot taken it does nothing.
  const addTerminalPanel = () => {
    if (!hasFreeSlot(useSettings.getState().slots)) return;
    const id = addScratch();
    placeNewEntity(id, "worktrees");
    requestPaneFocus(makePtyId(id, "shell"));
  };

  // Cmd/Ctrl+N: open the New modal; Cmd/Ctrl+T: add a terminal panel; Cmd+W: add a panel with its picker
  // open; Cmd+L: open the Linear input; Cmd/Ctrl+1..2: switch view. T and W belong to the Worktrees view,
  // the only one with panels. W and L are Cmd-only: Ctrl+W and Ctrl+L are the shell's delete-word and clear.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "n") { e.preventDefault(); setCreating(true); }
      else if (key === "t") {
        if (view === "worktrees") { e.preventDefault(); addTerminalPanel(); }
      }
      else if (e.metaKey && key === "w") {
        if (view === "worktrees") { e.preventDefault(); addPickerSlot(); }
      }
      else if (e.metaKey && key === "l") { e.preventDefault(); setLinearOpen(true); }
      else {
        const v = VIEWS[Number(e.key) - 1];
        if (v) { e.preventDefault(); changeView(v.id); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, addTerminalPanel, addPickerSlot, changeView]);

  // Ctrl+Tab / Ctrl+Shift+Tab: focus the next / previous panel's terminal. Capture phase, and the event
  // stops here: xterm handles keydown on its own textarea and would also type the Tab into the shell.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      focusNextPanel(e.shiftKey ? -1 : 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Native file drop → type the dropped paths into the terminal pane under the cursor (Claude Code's
  // documented drag-and-drop). Window-level because Tauri's drag-drop is a window event, not a DOM
  // one; the DOM is used only as a lookup table, so any future pane carrying data-pty-id gets this free.
  useEffect(() => {
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    getCurrentWebview()
      .onDragDropEvent((e) => {
        // All the decision-making is in the pure dropCommand; the only thing that must live here is
        // the DOM hit-test, which needs real layout.
        const cmd = dropCommand(e.payload, window.devicePixelRatio, (x, y) =>
          document.elementFromPoint(x, y)?.closest("[data-pty-id]")?.getAttribute("data-pty-id") ?? null,
        );
        if (!cmd) return; // not a drop, no paths, or not over a pane — ignore silently
        writePty(cmd.ptyId, cmd.text).catch(() => {});
        // Move keyboard focus into the pane we just wrote to: the user's next keystroke is usually
        // the Enter that sends the screenshot, and it must land here rather than in whichever pane
        // happened to be focused before the drag started.
        focusPane(cmd.ptyId);
      })
      // The listener resolves async: if the effect tore down first, unlisten immediately.
      .then((u) => { if (disposed) u(); else unlisten = u; })
      .catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  }, []);

  // On startup: pull persisted settings from the Rust core, seed the store, pick the saved default view.
  useEffect(() => {
    loadSettings()
      .then((s) => {
        init(s);
        setView(normalizeView(s.cockpit.preferences.defaultView));
        const slack = s.cockpit.integrations?.slack;
        slackInit(slack?.clientId, slack?.watchedChannelIds ?? []).catch(() => {});
      })
      .catch((e) => console.error("load failed", e));
  }, [init]);

  // Reopen the deduce modal (prefilled) when a background deduce/create fails, so the user can retry.
  useEffect(() => {
    if (worktreeError) setCreating(true);
  }, [worktreeError]);

  if (!loaded) return <div className="app__loading">Loading…</div>;

  return (
    <div className="app">
      {/* Sits behind every view via z-index: -1; renders nothing when no background is selected. */}
      <BackgroundLayer />
      {/* data-tauri-drag-region: empty header areas drag the window (overlay titlebar); buttons still click. */}
      <header className="app__header" data-tauri-drag-region>
        <div className="app__brand">
          <Logo size={18} className="app__logo" />
          <span className="app__name">canopy</span>
          <span className="app__version">{versionLabel(version, import.meta.env.DEV)}</span>
        </div>
        <nav className="app__segmented">
          {VIEWS.map((v) => (
            <button key={v.id} className={`app__seg ${view === v.id ? "app__seg--active" : ""}`} onClick={() => changeView(v.id)}>
              {v.label}
            </button>
          ))}
        </nav>
        <div className="app__actions">
          <HeaderTimer />
          <HeaderLinear editing={linearOpen} setEditing={setLinearOpen} />
          <button className="app__terminal" onClick={() => placeNewEntity(addScratch(), view)}>
            <span className="wt-ico wt-ico--terminal" aria-hidden />Terminal
          </button>
          <button className="app__new" onClick={() => setCreating(true)}>+ New</button>
          <ThemeToggle />
          <button className="app__new app__new--icon" aria-label="settings" onClick={() => setSettingsOpen(true)}><GearIcon /></button>
        </div>
      </header>
      <main className="app__body">
        {view === "cockpit" && <CockpitView onOpenSettings={() => setSettingsOpen(true)} notepadClaudeDir={notepadClaudeDir} setNotepadClaudeDir={setNotepadClaudeDir} />}
        {view === "worktrees" && <WorktreesView />}
      </main>
      {creating && <NewWorktreeModal view={view} onClose={() => { setCreating(false); clearWorktreeError(); }} />}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

export default App;
