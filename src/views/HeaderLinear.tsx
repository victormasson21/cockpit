// HeaderLinear.tsx — header pill that opens a Linear ticket by id: a "Linear" button that becomes an inline input + Go.
import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { linearTicketUrl } from "./linearTicket";
import "./HeaderLinear.css";

// `editing` is owned by App so its Cmd+L shortcut can open the input; the input focuses itself as it mounts.
export function HeaderLinear({ editing, setEditing }: { editing: boolean; setEditing: (editing: boolean) => void }) {
  const [draft, setDraft] = useState("");
  const close = () => { setEditing(false); setDraft(""); };
  // Enter / Go: open the ticket, then collapse. A blank draft just collapses, like the inline title editors.
  const go = () => {
    const url = linearTicketUrl(draft);
    if (url) void openUrl(url);
    close();
  };
  const logo = <span className="wt-ico wt-ico--linear" aria-hidden />;

  if (!editing) {
    return <button className="header-linear" onClick={() => setEditing(true)}>{logo}Linear</button>;
  }
  return (
    <div className="header-linear">
      {logo}
      <input
        className="header-linear__input" autoFocus placeholder="ENG-1234" aria-label="Linear ticket"
        value={draft} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") go();
          else if (e.key === "Escape") close();
        }}
        onBlur={close}
      />
      {/* preventDefault on mousedown keeps focus in the input: otherwise its blur collapses the pill before the click lands. */}
      <button className="header-linear__go" onMouseDown={(e) => e.preventDefault()} onClick={go}>Go</button>
    </div>
  );
}
