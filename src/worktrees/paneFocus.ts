// paneFocus.ts — keyboard focus between terminal panes: which pane a panel switch lands on (pure) + the DOM focus calls.
import { makePtyId } from "./ptyId";

const CLAUDE_SUFFIX = makePtyId("", "claude");
const PANEL_SELECTOR = ".wt-col";
// Collapsed panes stay mounted (CSS hides them), so "open" has to be part of the query.
const OPEN_PANE_SELECTOR = ".wt-pane--open [data-pty-id]";

export type PanelStep = 1 | -1;

// A panel's landing pane: its Claude pane when open, else its first open pane.
const landingPane = (openPanes: readonly string[]): string | undefined =>
  openPanes.find((id) => id.endsWith(CLAUDE_SUFFIX)) ?? openPanes[0];

// nextPanelPane: the pane to focus when stepping from the focused pane's panel to the next one that has
// an open pane, wrapping round. `panels` lists each panel's open pane ids, in screen order. With no
// focused pane, forward starts at the first panel and backward at the last.
export function nextPanelPane(
  panels: readonly (readonly string[])[],
  focused: string | null,
  step: PanelStep,
): string | undefined {
  const count = panels.length;
  const current = panels.findIndex((panes) => focused !== null && panes.includes(focused));
  const start = current === -1 && step === 1 ? -1 : Math.max(current, 0);
  return panels
    .map((_, i) => panels[(((start + step * (i + 1)) % count) + count) % count])
    .map(landingPane)
    .find((id) => id !== undefined);
}

// focusPane: put keyboard focus in a pane's terminal (xterm's helper textarea is the real focus target).
export function focusPane(ptyId: string): void {
  document.querySelector<HTMLTextAreaElement>(`[data-pty-id="${ptyId}"] .xterm-helper-textarea`)?.focus();
}

// focusNextPanel: read the panels off the DOM (the only place "open" and screen order are both true) and move focus.
export function focusNextPanel(step: PanelStep): void {
  const panels = Array.from(document.querySelectorAll(PANEL_SELECTOR), (panel) =>
    Array.from(panel.querySelectorAll<HTMLElement>(OPEN_PANE_SELECTOR)).flatMap((pane) => pane.dataset.ptyId ?? []),
  );
  const focused = document.activeElement?.closest<HTMLElement>("[data-pty-id]")?.dataset.ptyId ?? null;
  const target = nextPanelPane(panels, focused, step);
  if (target) focusPane(target);
}
