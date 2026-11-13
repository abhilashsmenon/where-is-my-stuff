"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  ArrowLeft, ArrowRight, Bell, Box, ChevronRight, CircleHelp, Cloud, FolderOpen, House, Leaf,
  MapPin, MessageCircle, MoveRight, Pencil, Plus, Search, Settings2, SlidersHorizontal, Sparkles, Tag, Trash2, UserRound, X,
} from "lucide-react";
import { blankEntry, dateOffset, declutterFlags, descendants, foodGroup, localClock, moveEntries, paths, quantityOf, reminderDue, searchEntries, validateEntry, type Entry, type Flag, type MoveSelection } from "../lib/inventory";
import { bulkMove, clearPhotos, cloud, getHousehold, removeEntry, writeEntry, type HouseholdState } from "../lib/cloud";
import { demoKey, updateDemo } from "../lib/demo";
import { Breadcrumb, Empty, EntryIcon, EntryList, HouseArt, Modal } from "./ui";
import Editor from "./editor";
import Settings, { Onboard, SignIn, Welcome } from "./settings";
import InventoryAssistant from "./assistant";
import BulkMove from "./bulk-move";

const views = [
  { id: "home", label: "Home", icon: House },
  { id: "browse", label: "Browse", icon: FolderOpen },
  { id: "soon", label: "Use Soon", icon: Leaf },
  { id: "review", label: "Review", icon: Tag },
  { id: "settings", label: "Settings", icon: Settings2 },
] as const;
type View = typeof views[number]["id"];
const textError = (reason: unknown) => reason && typeof reason === "object" && "message" in reason ? String(reason.message) : "Something went wrong. Try again.";
const todayHere = () => localClock(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC").day;
const alphabetically = (a: Entry, b: Entry) => a.name.localeCompare(b.name);
const dateLabel = (date: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));

function currentRoute() {
  const [hash, id] = window.location.hash.slice(1).split("/");
  const view = views.find(candidate => candidate.id === hash)?.id ?? "home";
  return { view, id: view === "browse" ? id ?? null : null };
}

export default function Dashboard() {
  const [today, setToday] = useState("");
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [snapshot, setSnapshot] = useState<HouseholdState | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [route, setRoute] = useState<{ view: View; id: string | null }>({ view: "home", id: null });
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Flag | "Needs attention" | "All">("Needs attention");
  const [editor, setEditor] = useState<Entry | null>(null);
  const [deletion, setDeletion] = useState<Entry | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [syncError, setSyncError] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const account = useRef<string | null>(null);

  useEffect(() => {
    function clock() { setToday(todayHere()); }
    function navigation() { setRoute(currentRoute()); setQuery(""); }
    clock();
    navigation();
    const timer = window.setInterval(clock, 30_000);
    window.addEventListener("focus", clock);
    window.addEventListener("hashchange", navigation);
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", clock);
      window.removeEventListener("hashchange", navigation);
    };
  }, []);

  useEffect(() => {
    if (cloud) {
      const { data } = cloud.auth.onAuthStateChange((_event, active) => {
        if (account.current !== (active?.user.id ?? null)) {
          sequence.current++;
          clearPhotos();
          account.current = active?.user.id ?? null;
          setSnapshot(null);
          setEntries([]);
          setEditor(null);
          setDeletion(null);
          setAssistantOpen(false);
          setBulkOpen(false);
          setSyncError("");
          setError("");
          setNotice("");
        }
        setSession(active);
        setReady(true);
      });
      return () => data.subscription.unsubscribe();
    }
    function reload(event?: StorageEvent) {
      if (event && event.key !== demoKey && event.key !== null) return;
      void updateDemo(todayHere(), items => items).then(setEntries).catch(reason => setSyncError(textError(reason))).finally(() => setReady(true));
    }
    function storage(event: StorageEvent) {
      if (event.key !== demoKey && event.key !== null) return;
      if (event.newValue) {
        try { setEntries(JSON.parse(event.newValue)); } catch { setSyncError("Could not read the demo records."); }
      } else reload();
    }
    reload();
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, []);

  const userId = session?.user.id;
  const refresh = useCallback(async () => {
    if (!userId || account.current !== userId) return;
    const current = ++sequence.current;
    try {
      const latest = await getHousehold((id, photo) => {
        if (sequence.current !== current) return;
        setEntries(items => items.map(item => item.id === id ? { ...item, photo } : item));
      });
      if (sequence.current !== current) return;
      setSnapshot(latest);
      setEntries(latest.entries);
      setSyncError("");
      if (!latest.household) { setEditor(null); setDeletion(null); }
    } catch (reason) {
      if (sequence.current === current) setSyncError(textError(reason));
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const update = () => { if (document.visibilityState === "visible") void refresh(); };
    update();
    const timer = window.setInterval(update, 15_000);
    window.addEventListener("focus", update);
    window.addEventListener("online", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("online", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [userId, refresh]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function go(view: View, id: string | null = null) {
    const next = "#" + view + (id ? "/" + id : "");
    if (window.location.hash !== next) window.location.hash = next;
    setRoute({ view, id });
    setQuery("");
    setError("");
    window.scrollTo(0, 0);
  }
  const open = (id: string) => go("browse", id);

  async function save(entry: Entry) {
    validateEntry(entries, entry);
    if (cloud) {
      try {
        await writeEntry(snapshot!.household!, entry, entries.find(item => item.id === entry.id));
        await refresh();
      } catch (reason) {
        await refresh();
        throw new Error(textError(reason));
      }
    } else {
      setEntries(await updateDemo(today, latest => {
        const existing = latest.find(item => item.id === entry.id);
        if ((existing?.revision ?? 0) !== entry.revision) throw new Error("This record changed. Reopen it and try again.");
        validateEntry(latest, entry);
        const next = { ...entry, revision: entry.revision + 1 };
        return existing ? latest.map(item => item.id === entry.id ? next : item) : [...latest, next];
      }));
    }
    setNotice(entry.revision ? "Changes saved." : entry.name + " added.");
  }

  async function destroy() {
    if (!deletion || busy) return;
    setBusy(true);
    setError("");
    const confirmed = descendants(entries, deletion.id).size - 1;
    try {
      if (cloud) { await removeEntry(deletion, confirmed); await refresh(); }
      else setEntries(await updateDemo(today, latest => {
        if (latest.find(entry => entry.id === deletion.id)?.revision !== deletion.revision) throw new Error("This record changed. Reopen it and try again.");
        const removed = descendants(latest, deletion.id);
        if (removed.size - 1 !== confirmed) throw new Error("The contents changed. Review them before deleting.");
        return latest.filter(entry => !removed.has(entry.id));
      }));
      go("browse", deletion.parent_id);
      setDeletion(null);
      setNotice("Record deleted.");
    } catch (reason) { setError(textError(reason)); await refresh(); }
    finally { setBusy(false); }
  }

  async function move(selection: MoveSelection[], destination: string) {
    moveEntries(entries, selection, destination);
    if (cloud) {
      try { await bulkMove(selection, destination); }
      finally { await refresh(); }
    } else {
      setEntries(await updateDemo(today, latest => moveEntries(latest, selection, destination)));
    }
    setNotice("Selected records moved.");
  }

  async function foodAction(entry: Entry, status: "Used" | "Discarded" | "Snooze") {
    if (!entry.food || busy) return;
    setBusy(true);
    setError("");
    try {
      await save({ ...entry, food: status === "Snooze" ? { ...entry.food, snooze: dateOffset(today, 1) } : { ...entry.food, status, snooze: "" } });
      setNotice(status === "Snooze" ? "Reminder snoozed until tomorrow." : "Marked " + status.toLowerCase() + ".");
    } catch (reason) { setError(textError(reason)); }
    finally { setBusy(false); }
  }

  if (!ready || !today || (userId && !snapshot && !syncError)) return <Welcome title="Where Is My Stuff?" subtitle="Opening your inventory…" />;
  if (cloud && !session) return <SignIn />;
  if (session && !snapshot && syncError) return <Welcome title="Couldn’t load your household" subtitle={syncError}><button className="button primary" onClick={() => void refresh()}>Try again</button><button className="text-button" onClick={() => void cloud!.auth.signOut({ scope: "local" })}>Sign out</button></Welcome>;
  if (session && snapshot && !snapshot.household) return <Onboard session={session} offers={snapshot.offers} syncError={syncError} refresh={refresh} />;

  const path = paths(entries);
  const roots = entries.filter(entry => entry.parent_id === null);
  const selected = entries.find(entry => entry.id === route.id);
  const flagged = entries.filter(entry => entry.flag && entry.flag !== "Keep");
  const due = entries.filter(entry => reminderDue(entry.food, today));
  const results = searchEntries(entries, query).sort(alphabetically);
  const searching = Boolean(query.trim());
  const householdName = snapshot?.household?.name ?? "Demo household";
  const totals = (id: string) => descendants(entries, id).size - 1;
  const newEntry = (kind: Entry["kind"] = "item", location: string | null = null) => {
    setError("");
    setEditor(blankEntry(location ?? (kind === "space" ? null : roots[0]?.id ?? null), kind));
  };
  const spaces = (list: Entry[]) => <div className="space-grid">{list.map(entry => {
    const count = totals(entry.id);
    return <button className="space-card" key={entry.id} onClick={() => open(entry.id)}>
      <EntryIcon entry={entry} large /><span><strong>{entry.name}</strong><small>{count} {count === 1 ? "record" : "records"}</small></span><ChevronRight size={16} />
    </button>;
  })}</div>;

  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => go("home")}><span className="brand-mark"><Box size={21} strokeWidth={2} /></span><span>Where Is My Stuff?<small>HOUSEHOLD INVENTORY</small></span></button>
      <div className="side-label">WORKSPACE</div>
      <nav className="desktop-nav" aria-label="Main navigation">{views.map(({ id, label, icon: Icon }) => <a href={"#" + id} key={id} aria-current={!searching && route.view === id ? "page" : undefined} onClick={event => { event.preventDefault(); go(id); }}>
        <Icon size={19} strokeWidth={1.8} /> {label}{id === "soon" && due.length > 0 && <span className="nav-count">{due.length}</span>}
      </a>)}</nav>
      <div className="sidebar-bottom">
        <button className="sidebar-help" onClick={() => go("settings")}><CircleHelp size={17} /> Help &amp; installation</button>
        <button className="household" onClick={() => go("settings")}><span className="avatar"><House size={18} /></span><span><strong>{householdName}</strong><small>{session ? "Shared inventory" : "Local workspace"}</small></span><ChevronRight size={14} /></button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="mobile-brand" aria-label="Home" onClick={() => go("home")}><span className="brand-mark"><Box size={20} /></span></button>
        <div className="global-search" role="search"><Search size={19} aria-hidden /><input ref={searchRef} aria-label="Search your inventory" placeholder="Search your stuff…" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { setQuery(""); event.currentTarget.blur(); } }} />
          {query ? <button className="icon-button" aria-label="Clear search" onClick={() => { setQuery(""); searchRef.current?.focus(); }}><X size={17} /></button> : <span className="search-label">SEARCH</span>}</div>
        <button className="icon-button bell-button" aria-label="Use Soon reminders" onClick={() => go("soon")}><Bell size={20} />{due.length > 0 && <i />}</button>
        <button className="button primary top-add" onClick={() => newEntry("item", selected && selected.kind !== "item" ? selected.id : selected?.parent_id)}><Plus size={19} /><span>Quick add</span></button>
      </header>
      {session && <div className="session-bar"><button onClick={() => go("settings")}><UserRound size={15} /><span>Signed in as <strong>{session.user.email}</strong></span></button></div>}
      <main className="main">
        {syncError && <p className="error" role="alert">{syncError} {session && <button className="text-button" onClick={() => void refresh()}>Retry</button>}</p>}
        {error && !deletion && <p className="error" role="alert">{error}</p>}
        {route.view !== "settings" && <div className="inventory-tools">
          <button className="button secondary mini" onClick={() => setAssistantOpen(true)}><MessageCircle size={16} /> Ask inventory</button>
          <button className="button secondary mini" onClick={() => setBulkOpen(true)}><MoveRight size={16} /> Bulk move</button>
        </div>}
        {searching ? <>
          <div className="page-intro"><span className="eyebrow"><Search size={15} /> INVENTORY SEARCH</span><h1>Search results</h1><p>{results.length} {results.length === 1 ? "match" : "matches"} for “{query.trim()}”</p></div>
          {results.length ? <EntryList entries={results} all={entries} open={open} /> : <Empty title="Nothing found">Try another name, keyword, or something listed inside a container.</Empty>}
        </> : route.view === "home" ? <>
          <div className="page-intro home-intro"><span className="eyebrow"><Sparkles size={15} /> YOUR HOUSEHOLD HUB</span><h1>Home overview</h1><p>Find your things, keep track of food dates, and make room for what matters.</p></div>
          <section className="hero">
            <div className="hero-copy"><span className="hero-label"><Box size={14} /> A PLACE FOR EVERYTHING</span><h2>Where Is My Stuff?</h2><p>Give the things you own a place you can find again.</p>
              <div className="button-row"><button className="button hero-primary" onClick={() => newEntry()}><Plus size={18} /> Add an item</button><button className="button hero-secondary" onClick={() => go("browse")}>Browse storage <ArrowRight size={17} /></button></div>
            </div><HouseArt />
          </section>
          <div className="stats">
            <button className="stat panel" onClick={() => go("browse")}><span className="entry-icon sage"><MapPin size={19} /></span><span><strong>{roots.length}</strong><small>Storage spaces</small></span><ChevronRight size={17} /></button>
            <button className="stat panel" onClick={() => go("soon")}><span className="entry-icon sand"><Leaf size={19} /></span><span><strong>{due.length}</strong><small>Food reminders</small></span><ChevronRight size={17} /></button>
            <button className="stat panel" onClick={() => go("review")}><span className="entry-icon lavender"><Tag size={19} /></span><span><strong>{flagged.length}</strong><small>Flagged for review</small></span><ChevronRight size={17} /></button>
          </div>
          <div className="home-grid">
            <section><div className="section-head"><div><h2>Storage spaces</h2><p>Start with a room or area.</p></div><button className="text-button" onClick={() => go("browse")}>View all <ArrowRight size={15} /></button></div>
              {roots.length ? spaces(roots) : <Empty title="No spaces yet"><button className="text-button" onClick={() => newEntry("space")}>Add a space</button></Empty>}
            </section>
            <section><div className="section-head"><div><h2>Needs attention</h2><p>Small things to follow up on.</p></div></div>
              <div className="attention panel">
                <button onClick={() => go("soon")}><span className="entry-icon sand"><Leaf size={18} /></span><span><strong>Use Soon</strong><small>{due.length ? due.length + (due.length === 1 ? " reminder is due" : " reminders are due") : "No reminders due"}</small></span><ChevronRight size={16} /></button>
                <button onClick={() => go("review")}><span className="entry-icon lavender"><Tag size={18} /></span><span><strong>Declutter review</strong><small>{flagged.length ? flagged.length + (flagged.length === 1 ? " flagged record" : " flagged records") : "No flagged records"}</small></span><ChevronRight size={16} /></button>
              </div>
            </section>
          </div>
        </> : route.view === "browse" ? selected ? <>
          <button className="text-button back" onClick={() => go("browse", selected.parent_id)}><ArrowLeft size={16} /> {selected.parent_id ? "Back to " + path(selected.parent_id).at(-1)?.name : "All spaces"}</button>
          <section className="panel detail">
            <div className="detail-header"><EntryIcon entry={selected} large /><div><span className="eyebrow">{selected.type || selected.kind}</span><h1>{selected.name}</h1></div></div>
            <Breadcrumb path={path(selected.id)} onOpen={open} />
            {quantityOf(selected) && <p><strong>Quantity</strong> · {quantityOf(selected)}</p>}
            {selected.photo && <img className="detail-photo" src={selected.photo} alt={selected.name} />}
            {selected.description && <div><h3>Description &amp; contents</h3><p className="preserve">{selected.description}</p></div>}
            {selected.keywords && <p className="muted">Keywords · {selected.keywords}</p>}
            <div className="button-row">{selected.flag && <span className={"pill " + selected.flag.toLowerCase()}>{selected.flag}</span>}
              {selected.food && <span className="pill review">{selected.food.status}</span>}</div>
            {selected.food && <p>{selected.food.dateType} · {selected.food.date ? dateLabel(selected.food.date) : "No date entered"}{selected.food.snooze ? " · Snoozed until " + dateLabel(selected.food.snooze) : ""}</p>}
            <div className="button-row"><button className="button secondary" onClick={() => setEditor(selected)}><Pencil size={16} /> Edit or move</button>
              {selected.kind !== "item" && <button className="button primary" onClick={() => newEntry("item", selected.id)}><Plus size={17} /> Add here</button>}
              <button className="button danger-quiet" onClick={() => { setError(""); setDeletion(selected); }}><Trash2 size={16} /> Delete</button></div>
          </section>
          {selected.kind !== "item" && <section className="section-gap"><div className="section-head"><div><h2>Inside {selected.name}</h2><p>Items and locations stored here.</p></div></div>
            {entries.some(entry => entry.parent_id === selected.id) ? <EntryList entries={entries.filter(entry => entry.parent_id === selected.id).sort(alphabetically)} all={entries} open={open} /> : <Empty title="Nothing stored here yet">Use Add here to put an item or container in this location.</Empty>}
          </section>}
        </> : <>
          <div className="page-intro with-action"><div><span className="eyebrow"><FolderOpen size={15} /> STORAGE</span><h1>Browse storage</h1><p>Explore rooms, shelves, and everything inside them.</p></div><button className="button primary" onClick={() => newEntry("space")}><Plus size={17} /> Add a space</button></div>
          {route.id && <p className="info-box">That record is unavailable. Choose another location below.</p>}
          {roots.length ? spaces(roots) : <Empty title="No spaces yet">Add a space to start organizing.</Empty>}
        </> : route.view === "soon" ? <>
          <div className="page-intro"><span className="eyebrow"><Leaf size={15} /> FOOD REMINDERS</span><h1>Use Soon</h1><p>Review the dates you entered and update food you’ve used or discarded.</p></div>
          <div className="info-box soon-info"><Bell size={17} /><span>{due.length ? due.length + (due.length === 1 ? " enabled reminder is due." : " enabled reminders are due.") : "No enabled reminders are due."} Manage external notifications in <button className="text-button" onClick={() => go("settings")}>Settings</button>.</span></div>
          {["Overdue", "Due today", "Upcoming", "No date", "Finished"].map(group => {
            const items = entries.filter(entry => entry.food && foodGroup(entry.food, today) === group)
              .sort((a, b) => a.food!.date.localeCompare(b.food!.date) || alphabetically(a, b));
            if (!items.length && ["No date", "Finished"].includes(group)) return null;
            return <section className="section-gap" key={group}><div className="section-head"><h2>{group} <span className="section-count">{items.length}</span></h2></div>
              {items.length ? <EntryList entries={items} all={entries} open={open} extra={entry => <>
                <span className="food-date">{entry.food!.date ? entry.food!.dateType + " · " + dateLabel(entry.food!.date) : "No date entered"}{entry.food!.quantity && " · " + entry.food!.quantity}{entry.food!.status !== "Active" && " · " + entry.food!.status}
                  {entry.food!.status === "Active" && entry.food!.snooze > today && " · Snoozed until " + dateLabel(entry.food!.snooze)}</span>
                <div className="button-row"><button className="button secondary mini" onClick={() => setEditor(entry)}>Edit date</button>
                  {entry.food!.status === "Active" && <><button className="button secondary mini" disabled={busy} onClick={() => void foodAction(entry, "Used")}>Used</button><button className="button secondary mini" disabled={busy} onClick={() => void foodAction(entry, "Discarded")}>Discarded</button>
                    {entry.food!.remind && entry.food!.date && <button className="button secondary mini" disabled={busy || entry.food!.snooze > today} onClick={() => void foodAction(entry, "Snooze")}>Snooze until tomorrow</button>}</>}
                </div>
              </>} /> : <p className="quiet-row">No items in this group.</p>}
            </section>;
          })}
        </> : route.view === "review" ? <>
          <div className="page-intro"><span className="eyebrow"><Tag size={15} /> DECLUTTER</span><h1>Review belongings</h1><p>See the flags your household has set, and decide what to keep, donate, sell, or discard.</p></div>
          <div className="filter-row" aria-label="Filter by declutter flag"><SlidersHorizontal size={17} />{(["Needs attention", ...declutterFlags.filter(flag => flag !== "Keep"), "Keep", "All"] as const).map(value => <button className={"button mini " + (filter === value ? "primary" : "secondary")} key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div>
          {(() => {
            const items = (filter === "Needs attention" ? flagged : entries.filter(entry => entry.flag && (filter === "All" || entry.flag === filter))).sort(alphabetically);
            return items.length ? <EntryList entries={items} all={entries} open={open} extra={entry => <button className="button secondary mini" onClick={() => setEditor(entry)}>Edit flag</button>} /> : <Empty title="No records with this flag">Set a declutter flag when adding or editing a record.</Empty>;
          })()}
        </> : <>
          <div className="page-intro"><span className="eyebrow"><Settings2 size={15} /> WORKSPACE</span><h1>Settings</h1><p>Manage household access, reminders, and installation.</p></div>
          <Settings session={session} snapshot={snapshot} refresh={refresh} />
        </>}
        <footer className="footer"><span><Box size={14} /> Where Is My Stuff?</span><span><Cloud size={15} /> {session ? "Household workspace" : "Demo · saved on this device"}</span></footer>
      </main>
    </div>
    <nav className="mobile-nav" aria-label="Main navigation">{views.map(({ id, icon: Icon, label }) => <a href={"#" + id} key={id} aria-current={!searching && route.view === id ? "page" : undefined} onClick={event => { event.preventDefault(); go(id); }}><Icon size={20} strokeWidth={1.8} />{label}</a>)}</nav>
    {editor && <Editor key={editor.id} initial={editor} entries={entries} close={() => setEditor(null)} save={save} />}
    {assistantOpen && <InventoryAssistant entries={entries} today={today} open={open} close={() => setAssistantOpen(false)} />}
    {bulkOpen && <BulkMove entries={entries} move={move} close={() => setBulkOpen(false)} />}
    {deletion && <Modal title={"Delete " + deletion.name + "?"} close={busy ? () => {} : () => setDeletion(null)}>
      <p className="delete-copy">{totals(deletion.id) > 0 ? "This will also delete all " + totals(deletion.id) + " records stored inside it. This action is permanent." : "This permanently removes the record from your inventory."}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="modal-actions"><button className="button secondary" disabled={busy} onClick={() => setDeletion(null)}>Cancel</button><button className="button danger" disabled={busy} onClick={() => void destroy()}>{busy ? "Deleting…" : totals(deletion.id) > 0 ? "Delete with contents" : "Delete"}</button></div>
    </Modal>}
    {notice && <div className="toast" role="status">{notice}</div>}
  </div>;
}
