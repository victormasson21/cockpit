// api.ts — typed wrappers over the Slack provider IPC commands.

import { invoke } from "@tauri-apps/api/core";
import type { SlackStatus, ChannelMeta } from "./types";

export const slackStatus = () => invoke<SlackStatus>("slack_status");

export const slackConnect = () => invoke<string>("slack_connect"); // returns authorize URL

export const slackDisconnect = () => invoke<void>("slack_disconnect");

export const slackListChannels = () =>
  invoke<ChannelMeta[]>("slack_list_channels");

export const slackSetCredentials = (clientId: string, clientSecret?: string) =>
  invoke<void>("slack_set_credentials", {
    clientId,
    clientSecret: clientSecret ?? null,
  });

export const slackInit = (clientId: string | undefined) =>
  invoke<void>("slack_init", { clientId: clientId ?? null });
