// ptyId.test.ts — PTY id format + which roles arm the attention highlight.
import { describe, it, expect } from "vitest";
import { makePtyId, isAttentionRole, mainRole } from "./ptyId";

describe("ptyId", () => {
  it("makePtyId joins worktree id and role with a colon", () => {
    expect(makePtyId("wt-1", "claude")).toBe("wt-1:claude");
    expect(makePtyId("scratch-2", "shell")).toBe("scratch-2:shell");
  });

  it("mainRole is the shell for a scratch and claude for a worktree", () => {
    expect(mainRole("scratch-2")).toBe("shell");
    expect(mainRole("wt-1")).toBe("claude");
  });

  it("isAttentionRole is true only for claude panes and scratch shells", () => {
    expect(isAttentionRole("claude")).toBe(true);
    expect(isAttentionRole("shell")).toBe(true);
    expect(isAttentionRole("host")).toBe(false);
    expect(isAttentionRole("git")).toBe(false);
  });

  it("arms worktree extra shells (shell-<n>)", () => {
    expect(isAttentionRole("shell-1")).toBe(true);
    expect(isAttentionRole("shell-2")).toBe(true);
  });

  it("still excludes host and git", () => {
    expect(isAttentionRole("host")).toBe(false);
    expect(isAttentionRole("git")).toBe(false);
  });
});
