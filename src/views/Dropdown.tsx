// Dropdown.tsx — themed <select> replacement: trigger button + popover listbox (macOS renders the native popup; CSS can't style it).
// Heading variant supports optional inline title edit: pass onRename + editValue to split the trigger into an editable label + a chevron button.
import { useEffect, useRef, useState } from "react";
import { selectedLabel, selectedSuffix, sanitizeTitle, type DropdownGroup } from "./dropdownModel";
import { ChevronIcon, TickIcon } from "./icons";
import "./Dropdown.css";

const ENABLED_OPTION = ".dd__opt:not(:disabled)";

export function Dropdown({ value, onChange, groups, placeholder, variant, onRename, editValue, onOpen, openOnMount }: {
  value: string | null;
  onChange: (value: string) => void;
  groups: DropdownGroup[];
  placeholder: string;
  variant: "heading" | "form";
  onRename?: (value: string) => void; // present → the label is click-to-edit; the chevron alone opens the popover
  editValue?: string;                 // raw value to seed the edit input (the entity name/title, not the composed label)
  onOpen?: () => void;                // fired as the popover opens — for row data that only has to be true while it's on screen
  openOnMount?: boolean;              // start with the popover open (a column added from the keyboard)
}) {
  const [open, setOpen] = useState(openOnMount ?? false);
  const [editing, setEditing] = useState(false);
  // Single toggle so every opener notifies the host; opening is when row data gets refreshed.
  // The notify sits outside the updater — StrictMode invokes updaters twice, which would double-fire it.
  const toggle = () => { if (!open) onOpen?.(); setOpen((o) => !o); };
  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const enabledOptions = () => Array.from(popRef.current?.querySelectorAll<HTMLButtonElement>(ENABLED_OPTION) ?? []);

  // A popover that starts open never went through toggle, so the host is told here instead.
  useEffect(() => {
    if (openOnMount) onOpen?.();
  }, []);

  // Opening moves keyboard focus into the list (the selected row, else the first), so the arrow keys
  // and Enter work straight away. Focus is the cursor: no separate "active row" state to keep in step.
  useEffect(() => {
    if (!open) return;
    const options = enabledOptions();
    (options.find((o) => o.classList.contains("dd__opt--selected")) ?? options[0])?.focus();
  }, [open]);

  // Close on outside click — listener only lives while open.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Escape closes the popover; stopPropagation keeps a host modal's own Escape handler from also firing.
  // The arrows walk the enabled rows and wrap; Enter needs no code, it clicks the focused row.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") { e.stopPropagation(); setOpen(false); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const options = enabledOptions();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const current = options.findIndex((o) => o === document.activeElement);
      options[(current + step + options.length) % options.length]?.focus();
    }
  };

  // Commit an inline rename: blank input is a no-op revert (no clear mechanism); always exit edit mode.
  const commit = (raw: string) => {
    const t = sanitizeTitle(raw);
    if (t && onRename) onRename(t);
    setEditing(false);
  };

  // The suffix (repo name) rides along in the same span so it truncates with the title, but carries
  // its own lighter weight — the point is telling it apart from the title at a glance.
  const suffix = selectedSuffix(groups, value);
  const label = (
    <span className="dd__label">
      {selectedLabel(groups, value, placeholder)}
      {suffix && <span className="dd__suffix"> · {suffix}</span>}
    </span>
  );

  return (
    <div className={`dd dd--${variant}`} ref={rootRef} onKeyDown={onKeyDown}>
      {editing ? (
        // Inline title editor: Enter/blur commit, Escape reverts (stopPropagation so the popover Escape doesn't also fire).
        <input
          className="dd__edit" autoFocus defaultValue={editValue ?? ""}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
            else if (e.key === "Escape") { e.stopPropagation(); setEditing(false); }
          }}
          onBlur={(e) => commit(e.target.value)}
        />
      ) : onRename ? (
        // Split trigger: label click → edit; chevron button → popover (styled like the nearby gear).
        <>
          <button type="button" className="dd__trigger dd__trigger--editable" onClick={() => { setEditing(true); setOpen(false); }}>
            {label}
          </button>
          <button type="button" className="dd__chevron-btn icon-btn" aria-label="switch worktree" onClick={toggle}>
            <ChevronIcon open />
          </button>
        </>
      ) : (
        <button type="button" className="dd__trigger" onClick={toggle}>
          {label}
          <span className="dd__chevron" aria-hidden><ChevronIcon open /></span>
        </button>
      )}
      {open && (
        <div className="dd__pop" role="listbox" ref={popRef}>
          {groups.map((g, i) => (
            <div key={g.label ?? i}>
              {g.label && <div className="dd__group">{g.label}</div>}
              {g.options.map((o) => (
                <button
                  type="button" key={o.value} role="option" disabled={o.disabled}
                  aria-selected={o.value === value}
                  className={`dd__opt${o.value === value ? " dd__opt--selected" : ""}`}
                  onClick={() => { onChange(o.value); setOpen(false); }}
                >
                  {o.icon && <span className="dd__opt-icon" aria-hidden>{o.icon}</span>}
                  <span className="dd__opt-label">
                    {o.label}
                    {o.suffix && <span className="dd__suffix"> · {o.suffix}</span>}
                  </span>
                  {o.hint && <span className="dd__opt-hint">{o.hint}</span>}
                  {o.value === value && <span className="dd__tick"><TickIcon /></span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
