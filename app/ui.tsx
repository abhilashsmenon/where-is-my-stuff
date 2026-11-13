"use client";

import {
  Armchair, Archive, ArrowDownToLine, ArrowRight, BedDouble, Bell, Box, ChefHat, ChevronRight,
  CircleHelp, ClipboardList, DoorOpen, House, Leaf, MapPin, Package, Refrigerator, Search, ShowerHead,
  Sparkles, Tags, Utensils, X,
} from "lucide-react";
import { type ReactNode } from "react";
import { type Entry, paths, quantityOf } from "../lib/inventory";

const roomStyles = {
  "Living Room": [Armchair, "sage"],
  "Kitchen": [ChefHat, "sand"],
  "Living Room Entrance": [DoorOpen, "lavender"],
  "Common Bathroom": [ShowerHead, "blue"],
  "Master Bedroom": [BedDouble, "rose"],
  "Master Bathroom": [ShowerHead, "blue"],
  "Other Bedroom": [BedDouble, "lavender"],
  "Pantry": [Archive, "sand"],
  "Patio": [Leaf, "sage"],
  "Refrigerator": [Refrigerator, "blue"],
} as const;

export function EntryIcon({ entry, large = false }: { entry: Entry; large?: boolean }) {
  const [Icon, color] = roomStyles[entry.name as keyof typeof roomStyles] ??
    (entry.food ? [Utensils, "sand"] : entry.kind === "space" ? [House, "sage"] : entry.kind === "container" ? [Archive, "sage"] : [Package, "lavender"]);
  return <span className={"entry-icon " + color + (large ? " large" : "")}><Icon size={large ? 22 : 18} strokeWidth={1.8} /></span>;
}

export function Breadcrumb({ path, onOpen }: { path: Entry[]; onOpen?: (id: string) => void }) {
  return <span className="breadcrumb">
    <MapPin size={13} aria-hidden />
    {path.map((entry, index) => <span key={entry.id}>
      {index > 0 && <ChevronRight size={12} aria-hidden />}
      {onOpen && index < path.length - 1 ? <button onClick={() => onOpen(entry.id)}>{entry.name}</button> : entry.name}
    </span>)}
  </span>;
}

export function EntryList({ entries, all, open, extra }: {
  entries: Entry[]; all: Entry[]; open: (id: string) => void; extra?: (entry: Entry) => ReactNode;
}) {
  const path = paths(all);
  return <div className="entry-list">{entries.map(entry => <div className="entry-row" key={entry.id}>
    <button className="entry-main" onClick={() => open(entry.id)}>
      {entry.photo ? <img className="thumb" src={entry.photo} alt="" /> : <EntryIcon entry={entry} />}
      <span className="entry-copy">
        <strong>{entry.name}</strong>
        <Breadcrumb path={path(entry.id)} />
        {quantityOf(entry) && <span className="entry-description">Quantity · {quantityOf(entry)}</span>}
        {entry.food?.date && <span className="entry-description">{entry.food.dateType} · {entry.food.date}</span>}
        {entry.description && <span className="entry-description">{entry.description}</span>}
      </span>
      {entry.flag && <span className={"pill " + entry.flag.toLowerCase()}>{entry.flag}</span>}
      {entry.food && !extra && <span className="pill review">{entry.food.status === "Active" ? "Food" : entry.food.status}</span>}
      <ChevronRight className="row-arrow" size={17} />
    </button>
    {extra && <div className="row-actions">{extra(entry)}</div>}
  </div>)}</div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><span className="entry-icon sage"><Box size={20} /></span><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return <dialog ref={node => { if (node && !node.open) node.showModal(); }} onCancel={event => { event.preventDefault(); close(); }} aria-label={title} className="modal">
    <div className="modal-head"><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={close}><X size={20} /></button></div>
    {children}
  </dialog>;
}

export function HouseArt() {
  return <svg className="hero-art" viewBox="0 0 380 233" fill="none" aria-hidden="true">
    <defs>
      <pattern id="paper-grain" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".6" fill="#eaf0cc" opacity=".28"/><circle cx="5" cy="5" r=".45" fill="#eaf0cc" opacity=".24"/></pattern>
    </defs>
    <circle cx="229" cy="121" r="107" fill="#ffffff" opacity=".052" />
    <circle cx="229" cy="121" r="91" stroke="#b3c4a4" opacity=".22" strokeDasharray="2 5" />
    <path d="M35 199h322M58 208h272" stroke="#b3c4a4" strokeLinecap="round" opacity=".34" />
    <path d="M64 74h14m-7-7v14m260-20h18m-9-9v18M111 36h10m-5-5v10" stroke="#d5dfb8" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="312" cy="97" r="2.4" fill="#e9b67f" /><circle cx="82" cy="134" r="2" fill="#dae2ba" />
    <path d="M104 165h106l17 32H90z" fill="#cb9062" stroke="#263e33" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M100 134h109v62H100z" fill="#e5b383" stroke="#263e33" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M100 134h109v62H100z" fill="url(#paper-grain)"/>
    <path d="M93 128a3 3 0 0 1 3-3h115a3 3 0 0 1 3 3v13H93z" fill="#efd1a1" stroke="#263e33" strokeWidth="2"/>
    <rect x="137" y="153" width="34" height="13" rx="4" fill="#f5e8ca" stroke="#263e33" strokeWidth="1.5"/>
    <path d="M143 159h21" stroke="#a37453" strokeLinecap="round"/>
    <path d="M181 155h108v42H181z" fill="#98ab78" stroke="#263e33" strokeWidth="2"/>
    <path d="M181 155h108v42H181z" fill="url(#paper-grain)"/>
    <path d="M290 155l19-12v39l-19 15z" fill="#798f62" stroke="#263e33" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M176 151l20-12h114l-19 13H176z" fill="#ccd6a5" stroke="#263e33" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M176 151h115v12H176z" fill="#c0cd98" stroke="#263e33" strokeWidth="2"/>
    <path d="M291 151l19-12v12l-19 12z" fill="#a4b781" stroke="#263e33" strokeWidth="2" strokeLinejoin="round"/>
    <rect x="217" y="174" width="31" height="10" rx="3" fill="#e9edd0" stroke="#263e33" strokeWidth="1.5"/>
    <path d="M220 111c-3-25-17-41-36-54 3 19 12 39 35 55m4 0c3-20 17-29 34-33-5 14-14 26-34 34m-3-15c-1-22 7-44 23-56 2 22-5 42-22 56" fill="#bdcc95" stroke="#253e34" strokeWidth="1.7" strokeLinejoin="round"/>
    <path d="M220 115c-1-20 4-38 14-58m-14 54c-8-16-14-24-25-40m25 43c11-14 17-18 28-26" stroke="#577256" strokeWidth="1.5" strokeLinecap="round"/>
    <path d="M204 114h33l-5 25h-23z" fill="#dc936d" stroke="#263e33" strokeWidth="2" strokeLinejoin="round"/>
    <rect x="201" y="109" width="39" height="8" rx="2" fill="#eeb394" stroke="#263e33" strokeWidth="1.8"/>
    <path d="M317 174c9-10 17-13 25-10-4 7-12 13-25 10m-1 8c9-1 16 2 20 8-9 2-17-1-20-8m-1 13c3-18 6-24 18-27" fill="#9caf82" stroke="#9caf82" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

export { ArrowDownToLine, ArrowRight, Bell, CircleHelp, ClipboardList, Search, Sparkles, Tags };
