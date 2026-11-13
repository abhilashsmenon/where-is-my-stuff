export type Kind = "space" | "container" | "item";
export const declutterFlags = ["Keep", "Review", "Donate", "Sell", "Discard"] as const;
export type Flag = typeof declutterFlags[number];
export type Food = {
  quantity: string;
  date: string;
  dateType: "Best Before" | "Use By" | "Custom";
  remind: boolean;
  lead: number;
  status: "Active" | "Used" | "Discarded";
  snooze: string;
};

export type Entry = {
  id: string;
  parent_id: string | null;
  kind: Kind;
  type: string;
  name: string;
  description: string;
  keywords: string;
  quantity?: string;
  flag: Flag | null;
  photo: string | null;
  food: Food | null;
  revision: number;
};

export const spaces = [
  "Living Room", "Kitchen", "Living Room Entrance", "Common Bathroom",
  "Master Bedroom", "Master Bathroom", "Other Bedroom", "Pantry", "Patio",
];

export const initialFood: Food = {
  quantity: "", date: "", dateType: "Best Before", remind: true, lead: 3, status: "Active", snooze: "",
};

export function blankEntry(parent_id: string | null, kind: Kind = "item"): Entry {
  return {
    id: crypto.randomUUID(), parent_id, kind, type: "", name: "", description: "",
    keywords: "", quantity: "", flag: null, photo: null, food: null, revision: 0,
  };
}

export function paths(entries: Entry[]) {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  return (id: string | null): Entry[] => {
    const path: Entry[] = [];
    const seen = new Set<string>();
    let entry = id ? byId.get(id) : undefined;
    while (entry && !seen.has(entry.id)) {
      path.push(entry);
      seen.add(entry.id);
      entry = entry.parent_id ? byId.get(entry.parent_id) : undefined;
    }
    return path.reverse();
  };
}

export function descendants(entries: Entry[], id: string) {
  const children = new Map<string, string[]>();
  for (const entry of entries) {
    if (!entry.parent_id) continue;
    const siblings = children.get(entry.parent_id) ?? [];
    siblings.push(entry.id);
    children.set(entry.parent_id, siblings);
  }
  const found = new Set([id]);
  const queue = [id];
  for (const parent of queue) {
    for (const child of children.get(parent) ?? []) {
      if (found.has(child)) continue;
      found.add(child);
      queue.push(child);
    }
  }
  return found;
}

export function validateEntry(entries: Entry[], entry: Entry) {
  if (!entry.name.trim()) throw new Error("Enter a name.");
  if (quantityOf(entry).length > 120) throw new Error("Keep the quantity under 120 characters.");
  if (!entry.parent_id && entry.kind !== "space") throw new Error("Choose a storage location.");
  if (entry.parent_id) {
    const parent = entries.find(candidate => candidate.id === entry.parent_id);
    if (!parent || parent.kind === "item") throw new Error("Choose an existing storage location.");
    if (descendants(entries, entry.id).has(parent.id)) throw new Error("Choose a location outside this entry.");
  }
  if (entry.kind === "item" && entries.some(child => child.parent_id === entry.id)) {
    throw new Error("Move the contents out before changing this to an item.");
  }
}

export function quantityOf(entry: Entry) {
  return entry.quantity || entry.food?.quantity || "";
}

export type MoveSelection = { id: string; revision: number };

export function moveEntries(entries: Entry[], selection: MoveSelection[], destination: string): Entry[] {
  if (!selection.length || selection.length > 500) throw new Error("Select between 1 and 500 records.");
  const ids = new Set(selection.map(entry => entry.id));
  if (ids.size !== selection.length) throw new Error("Each record can only be selected once.");
  const parent = entries.find(entry => entry.id === destination);
  if (!parent || parent.kind === "item") throw new Error("Choose an existing storage location.");
  const path = paths(entries);
  for (const chosen of selection) {
    const entry = entries.find(candidate => candidate.id === chosen.id);
    if (!entry || entry.revision !== chosen.revision) throw new Error("A selected record changed. Select the records again.");
    if (path(destination).some(ancestor => ancestor.id === chosen.id)) {
      throw new Error("Choose a location outside all selected records.");
    }
  }
  const roots = new Set(selection.filter(entry =>
    !path(entry.id).slice(0, -1).some(ancestor => ids.has(ancestor.id))).map(entry => entry.id));
  return entries.map(entry => roots.has(entry.id) ? { ...entry, parent_id: destination, revision: entry.revision + 1 } : entry);
}

export function searchEntries(entries: Entry[], query: string) {
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return entries.filter(entry => {
    const text = [entry.name, entry.type, entry.description, entry.keywords].join(" ").toLocaleLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function localClock(now: Date, zone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
  return { day: [value("year"), value("month"), value("day")].join("-"), time: [value("hour"), value("minute")].join(":") };
}

export function dateOffset(date: string, days: number) {
  const utc = new Date(date + "T00:00:00Z");
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function foodGroup(food: Food, today: string) {
  if (food.status !== "Active") return "Finished";
  if (!food.date) return "No date";
  if (food.date < today) return "Overdue";
  if (food.date === today) return "Due today";
  return "Upcoming";
}

export function reminderDue(food: Food | null, today: string) {
  return Boolean(food?.status === "Active" && food.remind && food.date &&
    (!food.snooze || food.snooze <= today) && food.date <= dateOffset(today, food.lead));
}

export function demoEntries(today: string): Entry[] {
  const entries: Entry[] = [];
  const add = (name: string, kind: Kind, parent_id: string | null, extra: Partial<Entry> = {}) => {
    const entry = { ...blankEntry(parent_id, kind), name, revision: 1, ...extra };
    entries.push(entry);
    return entry.id;
  };
  const [living, kitchen, entrance, bath, bedroom, , other, pantry, patio] = spaces.map(name => add(name, "space", null, { type: "Room" }));
  const wardrobe = add("Wardrobe", "container", bedroom, { type: "Cabinet" });
  add("Study Table", "container", bedroom, { type: "Area" });
  add("Under Bed", "container", bedroom, { type: "Area" });
  const fridge = add("Refrigerator", "container", kitchen, { type: "Appliance" });
  const rack = add("Top Rack", "container", wardrobe, { type: "Shelf" });
  const suitcase = add("Blue Suitcase", "container", rack, { type: "Suitcase", description: "Winter scarves, a wool hat, and ski goggles.", keywords: "winter gear travel" });
  const clothes = add("Winter Clothes", "container", suitcase, { type: "Bag" });
  add("Gloves", "item", clothes, { description: "Black waterproof gloves." });
  const cabinet = add("Bottom Cabinet", "container", kitchen, { type: "Cabinet" });
  add("Pressure Cooker", "item", cabinet, { flag: "Keep" });
  add("Greek Yogurt", "item", fridge, { food: { ...initialFood, date: today, quantity: "1 tub" } });
  add("Baby Spinach", "item", fridge, { food: { ...initialFood, date: dateOffset(today, 2), quantity: "1 bag", dateType: "Use By" } });
  add("Rolled Oats", "item", pantry, { food: { ...initialFood, date: dateOffset(today, 12), quantity: "1 jar" } });
  add("Board Games", "container", living, { type: "Bin", description: "Catan, playing cards, and a travel chess set." });
  add("Umbrellas", "item", entrance, { description: "Two folding umbrellas." });
  add("Spare Towels", "item", bath);
  add("Desk Lamp", "item", other, { flag: "Donate" });
  add("Garden Tools", "container", patio, { type: "Bin", flag: "Review", description: "Pruning shears, trowel, and garden gloves." });
  return entries;
}
