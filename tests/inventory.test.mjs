import test from "node:test";
import assert from "node:assert/strict";
import { blankEntry, dateOffset, demoEntries, descendants, foodGroup, initialFood, localClock, paths, reminderDue, searchEntries, validateEntry } from "../lib/inventory.ts";
import { deliveryDay, parseSubscription, validTimeZone } from "../lib/push.ts";

const today = "2026-11-09";

test("search finds unregistered contents and renders a path from current parents", () => {
  const entries = demoEntries(today);
  const [suitcase] = searchEntries(entries, "ski goggles");
  const [gloves] = searchEntries(entries, "black waterproof");
  const pantry = entries.find(entry => entry.name === "Pantry");
  assert.equal(suitcase.name, "Blue Suitcase");
  assert.deepEqual(paths(entries)(gloves.id).map(entry => entry.name), ["Master Bedroom", "Wardrobe", "Top Rack", "Blue Suitcase", "Winter Clothes", "Gloves"]);
  suitcase.parent_id = pantry.id;
  assert.deepEqual(paths(entries)(gloves.id).map(entry => entry.name), ["Pantry", "Blue Suitcase", "Winter Clothes", "Gloves"]);
  assert.equal(descendants(entries, suitcase.id).size, 3);
});

test("storage accepts direct items and nested spaces, and rejects cycles and item parents", () => {
  const entries = demoEntries(today);
  const pantry = entries.find(entry => entry.name === "Pantry");
  const oats = entries.find(entry => entry.name === "Rolled Oats");
  const suitcase = entries.find(entry => entry.name === "Blue Suitcase");
  const bag = entries.find(entry => entry.name === "Winter Clothes");
  assert.doesNotThrow(() => validateEntry(entries, { ...blankEntry(pantry.id), name: "Spoons" }));
  assert.doesNotThrow(() => validateEntry(entries, { ...blankEntry(pantry.id, "space"), name: "Annex" }));
  assert.throws(() => validateEntry(entries, { ...oats, parent_id: null }), /Choose a storage/);
  assert.throws(() => validateEntry(entries, { ...bag, parent_id: oats.id }), /existing storage/);
  assert.throws(() => validateEntry(entries, { ...suitcase, parent_id: suitcase.id }), /outside/);
  assert.throws(() => validateEntry(entries, { ...suitcase, parent_id: bag.id }), /outside/);
  assert.throws(() => validateEntry(entries, { ...suitcase, kind: "item" }), /contents/);
});

test("food categories and reminders respect lead time, snoozing, and completed statuses", () => {
  const food = { ...initialFood, date: today };
  assert.equal(foodGroup({ ...food, date: "2026-11-08" }, today), "Overdue");
  assert.equal(foodGroup(food, today), "Due today");
  assert.equal(foodGroup({ ...food, date: "2026-11-10" }, today), "Upcoming");
  assert.equal(foodGroup({ ...food, date: "" }, today), "No date");
  assert.equal(foodGroup({ ...food, status: "Used" }, today), "Finished");
  assert.equal(reminderDue({ ...food, date: "2026-11-12" }, today), true);
  assert.equal(reminderDue({ ...food, date: "2026-11-13" }, today), false);
  assert.equal(reminderDue({ ...food, snooze: "2026-11-10" }, today), false);
  assert.equal(reminderDue({ ...food, snooze: today }, today), true);
  assert.equal(reminderDue({ ...food, remind: false }, today), false);
  assert.equal(reminderDue({ ...food, status: "Used" }, today), false);
  assert.equal(reminderDue({ ...food, status: "Discarded" }, today), false);
});

test("scheduler uses the local day through spring-forward and fall-back", () => {
  const zone = "America/Chicago";
  assert.deepEqual(localClock(new Date("2026-03-08T05:59:00Z"), zone), { day: "2026-03-07", time: "23:59" });
  assert.equal(deliveryDay(new Date("2026-03-08T07:59:00Z"), zone, "02:30"), null);
  assert.equal(deliveryDay(new Date("2026-03-08T08:00:00Z"), zone, "02:30"), "2026-03-08");
  assert.equal(deliveryDay(new Date("2026-11-01T06:30:00Z"), zone, "01:30"), "2026-11-01");
  assert.equal(deliveryDay(new Date("2026-11-01T07:30:00Z"), zone, "01:30"), "2026-11-01");
  assert.equal(dateOffset("2026-03-08", 1), "2026-03-09");
  assert.equal(dateOffset("2028-02-28", 1), "2028-02-29");
  assert.equal(validTimeZone("Asia/Kolkata"), true);
  assert.equal(validTimeZone("Somewhere/Invalid"), false);
});

test("push subscriptions permit known HTTPS push providers only", () => {
  const keys = { p256dh: "A".repeat(87), auth: "B".repeat(22) };
  assert.ok(parseSubscription({ endpoint: "https://web.push.apple.com/Q", keys }));
  assert.ok(parseSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/example", keys }));
  for (const endpoint of ["http://web.push.apple.com/x", "https://web.push.apple.com.evil.test/x", "https://127.0.0.1/x", "https://web.push.apple.com@evil.test/x"]) {
    assert.equal(parseSubscription({ endpoint, keys }), null);
  }
});
