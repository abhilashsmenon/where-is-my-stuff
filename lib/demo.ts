import { type Entry, demoEntries } from "./inventory";

export const demoKey = "where-is-my-stuff.demo.v1";

export function loadDemo(today: string): Entry[] {
  const stored = localStorage.getItem(demoKey);
  if (stored) return JSON.parse(stored);
  const entries = demoEntries(today);
  localStorage.setItem(demoKey, JSON.stringify(entries));
  return entries;
}

export async function updateDemo(today: string, update: (entries: Entry[]) => Entry[]) {
  const write = () => {
    const entries = update(loadDemo(today));
    try { localStorage.setItem(demoKey, JSON.stringify(entries)); }
    catch { throw new Error("Device storage is full or unavailable. Remove a photo and try again."); }
    return entries;
  };
  return navigator.locks ? navigator.locks.request(demoKey, write) : write();
}
