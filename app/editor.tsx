"use client";

import { useState, type FormEvent } from "react";
import { Camera, ChevronDown, Leaf } from "lucide-react";
import { type Entry, type Food, type Flag, declutterFlags, descendants, initialFood, paths, quantityOf } from "../lib/inventory";
import { Modal } from "./ui";

async function resizePhoto(file: File) {
  if (file.size > 25_000_000) throw new Error("Choose a photo under 25 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 960 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the photo.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", .8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function Editor({ initial, entries, close, save }: {
  initial: Entry; entries: Entry[]; close: () => void; save: (entry: Entry) => Promise<void>;
}) {
  const [entry, setEntry] = useState({ ...initial, quantity: quantityOf(initial) });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [foodOpen, setFoodOpen] = useState(Boolean(initial.food));
  const [more, setMore] = useState(Boolean(initial.description || initial.keywords || initial.flag || initial.photo));
  const path = paths(entries);
  const excluded = descendants(entries, entry.id);
  const locations = entries.filter(candidate => candidate.kind !== "item" && !excluded.has(candidate.id))
    .map(candidate => ({ id: candidate.id, label: path(candidate.id).map(part => part.name).join(" › ") }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const patch = (update: Partial<Entry>) => setEntry(previous => ({ ...previous, ...update, quantity: update.quantity ?? previous.quantity }));
  const patchFood = (update: Partial<Food>) => setEntry(previous => ({ ...previous, food: { ...(previous.food ?? initialFood), ...update } }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || photoBusy) return;
    setBusy(true);
    setError("");
    try {
      await save({ ...entry, name: entry.name.trim(), type: entry.type.trim(),
        food: entry.food ? { ...entry.food, quantity: entry.quantity } : null });
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <Modal title={initial.revision ? "Edit " + initial.name : "Add something"} close={busy || photoBusy ? () => {} : close}>
    <form className="editor form-stack" onSubmit={submit}>
      <fieldset disabled={busy || photoBusy} className="form-stack fields">
        <label>Name<input required autoFocus placeholder="e.g. Winter gloves" value={entry.name} maxLength={120} onChange={e => patch({ name: e.target.value })} /></label>
        <div className="form-grid">
          <label>Record<select value={entry.kind} onChange={e => {
            const kind = e.target.value as Entry["kind"];
            patch({ kind, food: kind === "item" ? entry.food : null });
          }}><option value="item">Item</option><option value="container">Container or area</option><option value="space">Space</option></select></label>
          <label>Type <span className="optional">optional</span><input value={entry.type} maxLength={60} placeholder="e.g. Suitcase" onChange={e => patch({ type: e.target.value })} /></label>
        </div>
        <label>Location<select required={entry.kind !== "space"} value={entry.parent_id ?? ""} onChange={e => patch({ parent_id: e.target.value || null })}>
          <option value="">{entry.kind === "space" ? "Top-level space" : "Choose a location"}</option>
          {locations.map(location => <option value={location.id} key={location.id}>{location.label}</option>)}
        </select></label>
        <label>Quantity <span className="optional">optional</span><input value={entry.quantity} maxLength={120} placeholder="e.g. 4 pieces, 2 packs, or 1.5 kg" onChange={e => patch({ quantity: e.target.value })} /></label>
        <button type="button" className="disclosure" aria-expanded={more} onClick={() => setMore(!more)}><Camera size={17} /> Photo, contents &amp; declutter flag <ChevronDown size={17} /></button>
        {more && <div className="form-stack editor-panel">
          {entry.photo && <div className="photo-edit"><img src={entry.photo} alt="Current photo" /><button type="button" className="text-button" onClick={() => patch({ photo: null })}>Remove photo</button></div>}
          <label>Photo<input type="file" accept="image/*" onChange={async e => {
            const file = e.target.files?.[0];
            if (!file) return;
            setPhotoBusy(true);
            setError("");
            try { patch({ photo: await resizePhoto(file) }); }
            catch { setError("Could not open this photo. Try a smaller JPEG or PNG."); }
            finally { setPhotoBusy(false); }
          }} /></label>
          <label>Description or contents<textarea rows={3} value={entry.description} maxLength={3000} placeholder="List what’s inside so you can search for it later." onChange={e => patch({ description: e.target.value })} /></label>
          <label>Search keywords<input value={entry.keywords} maxLength={500} placeholder="e.g. winter, ski, travel" onChange={e => patch({ keywords: e.target.value })} /></label>
          <label>Declutter flag<select value={entry.flag ?? ""} onChange={e => patch({ flag: (e.target.value || null) as Flag | null })}>
            <option value="">None</option>{declutterFlags.map(flag => <option key={flag}>{flag}</option>)}
          </select></label>
        </div>}
        {entry.kind === "item" && <>
          <button type="button" className="disclosure" aria-expanded={foodOpen} onClick={() => setFoodOpen(!foodOpen)}><Leaf size={17} /> Food dates &amp; reminders <ChevronDown size={17} /></button>
          {foodOpen && <div className="form-stack editor-panel">
            <label className="check"><input type="checkbox" checked={Boolean(entry.food)} onChange={e => patch({ food: e.target.checked ? { ...initialFood } : null })} /> Track this food item</label>
            {entry.food && <>
              <div className="form-grid">
                <label>Date type<select value={entry.food.dateType} onChange={e => patchFood({ dateType: e.target.value as Food["dateType"] })}>{["Best Before", "Use By", "Custom"].map(type => <option key={type}>{type}</option>)}</select></label>
                <label>Date <span className="optional">optional</span><input type="date" min="1900-01-01" max="9999-12-31" value={entry.food.date} onChange={e => patchFood({ date: e.target.value })} /></label>
              </div>
              <label>Status<select value={entry.food.status} onChange={e => patchFood({ status: e.target.value as Food["status"] })}>{["Active", "Used", "Discarded"].map(status => <option key={status}>{status}</option>)}</select></label>
              <label className="check"><input type="checkbox" checked={entry.food.remind} onChange={e => patchFood({ remind: e.target.checked })} /> Enable reminder</label>
              {entry.food.remind && <div className="form-grid">
                <label>Days before date<input type="number" min="0" max="365" required value={entry.food.lead} onChange={e => patchFood({ lead: e.target.valueAsNumber })} /></label>
                <label>Snooze until<input type="date" min="1900-01-01" max="9999-12-31" value={entry.food.snooze} onChange={e => patchFood({ snooze: e.target.value })} /></label>
              </div>}
            </>}
          </div>}
        </>}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close} disabled={busy || photoBusy}>Cancel</button><button className="button primary" disabled={busy || photoBusy}>{photoBusy ? "Preparing photo…" : busy ? "Saving…" : "Save"}</button></div>
    </form>
  </Modal>;
}
