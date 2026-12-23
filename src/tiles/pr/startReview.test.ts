// startReview.test.ts — the review spawns at once in a titled scratch terminal, and never evicts a panel.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useSettings } from "../../settings/store";
import { resetStore, slotIds } from "../../settings/slices/fixtures";
import { startReview } from "./startReview";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn().mockResolvedValue("") }));
vi.mock("@tauri-apps/api/path", () => ({ homeDir: vi.fn().mockResolvedValue("/Users/me") }));

const item = {
  id: "1", url: "https://github.com/acme/web-app/pull/42", repo: "web-app", number: 42,
  title: "Fix login", author: "Priya", ts: "1",
};

const expectReviewSpawned = () =>
  expect(invoke).toHaveBeenCalledWith("pty_ensure", {
    worktreeId: "scratch-1", role: "shell", cwd: "/Users/me",
    autostartCmd: "claude '/code-review https://github.com/acme/web-app/pull/42'", cols: 80, rows: 24,
  });

describe("startReview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
  });

  it("runs /code-review on the PR link in a titled scratch terminal", async () => {
    await startReview(item);
    expect(useSettings.getState().scratchTerminals).toEqual([{ id: "scratch-1", title: "Review web-app #42" }]);
    expect(slotIds()).toEqual(["scratch-1"]);
    expectReviewSpawned();
  });

  it("still runs when every panel is taken, without evicting one", async () => {
    resetStore({ slots: ["a", "b", "c"].map((id) => ({ key: id, id })) });
    await startReview(item);
    expect(slotIds()).toEqual(["a", "b", "c"]);
    expectReviewSpawned();
  });
});
