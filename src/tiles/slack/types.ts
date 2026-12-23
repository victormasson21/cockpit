// types.ts — TS shapes mirroring the Rust slack provider payloads.

export interface SlackStatus {
  connected: boolean;
  userName?: string;
  hasCredentials: boolean;
}

export interface ChannelMeta {
  id: string;
  name: string;
}
