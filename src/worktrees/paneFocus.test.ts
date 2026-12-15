// paneFocus.test.ts — which pane a panel switch (Ctrl+Tab) lands on.
import { describe, it, expect } from "vitest";
import { nextPanelPane } from "./paneFocus";

const PANELS = [["wt-1:host", "wt-1:claude"], ["scratch-1:shell"], ["wt-3:claude", "wt-3:shell-1"]];

describe("nextPanelPane", () => {
  it("steps to the next panel", () => {
    expect(nextPanelPane(PANELS, "wt-1:claude", 1)).toBe("scratch-1:shell");
  });

  it("loops from the last panel back to the first", () => {
    expect(nextPanelPane(PANELS, "wt-3:shell-1", 1)).toBe("wt-1:claude");
  });

  it("steps backward and loops from the first panel to the last", () => {
    expect(nextPanelPane(PANELS, "scratch-1:shell", -1)).toBe("wt-1:claude");
    expect(nextPanelPane(PANELS, "wt-1:host", -1)).toBe("wt-3:claude");
  });

  it("lands on the claude pane when open, else the first open pane", () => {
    expect(nextPanelPane([["a:shell"], ["b:host", "b:claude"]], "a:shell", 1)).toBe("b:claude");
    expect(nextPanelPane([["a:shell"], ["b:host", "b:shell-1"]], "a:shell", 1)).toBe("b:host");
  });

  it("skips a panel with no open pane", () => {
    expect(nextPanelPane([["a:claude"], [], ["c:claude"]], "a:claude", 1)).toBe("c:claude");
    expect(nextPanelPane([["a:claude"], [], ["c:claude"]], "c:claude", -1)).toBe("a:claude");
  });

  it("starts at the first panel going forward, and the last going backward, when no pane is focused", () => {
    expect(nextPanelPane(PANELS, null, 1)).toBe("wt-1:claude");
    expect(nextPanelPane(PANELS, null, -1)).toBe("wt-3:claude");
    expect(nextPanelPane(PANELS, "notepad:claude", 1)).toBe("wt-1:claude");
  });

  it("stays on the only panel, and returns nothing when no pane is open", () => {
    expect(nextPanelPane([["a:host", "a:claude"]], "a:host", 1)).toBe("a:claude");
    expect(nextPanelPane([], null, 1)).toBeUndefined();
    expect(nextPanelPane([[], []], null, 1)).toBeUndefined();
  });
});
