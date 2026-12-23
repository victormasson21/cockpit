// SlackConnections.tsx — Settings section: enter Slack app credentials, connect/disconnect, pick the PR reviews channel.
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useSettings } from "../../settings/store";
import { slackStatus, slackConnect, slackDisconnect, slackSetCredentials, slackListChannels } from "./api";
import type { SlackStatus, ChannelMeta } from "./types";
import { filterChannels } from "./channelFilter";
import "./SlackConnections.css";

export function SlackConnections() {
  const slack = useSettings((s) => s.cockpit.integrations?.slack);
  const prChannelId = useSettings((s) => s.cockpit.integrations?.prReviews?.channelId);
  const setSlackClientId = useSettings((s) => s.setSlackClientId);
  const setPrChannel = useSettings((s) => s.setPrChannel);
  const [status, setStatus] = useState<SlackStatus>({ connected: false, hasCredentials: false });
  const [clientId, setClientId] = useState(slack?.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [channels, setChannels] = useState<ChannelMeta[]>([]);
  const [prFilter, setPrFilter] = useState("");
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => {
    slackStatus().then(setStatus).catch(() => {});
    // Surface the OAuth exchange result: a failed token exchange arrives here with an `error`.
    const p = listen<{ connected: boolean; error?: string }>("slack://connected", (e) => {
      setConnectError(e.payload.connected ? null : (e.payload.error ?? "connection failed"));
      slackStatus().then(setStatus).catch(() => {});
    });
    return () => { p.then((u) => u()); };
  }, []);

  // Load the channel list for the picker once connected.
  useEffect(() => {
    if (status.connected) slackListChannels().then(setChannels).catch(() => {});
  }, [status.connected]);

  const saveCreds = async () => {
    await slackSetCredentials(clientId.trim(), clientSecret.trim() || undefined);
    setSlackClientId(clientId.trim());
    setClientSecret("");
    setStatus(await slackStatus());
  };
  const connect = async () => { setConnectError(null); const url = await slackConnect(); await openUrl(url); };
  const disconnect = async () => { await slackDisconnect(); setStatus(await slackStatus()); };

  return (
    <div className="slack-connections">
      <strong>Connections — Slack</strong>
      <div className="slack-connections__status">{status.connected ? "Connected" : "Not connected"}</div>
      {connectError && <div className="slack-connections__error">Connect failed: {connectError}</div>}
      <input placeholder="Slack app client id" value={clientId} onChange={(e) => setClientId(e.target.value)} />
      <input placeholder="Slack app client secret (stored in Keychain)" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
      <div className="slack-connections__actions">
        <button className="slack-connections__primary" onClick={saveCreds} disabled={!clientId.trim()}>Save credentials</button>
        {status.connected
          ? <button onClick={disconnect}>Disconnect</button>
          : <button className="slack-connections__primary" onClick={connect} disabled={!status.hasCredentials}>Connect Slack</button>}
      </div>
      {/* PR Reviews tile source: one channel, single-select (radio). Persisted as integrations.prReviews.channelId. */}
      {status.connected && (
        <div className="slack-connections__channels">
          <span className="slack-connections__channels-label">PR reviews channel</span>
          <input
            className="slack-connections__channel-search"
            placeholder="Search channels…"
            value={prFilter}
            onChange={(e) => setPrFilter(e.target.value)}
          />
          {filterChannels(channels, prFilter).map((c) => (
            <label key={c.id} className="slack-connections__channel-row">
              <input type="radio" name="pr-reviews-channel" checked={prChannelId === c.id} onChange={() => setPrChannel(c.id)} />
              # {c.name}
            </label>
          ))}
          {prChannelId && <button onClick={() => setPrChannel(null)}>Clear PR channel</button>}
        </div>
      )}
    </div>
  );
}
