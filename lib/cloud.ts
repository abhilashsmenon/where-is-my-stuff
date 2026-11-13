import { createClient } from "@supabase/supabase-js";
import type { Entry, MoveSelection } from "./inventory";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const cloud = url && key ? createClient(url, key) : null;
export const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

export type Household = { id: string; name: string; owner_id: string };
export type Person = { user_id: string; email: string };
export type Invite = { id: string; name: string; owner_email: string };
export type HouseholdState = { household: Household | null; members: Person[]; invites: string[]; offers: Invite[]; entries: Entry[] };
type Row = Omit<Entry, "photo"> & { photo_key: string | null };

const photos = new Map<string, string>();
let photoSession = 0;

export function clearPhotos() {
  photoSession++;
  for (const url of photos.values()) URL.revokeObjectURL(url);
  photos.clear();
}

export async function getHousehold(onPhoto: (id: string, photo: string) => void): Promise<HouseholdState> {
  const session = photoSession;
  const { data, error } = await cloud!.rpc("household_snapshot");
  if (error) throw error;
  if (session !== photoSession) throw new Error("Your session changed.");
  const snapshot = data as Omit<HouseholdState, "entries"> & { entries: Row[] };
  const keep = new Set(snapshot.entries.flatMap(entry => entry.photo_key ? [entry.photo_key] : []));
  for (const [path, url] of photos) if (!keep.has(path)) {
    URL.revokeObjectURL(url);
    photos.delete(path);
  }
  const entries = snapshot.entries.map(({ photo_key, ...entry }) => ({ ...entry, photo: photo_key ? photos.get(photo_key) ?? null : null }));
  const missing = snapshot.entries.filter(entry => entry.photo_key && !photos.has(entry.photo_key));
  void (async () => {
    for (let index = 0; index < missing.length && session === photoSession; index += 6) {
      await Promise.all(missing.slice(index, index + 6).map(async entry => {
        const photo = await downloadPhoto(entry.photo_key!, session).catch(() => null);
        if (photo && session === photoSession) onPhoto(entry.id, photo);
      }));
    }
  })();
  return { ...snapshot, entries };
}

async function downloadPhoto(path: string, session: number) {
  const cached = photos.get(path);
  if (cached) return cached;
  const { data, error } = await cloud!.storage.from("household-photos").download(path);
  if (error || session !== photoSession) return null;
  const existing = photos.get(path);
  if (existing) return existing;
  const url = URL.createObjectURL(data);
  photos.set(path, url);
  return url;
}

export async function writeEntry(household: Household, entry: Entry, previous: Entry | undefined) {
  const { photo, ...fields } = entry;
  const bucket = cloud!.storage.from("household-photos");
  let uploaded: string | null = null;
  if (photo?.startsWith("data:image/jpeg;")) {
    uploaded = [household.id, entry.id, crypto.randomUUID() + ".jpg"].join("/");
    const { error } = await bucket.upload(uploaded, await (await fetch(photo)).blob(), { contentType: "image/jpeg", upsert: false });
    if (error) throw new Error(error.message);
  }
  const { data, error } = await cloud!.rpc("save_entry", {
    body: fields,
    replace_photo: Boolean(uploaded) || (photo === null && Boolean(previous?.photo)),
    new_photo: uploaded,
  });
  if (error) {
    // A transport failure can arrive after the database committed. Storage policy protects referenced files.
    if (uploaded) await bucket.remove([uploaded]);
    throw new Error(error.message);
  }
  if (data) await bucket.remove([data]);
}

export async function removeEntry(entry: Entry, confirmedDescendants: number) {
  const { data, error } = await cloud!.rpc("delete_entry", {
    entry_id: entry.id, expected_revision: entry.revision, confirmed_descendants: confirmedDescendants,
  });
  if (error) throw new Error(error.message);
  if (data?.length) await cloud!.storage.from("household-photos").remove(data);
}

export async function bulkMove(selection: MoveSelection[], destination: string) {
  const { error } = await cloud!.rpc("bulk_move_entries", { selection, destination });
  if (error) throw new Error(error.message);
}
