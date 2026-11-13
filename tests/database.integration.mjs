import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { blankEntry, initialFood, paths } from "../lib/inventory.ts";

test("migration enforces shared access, tenant isolation, moves, photo policies, and daily claims", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
    create table storage.objects (bucket_id text references storage.buckets, name text, primary key (bucket_id, name));
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage to authenticated;
    grant select, insert, delete on storage.objects to authenticated;
  `);
  await db.exec(await readFile(new URL("../supabase/0001_household.sql", import.meta.url), "utf8"));

  const owner = crypto.randomUUID();
  const partner = crypto.randomUUID();
  const outsider = crypto.randomUUID();
  const unverified = crypto.randomUUID();
  const query = (sql, params) => db.query(sql, params);
  const value = async (sql, params) => Object.values((await query(sql, params)).rows[0])[0];
  const actor = async (id, role = "authenticated") => {
    await db.exec("reset role");
    await query("select set_config('request.jwt.claim.sub', $1, false)", [id ?? ""]);
    await db.exec("set role " + role);
  };
  const snapshot = () => value("select public.household_snapshot()");
  const save = (record, photo = null) => value("select public.save_entry($1, $2, $3)", [JSON.stringify(record), Boolean(photo), photo]);

  for (const [id, email] of [[owner, "one@example.test"], [partner, "two@example.test"], [outsider, "other@example.test"], [unverified, "unknown@example.test"]]) {
    await query("insert into auth.users values ($1, $2, $3)", [id, email, id === unverified ? null : new Date().toISOString()]);
  }
  await actor(owner);
  const household = await value("select public.create_household('The Grove')");
  const seeded = (await snapshot()).entries;
  assert.equal(seeded.filter(entry => entry.parent_id === null).length, 9);
  const bedroom = seeded.find(entry => entry.name === "Master Bedroom");
  const fridge = seeded.find(entry => entry.name === "Refrigerator");
  const pantry = seeded.find(entry => entry.name === "Pantry");
  const suitcase = { ...blankEntry(bedroom.id, "container"), name: "Blue Suitcase" };
  const bag = { ...blankEntry(suitcase.id, "container"), name: "Winter Bag" };
  const gloves = { ...blankEntry(bag.id), name: "Gloves" };
  const oats = { ...blankEntry(pantry.id), name: "Oats", flag: "Keep" };
  const location = [household, suitcase.id, crypto.randomUUID() + ".jpg"].join("/");
  await query("insert into storage.objects values ('household-photos', $1)", [location]);
  await save(suitcase, location);
  await save(bag);
  await save(gloves);
  await save(oats);
  await db.exec("reset role");
  await db.exec(await readFile(new URL("../supabase/0002_sell_flag.sql", import.meta.url), "utf8"));
  await actor(owner);
  const legacyFood = { ...blankEntry(pantry.id), name: "Legacy jars", food: { ...initialFood, quantity: "2 jars" } };
  delete legacyFood.quantity;
  await save(legacyFood);
  await db.exec("reset role");
  await db.exec(await readFile(new URL("../supabase/0003_quantity_bulk_moves.sql", import.meta.url), "utf8"));
  await actor(owner);
  assert.equal((await snapshot()).entries.find(entry => entry.id === legacyFood.id).quantity, "2 jars");
  await save({ ...legacyFood, revision: 1, food: { ...legacyFood.food, quantity: "3 jars" } });
  assert.equal((await snapshot()).entries.find(entry => entry.id === legacyFood.id).quantity, "3 jars");
  await assert.rejects(value("select public.save_entry_v1($1, false, null)", [JSON.stringify(oats)]), /permission denied/);
  assert.equal((await snapshot()).entries.find(entry => entry.id === oats.id).flag, "Keep");
  await query("select public.invite_household_member('Two@Example.test')");
  await query("select public.invite_household_member('unknown@example.test')");
  assert.deepEqual((await snapshot()).invites, ["two@example.test", "unknown@example.test"]);
  await actor(unverified);
  assert.deepEqual((await snapshot()).offers, []);
  await assert.rejects(query("select public.accept_household_invite($1)", [household]), /verified email/);

  await actor(outsider);
  const otherHousehold = await value("select public.create_household('Separate home')");
  await query("select public.invite_household_member('two@example.test')");

  await actor(partner);
  assert.deepEqual((await snapshot()).offers, [
    { id: otherHousehold, name: "Separate home", owner_email: "other@example.test" },
    { id: household, name: "The Grove", owner_email: "one@example.test" },
  ]);
  assert.deepEqual((await snapshot()).entries, []);
  await query("select public.accept_household_invite($1)", [household]);
  assert.equal((await snapshot()).members.length, 2);
  await save({ ...oats, revision: 1, flag: "Sell" });
  assert.equal((await snapshot()).entries.find(entry => entry.id === suitcase.id).photo_key, location);
  assert.equal(await value("select count(*) from storage.objects where name = $1", [location]), 1);
  await assert.rejects(query("select public.invite_household_member('nobody@example.test')"), /Only the household owner/);
  await assert.rejects(save({ ...suitcase, revision: 1, parent_id: bag.id }), /outside this entry/);
  await assert.rejects(save({ ...suitcase, revision: 1, kind: "item" }), /Move the contents/);
  await save({ ...suitcase, revision: 1, parent_id: pantry.id });
  assert.deepEqual(paths((await snapshot()).entries)(gloves.id).map(entry => entry.name), ["Pantry", "Blue Suitcase", "Winter Bag", "Gloves"]);
  await assert.rejects(save({ ...suitcase, revision: 1, parent_id: fridge.id }), /record changed/);
  await assert.rejects(query("select public.delete_entry($1, 2, 0)", [suitcase.id]), /contents changed/);
  await assert.rejects(query("select public.delete_entry($1, 2, 1)", [suitcase.id]), /contents changed/);
  assert.equal((await query("delete from storage.objects where name = $1 returning name", [location])).rows.length, 0);
  await assert.rejects(query("update public.inventory set name = 'bypass'"), /permission denied/);

  const bulkBox = { ...blankEntry(pantry.id, "container"), name: "Bulk box", quantity: "1 box" };
  const bulkChild = { ...blankEntry(bulkBox.id), name: "Batteries", quantity: "4 pieces" };
  const bulkSibling = { ...blankEntry(pantry.id), name: "Bulbs", quantity: "2 packs" };
  for (const entry of [bulkBox, bulkChild, bulkSibling]) await save(entry);
  const moving = [bulkBox, bulkChild, bulkSibling].map(entry => ({ id: entry.id, revision: 1 }));
  const bulk = (list, target) => query("select public.bulk_move_entries($1, $2)", [JSON.stringify(list), target]);
  await assert.rejects(bulk(moving, bulkBox.id), /outside all selected/);
  await assert.rejects(bulk(moving, bulkChild.id), /existing storage|outside all selected/);
  await assert.rejects(bulk([...moving.slice(0, 2), { id: bulkSibling.id, revision: 0 }], fridge.id), /selected record changed/);
  assert.equal((await snapshot()).entries.find(entry => entry.id === bulkBox.id).parent_id, pantry.id);
  await bulk(moving, fridge.id);
  const moved = (await snapshot()).entries;
  assert.equal(moved.find(entry => entry.id === bulkBox.id).parent_id, fridge.id);
  assert.equal(moved.find(entry => entry.id === bulkChild.id).parent_id, bulkBox.id);
  assert.equal(moved.find(entry => entry.id === bulkChild.id).quantity, "4 pieces");
  assert.equal(moved.find(entry => entry.id === bulkSibling.id).parent_id, fridge.id);

  await actor(outsider);
  assert.notEqual(household, otherHousehold);
  assert.equal(await value("select count(*) from public.inventory where id = $1", [gloves.id]), 0);
  assert.equal(await value("select count(*) from storage.objects where name = $1", [location]), 0);
  await assert.rejects(query("insert into storage.objects values ('household-photos', $1)", [[household, suitcase.id, crypto.randomUUID() + ".jpg"].join("/")]), /row-level security/);
  await assert.rejects(save({ ...blankEntry(fridge.id), name: "Cross-household write" }), /existing storage/);
  await assert.rejects(query("select public.delete_entry($1, 2, 2)", [suitcase.id]), /record changed/);
  await assert.rejects(bulk(moving, otherHousehold), /selected record changed/);
  await assert.rejects(query("select public.claim_daily_reminder($1, '2026-11-09', 'e', 'UTC', '09:00')", [owner]), /permission denied/);
  await assert.rejects(query("insert into public.push_preferences values ($1, 'e', '{}', 'UTC', '09:00')", [owner]), /row-level security/);

  await actor(owner);
  assert.equal((await snapshot()).entries.find(entry => entry.id === oats.id).flag, "Sell");
  const yogurt = { ...blankEntry(fridge.id), name: "Yogurt", food: { ...initialFood, date: "2026-11-12" } };
  await save(yogurt);
  await query("insert into public.push_preferences values ($1, 'test-endpoint', '{}', 'America/Chicago', '09:00')", [owner]);
  const claim = day => value("select public.claim_daily_reminder($1, $2, 'test-endpoint', 'America/Chicago', '09:00')", [owner, day]);
  await actor(null, "service_role");
  assert.equal(await claim("2026-11-08"), false);
  assert.equal(await claim("2026-11-09"), true);
  assert.equal(await claim("2026-11-09"), false);
  await actor(partner);
  await save({ ...yogurt, revision: 1, food: { ...yogurt.food, snooze: "2026-11-11" } });
  await actor(null, "service_role");
  assert.equal(await claim("2026-11-10"), false);
  await actor(partner);
  await save({ ...yogurt, revision: 2, food: { ...yogurt.food, status: "Used" } });
  await actor(null, "service_role");
  assert.equal(await claim("2026-11-11"), false);
  await actor(partner);
  await save({ ...yogurt, revision: 3, food: { ...yogurt.food, status: "Discarded" } });
  await actor(null, "service_role");
  assert.equal(await claim("2026-11-12"), false);
  await actor(partner);
  assert.deepEqual(await value("select public.delete_entry($1, 2, 2)", [suitcase.id]), [location]);
  assert.equal((await snapshot()).entries.some(entry => entry.id === gloves.id), false);
  assert.equal((await query("delete from storage.objects where name = $1 returning name", [location])).rows.length, 1);

  await actor(null, "anon");
  await assert.rejects(query("select public.household_snapshot()"), /permission denied/);
});
