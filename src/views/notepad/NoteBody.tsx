// NoteBody.tsx — a note rendered as markdown, swapped for the editor while you edit it. Shared by the
// Notepad tab and the notepad tiles.
import { useEffect, useState, type ReactNode } from "react";
import Markdown, { type MarkdownToJSX } from "markdown-to-jsx/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { NoteEditor } from "./NoteEditor";
import type { NoteFile } from "./useNoteFile";
import "./notepad.css";

// A link in the webview would navigate the whole app away; open it in the browser instead, and keep
// the click from also switching the note into edit mode.
function ExternalLink({ href, children }: { href?: string; children?: ReactNode }) {
  return (
    <a href={href} onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (href) void openUrl(href); }}>
      {children}
    </a>
  );
}

// Raw HTML stays text: the note is also written by Claude, and markup in the webview can reach Tauri IPC.
const MARKDOWN_OPTIONS: MarkdownToJSX.Options = {
  disableParsingRawHTML: true,
  overrides: { a: { component: ExternalLink } },
};

export function NoteBody({ note }: { note: NoteFile }) {
  const [editing, setEditing] = useState(false);

  // Entering edit mode mounts the textarea: focus it with the caret at the end of the note.
  useEffect(() => {
    const el = note.editorRef.current;
    if (!editing || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing, note.editorRef]);

  return editing ? (
    <div className="note__edit" onBlur={() => setEditing(false)}>
      <NoteEditor note={note} />
    </div>
  ) : (
    <div className="note__view" onClick={() => setEditing(true)}>
      {note.text.trim()
        ? <Markdown options={MARKDOWN_OPTIONS}>{note.text}</Markdown>
        : <span className="note__placeholder">Click to write…</span>}
    </div>
  );
}
