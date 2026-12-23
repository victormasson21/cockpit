import { describe, it, expect } from "vitest";
import { filterChannels } from "./channelFilter";
import type { ChannelMeta } from "./types";

const ch = (id: string, name: string): ChannelMeta => ({ id, name });

describe("filterChannels", () => {
  it("matches names case-insensitively as a substring", () => {
    const channels = [ch("C1", "General"), ch("C2", "incidents"), ch("C3", "eng-general")];
    expect(filterChannels(channels, "GEN").map((c) => c.id)).toEqual(["C1", "C3"]);
  });

  it("returns everything for an empty query", () => {
    const channels = [ch("C1", "a"), ch("C2", "b")];
    expect(filterChannels(channels, "  ").map((c) => c.id)).toEqual(["C1", "C2"]);
  });

  it("does not mutate its input", () => {
    const channels = [ch("C1", "keep"), ch("C2", "drop")];
    filterChannels(channels, "keep");
    expect(channels.map((c) => c.id)).toEqual(["C1", "C2"]);
  });
});
