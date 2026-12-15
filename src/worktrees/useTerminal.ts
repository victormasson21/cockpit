// useTerminal.ts — binds one xterm.js instance to one Rust PTY: ensure -> attach (replay) -> stream -> input/resize.
import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type UnlistenFn } from "@tauri-apps/api/event";
import "@xterm/xterm/css/xterm.css";
import { isAttentionRole } from "./ptyId";
import { ptyPane, type PtyPane } from "./ptyPane";
import { shouldInsertNewline, NEWLINE_ESCAPE, cursorMoveSequence } from "./keys";
import { shouldFit } from "./fit";
import { useSettings } from "../settings/store";
import type { Preferences } from "../settings/types";
import { themeFor, DAY_THEME } from "../theme/ThemeProvider";

export interface UseTerminalArgs {
  worktreeId: string;
  role: string;
  cwd: string;
  autostartCmd?: string;
  onEnsured?: () => void; // fires after the mount-time pty_ensure resolves (one-shot autostart consumption)
  runCmd?: string;
  onRan?: () => void;
}

// The xterm base font size at 100% zoom; multiplied by the store's fontScale so terminals zoom too.
const TERM_BASE_FONT = 12;
const termFontSize = (scale: number) => Math.round(TERM_BASE_FONT * scale);

// Fixed always-dark terminal palette (theme spec §3) — deliberately NOT chrome tokens: terminal
// bodies keep this exact dark set even if a light chrome theme is added later.
const TERM_THEME = {
  background: "#00000000",
  foreground: "#9aa3b2",
  cursor: "#e7ebf2",
  cursorAccent: "#0E1F2D",
  selectionBackground: "rgba(143,182,224,0.25)",
  black: "#3a4a5e",        // line-number grey
  red: "#ff7b72",          // keyword red
  green: "#5FB584",
  yellow: "#C1A46E",       // camel
  blue: "#79c0ff",         // number blue
  magenta: "#d2a8ff",      // fn purple
  cyan: "#a5d6ff",         // string blue
  white: "#9aa3b2",
  brightBlack: "#6a7a8c",  // comment
  brightRed: "#C56F60",    // attention ⚠
  brightGreen: "#5FB584",
  brightYellow: "#C1A46E",
  brightBlue: "#8fb6e0",   // paths / branch
  brightMagenta: "#d2a8ff",
  brightCyan: "#a5d6ff",
  brightWhite: "#e7ebf2",  // bright text
};

const DAY_TERM_THEME = {
  background: "#00000000",
  foreground: "#3d352c",
  cursor: "#2a231c",
  cursorAccent: "#FBF7EF",
  selectionBackground: "rgba(176,129,40,0.22)",
  black: "#3d352c",
  red: "#b5412f",
  green: "#3f7d3a",
  yellow: "#8a6417",
  blue: "#2f62a3",
  magenta: "#8a4aa6",
  cyan: "#2c7b80",
  white: "#6f6458",
  brightBlack: "#8c8072",
  brightRed: "#c4523e",
  brightGreen: "#4d8f47",
  brightYellow: "#9c7420",
  brightBlue: "#3b74b8",
  brightMagenta: "#9a59b6",
  brightCyan: "#358b90",
  brightWhite: "#2a231c",
};

const termThemeFor = (pref: Preferences["theme"]) => (themeFor(pref) === DAY_THEME ? DAY_TERM_THEME : TERM_THEME);

const openLink = (_event: MouseEvent, uri: string) => { void openUrl(uri); };

// Mount an xterm into a div and keep it attached to the (worktree, role) PTY for the component's lifetime.
export function useTerminal({ worktreeId, role, cwd, autostartCmd, onEnsured, runCmd, onRan }: UseTerminalArgs) {
  const containerRef = useRef<HTMLDivElement>(null);
  // The pane's IPC handle, in a ref so restart/close (defined below the effect) reach the same PTY.
  const paneRef = useRef<PtyPane>(ptyPane(worktreeId, role));
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  // autostartCmd/onEnsured live in refs: a post-mount change (the one-shot prompt being consumed)
  // must NOT dispose/recreate the terminal — pty_ensure is idempotent, so re-running was pointless.
  const autostartRef = useRef(autostartCmd);
  autostartRef.current = autostartCmd;
  const onEnsuredRef = useRef(onEnsured);
  onEnsuredRef.current = onEnsured;
  const onRanRef = useRef(onRan);
  onRanRef.current = onRan;
  const fontScale = useSettings((s) => s.fontScale);
  const themePref = useSettings((s) => s.cockpit.preferences.theme);

  useEffect(() => {
    const pane = ptyPane(worktreeId, role);
    paneRef.current = pane;
    const ptyId = pane.id; // attention is keyed by pty id (read by SlotColumn + WorktreePane)
    // Mount at the current zoom; a separate effect reflows on later zoom changes without remounting.
    const term = new Terminal({
      allowProposedApi: true, // required by the Unicode11 addon's term.unicode.activeVersion = "11"
      allowTransparency: true,
      convertEol: false,
      scrollback: 10000, // Claude sessions blow past xterm's 1000-line default
      fontSize: termFontSize(useSettings.getState().fontScale),
      fontFamily: '"JetBrains Mono", ui-monospace, monospace',
      theme: termThemeFor(useSettings.getState().cockpit.preferences.theme),
      linkHandler: { activate: openLink },
    });
    termRef.current = term;
    const fit = new FitAddon();
    fitRef.current = fit;
    term.loadAddon(fit);
    // Unicode 11 width tables: match Claude Code's assumption that emoji/wide glyphs are width-2,
    // so its box-drawing UI and input box stay aligned. Must be set before term.open().
    const unicode11 = new Unicode11Addon();
    term.loadAddon(unicode11);
    term.unicode.activeVersion = "11";
    term.open(containerRef.current!);
    // DOM renderer on purpose: the WebGL addon (0.19) paints dim/italic cells' default background opaque,
    // so a transparent theme shows black blocks behind them. Revisit if 5–6 streaming panes lag.
    // Cmd+click URLs Claude prints (PRs, docs, localhost previews) → open in the real browser.
    term.loadAddon(new WebLinksAddon(openLink));
    fit.fit();

    let unlisten: UnlistenFn | undefined;
    let disposed = false;

    // Attention highlight (claude pane + scratch shells only): a terminal bell from Claude Code
    // means "I need you". `armed` gates out BEL bytes already sitting in replayed scrollback.
    const armed = isAttentionRole(role);
    let bellLive = false;
    const onBell = armed
      ? term.onBell(() => { if (bellLive) useSettings.getState().markAttention(ptyId); })
      : undefined;

    // Shift+Enter → insert a newline (Claude Code's backslash-escape) instead of submitting the prompt.
    // Returning false tells xterm we handled the key, so it does not also emit a submitting CR.
    term.attachCustomKeyEventHandler((e) => {
      const sequence = shouldInsertNewline(e) ? NEWLINE_ESCAPE : cursorMoveSequence(e);
      if (sequence === undefined) return true;
      if (armed) useSettings.getState().clearAttention(ptyId);
      pane.write(sequence);
      return false;
    });

    // ensure the PTY exists, replay its scrollback, then live-stream new output.
    // A failed spawn (e.g. missing worktree path / bad shell) rejects here and is shown in-pane (spec §G).
    (async () => {
      try {
        await pane.ensure({ cwd, autostartCmd: autostartRef.current, cols: term.cols, rows: term.rows });
        onEnsuredRef.current?.(); // autostart consumed (or PTY already alive) — callers clear one-shot flags here
        const scrollback = await pane.attach();
        if (disposed) return;
        // After the disposed guard on purpose: StrictMode's throwaway first mount must not spend the request.
        if (useSettings.getState().takePaneFocus(ptyId)) term.focus();
        term.write(scrollback);
        bellLive = true; // replay done — bells from here on are live and meaningful.
        unlisten = await pane.onOutput((bytes) => term.write(bytes));
        // pty_ensure is a no-op on a live PTY, so this pane may have remounted at a width the PTY knows
        // nothing about — and the bytes just replayed were drawn for the old one. Resizing raises SIGWINCH
        // and the TUI repaints itself. It MUST come after onOutput: the repaint is output, and without a
        // subscriber it would land in the Rust scrollback buffer instead of on screen. Skipped when the
        // pane mounts hidden (fit.fit() bailed above, so term is still xterm's 80x24 default) — it picks
        // up its real geometry from the first live ResizeObserver callback once it is shown.
        const el = containerRef.current;
        if (el && shouldFit(el.clientWidth, el.clientHeight)) await pane.resize(term.cols, term.rows);
      } catch (e) {
        if (!disposed) term.write(`\r\n[failed to start: ${String(e)}]\r\n`);
      }
    })();

    // Clear the highlight only when the user actually types into the pane — i.e. they've started
    // responding to Claude. (NOT on focus/window-switch: that would clear before they notice it.)
    const onData = term.onData((data) => {
      if (armed) useSettings.getState().clearAttention(ptyId);
      pane.write(data);
    });
    const onResize = term.onResize(({ cols, rows }) => pane.resize(cols, rows));
    // Skip while the pane is off screen (collapsed, or a density that hides it): fitting at zero size
    // would push a 2x1 geometry onto the PTY. It re-fits as soon as it has real dimensions again.
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (shouldFit(width, height)) fit.fit();
    });
    ro.observe(containerRef.current!);

    // detach (do NOT kill): switching worktrees leaves the process running in the background.
    return () => {
      disposed = true;
      termRef.current = null;
      fitRef.current = null;
      unlisten?.();
      onBell?.dispose();
      onData.dispose();
      onResize.dispose();
      ro.disconnect();
      term.dispose();
    };
  }, [worktreeId, role, cwd]);

  // Live zoom: update xterm's font size and refit (onResize -> pty_resize handles the PTY). No remount,
  // so scrollback and the running process are untouched. Skips the initial mount (already sized above).
  useEffect(() => {
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    term.options.fontSize = termFontSize(fontScale);
    fit.fit();
  }, [fontScale]);

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = termThemeFor(themePref);
  }, [themePref]);

  // Kill then re-ensure at the terminal's CURRENT size. `cmd` decides what comes back:
  // restart re-runs the role's autostart; close respawns a BARE shell (a dead pane with no
  // process behind it silently eats keystrokes — pty_write fails on the missing id).
  const respawn = (cmd: string | undefined, label: string) => {
    const pane = paneRef.current;
    const term = termRef.current;
    useSettings.getState().clearAttention(pane.id); // a manual restart/close resets any pending highlight.
    pane
      .respawn({ cwd, autostartCmd: cmd, cols: term?.cols ?? 80, rows: term?.rows ?? 24 })
      .catch((e) => term?.write(`\r\n[${label} failed: ${String(e)}]\r\n`));
  };
  // restart reads the ref so it picks up the current autostart (e.g. plain `claude` after the one-shot prompt).
  const restart = () => respawn(autostartRef.current, "restart");
  // close: cut off whatever is running (autostart cmd AND its shell), land on a fresh empty prompt.
  const close = () => respawn(undefined, "close");

  useEffect(() => {
    if (!runCmd) return;
    onRanRef.current?.();
    respawn(runCmd, "run");
  }, [runCmd]);

  return { containerRef, restart, close };
}
