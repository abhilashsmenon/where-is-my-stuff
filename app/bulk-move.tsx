"use client";

import { useState, type FormEvent } from "react";
import { type Entry, type MoveSelection, descendants, paths } from "../lib/inventory";
import { Modal } from "./ui";

export default function BulkMove({ entries, move, close }: {
  entries: Entry[]; move: (selection: MoveSelection[], destination: string) => Promise<void>; close: () => void;
}) {
  const [selection, setSelection] = useState<MoveSelection[]>([]);
  const [query, setQuery] = useState("");
  const [destination, setDestination] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = paths(entries);
  const excluded = new Set(selection.flatMap(entry => [...descendants(entries, entry.id)]));
  const locations = entries.filter(entry => entry.kind !== "item" && !excluded.has(entry.id));
  const candidates = entries.filter(entry => (entry.name + " " + path(entry.id).map(part => part.name).join(" "))
    .toLocaleLowerCase().includes(query.toLocaleLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const isDestinationValid = locations.some(location => location.id === destination);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try { await move(selection, destination); close(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not move these records."); }
    finally { setBusy(false); }
  }
  return <Modal title="Move several records" close={busy ? () => {} : close}>
    <form className="form-stack" onSubmit={submit}>
      <p className="muted">Select items or containers. A selected container carries everything inside it.</p>
      <fieldset className="form-stack fields" disabled={busy}>
        <label>Find records<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search names or locations" /></label>
        <div className="move-records">{candidates.map(entry => <label className="move-choice" key={entry.id}>
          <input type="checkbox" checked={selection.some(chosen => chosen.id === entry.id)} onChange={event => {
            setSelection(previous => event.target.checked ? [...previous, { id: entry.id, revision: entry.revision }] : previous.filter(chosen => chosen.id !== entry.id));
          }} /><span><strong>{entry.name}</strong><small>{path(entry.id).map(part => part.name).join(" › ")}</small></span>
        </label>)}</div>
        <p className="muted">{selection.length} selected. Nested selections keep their structure.</p>
        <label>Move to<select required value={isDestinationValid ? destination : ""} onChange={event => setDestination(event.target.value)}>
          <option value="">Choose a destination</option>
          {locations.sort((a, b) => path(a.id).map(part => part.name).join(" › ").localeCompare(path(b.id).map(part => part.name).join(" › ")))
            .map(location => <option value={location.id} key={location.id}>{path(location.id).map(part => part.name).join(" › ")}</option>)}
        </select></label>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy || !selection.length || !isDestinationValid}>{busy ? "Moving…" : "Move selected"}</button></div>
    </form>
  </Modal>;
}
