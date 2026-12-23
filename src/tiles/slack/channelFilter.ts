// channelFilter.ts — pure case-insensitive filter for the channel picker's search box.
import type { ChannelMeta } from "./types";

export function filterChannels(channels: ChannelMeta[], query: string): ChannelMeta[] {
  const q = query.trim().toLowerCase();
  return channels.filter((c) => c.name.toLowerCase().includes(q));
}
