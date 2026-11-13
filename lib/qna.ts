import { dateOffset, declutterFlags, descendants, paths, quantityOf, type Entry } from "./inventory.ts";

export type InventoryAnswer = { text: string; entries: Entry[] };

function normalize(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[’']/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

function words(text: string) {
  return normalize(text).split(" ").filter(Boolean).map(word => {
    if (word.endsWith("ies") && word.length > 4) return word.slice(0, -3) + "y";
    return word.endsWith("s") && !word.endsWith("ss") && word.length > 3 ? word.slice(0, -1) : word;
  });
}

function find(entries: Entry[], subject: string) {
  const terms = words(subject).filter(word => !["the", "a", "an", "my", "our"].includes(word));
  if (!terms.length) return [];
  const matches = (text: string) => {
    const candidates = words(text);
    return terms.every(term => candidates.some(candidate => candidate.includes(term)));
  };
  const names = entries.filter(entry => matches(entry.name));
  return names.length ? names : entries.filter(entry => matches([entry.name, entry.keywords, entry.description].join(" ")));
}

export function answerInventory(entries: Entry[], question: string, today: string): InventoryAnswer {
  const text = normalize(question).replace(/\bwhats\b/g, "what is").replace(/\bwheres\b/g, "where is");
  const help = "Ask where something is, what’s inside a location, how many you have, what’s marked to sell, or which food is due soon.";
  if (!text) return { text: help, entries: [] };
  const flag = declutterFlags.find(flag => new RegExp("\\b" + flag.toLowerCase() + "\\b").test(text));
  if (flag && /\b(marked|flagged|what|which|show|list)\b/.test(text)) {
    const matches = entries.filter(entry => entry.flag === flag);
    return { text: matches.length ? "These records are marked " + flag + "." : "No records are marked " + flag + ".", entries: matches };
  }
  if (!/^(?:where|how)\b/.test(text) && /\b(food|expire|expires|expiry|expiring|overdue|use soon|due today|best before|use by)\b/.test(text)) {
    const overdue = /\b(overdue|expired|past)\b/.test(text);
    const dueToday = /\b(today)\b/.test(text);
    const cutoff = /\b(week|seven|7)\b/.test(text) ? dateOffset(today, 7) : null;
    const undated = /\b(no date|without a date)\b/.test(text);
    const matches = entries.filter(entry => {
      const food = entry.food;
      if (!food || food.status !== "Active") return false;
      if (undated) return !food.date;
      if (!food.date) return false;
      if (overdue) return food.date < today;
      if (dueToday) return food.date === today;
      return food.date <= (cutoff ?? dateOffset(today, food.lead));
    }).sort((a, b) => a.food!.date.localeCompare(b.food!.date));
    return { text: matches.length ? "These active food records match the dates you entered." : "No active food records match those dates.", entries: matches };
  }
  const contents = text.match(/^(?:what(?: is| are| do we have| do i have)?|show(?: me)?|list)(?: the)?(?: items| things| contents)?\s+(?:inside|in|within|of)\s+(.+)$/);
  if (contents) {
    const locations = find(entries.filter(entry => entry.kind !== "item"), contents[1]);
    if (!locations.length) return { text: "I couldn’t find that storage location. Try its saved name.", entries: [] };
    if (locations.length > 1) return { text: "Several locations match. Open one below to see its contents.", entries: locations };
    const location = locations[0];
    const inside = descendants(entries, location.id);
    const children = entries.filter(entry => entry.id !== location.id && inside.has(entry.id));
    const description = location.description ? " Its recorded contents say “" + location.description + "”." : "";
    return { text: children.length ? "Here’s what is registered inside " + location.name + "." + description :
      "There are no individually registered records inside " + location.name + "." + description, entries: [location, ...children] };
  }
  const quantityQuestion = text.startsWith("how many ") || text.startsWith("how much ");
  const subject = text
    .replace(/^(?:where(?: is| are| did i put| did we put| can i find| can we find)?|find|locate|search for|how many|how much|do (?:i|we) have|show me)\s+/, "")
    .replace(/\s+(?:do (?:i|we) have|have (?:i|we) got|is stored|are stored|please)$/, "");
  if (subject === text && !/^(?:where|find|locate|how many|how much|do (?:i|we) have|show me)\b/.test(text)) {
    return { text: help, entries: [] };
  }
  const matches = find(entries, subject);
  if (!matches.length) return { text: "I couldn’t find a matching record. Try the item’s name or a word listed in its contents.", entries: [] };
  if (quantityQuestion) {
    return { text: "Here are the saved quantities by record. " + matches.map(entry =>
      entry.name + " · " + (quantityOf(entry) || "quantity not recorded")).join(". ") + ".", entries: matches };
  }
  const path = paths(entries);
  return { text: matches.length === 1 ? matches[0].name + " is at " + path(matches[0].id).map(entry => entry.name).join(" → ") + "." :
    "I found " + matches.length + " matching records. Their saved locations are below.", entries: matches };
}
