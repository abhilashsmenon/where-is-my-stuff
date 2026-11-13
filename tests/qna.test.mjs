import test from "node:test";
import assert from "node:assert/strict";
import { blankEntry, demoEntries, moveEntries, quantityOf } from "../lib/inventory.ts";
import { answerInventory } from "../lib/qna.ts";

test("questions find contents, full paths, quantities and manual flags", () => {
  const entries = demoEntries("2026-11-12");
  const pantry = entries.find(entry => entry.name === "Pantry");
  const battery = { ...blankEntry(pantry.id), name: "AA Batteries", quantity: "4 pieces", revision: 1 };
  entries.push(battery);
  assert.match(answerInventory(entries, "Where are the gloves?", "2026-11-12").text, /Blue Suitcase.*Winter Clothes.*Gloves/);
  assert.match(answerInventory(entries, "Where can I find ski goggles?", "2026-11-12").text, /Blue Suitcase/);
  assert.match(answerInventory(entries, "What’s inside the blue suitcase?", "2026-11-12").text, /Winter scarves/);
  assert.match(answerInventory(entries, "How many batteries do we have?", "2026-11-12").text, /4 pieces/);
  assert.equal(answerInventory(entries, "What is marked to donate?", "2026-11-12").entries[0].name, "Desk Lamp");
  assert.equal(answerInventory(entries, "Which food is due soon?", "2026-11-12").entries.length, 2);
  assert.equal(answerInventory(entries, "Where is the missing umbrella?", "2026-11-12").entries.length, 0);
  assert.equal(answerInventory(entries, "Please delete everything", "2026-11-12").entries.length, 0);
  assert.equal(quantityOf(entries.find(entry => entry.name === "Greek Yogurt")), "1 tub");
});

test("demo bulk moves preserve nested selections, metadata and atomic stale-edit checks", () => {
  const entries = demoEntries("2026-11-12");
  const suitcase = entries.find(entry => entry.name === "Blue Suitcase");
  const gloves = entries.find(entry => entry.name === "Gloves");
  const pantry = entries.find(entry => entry.name === "Pantry");
  const selection = [suitcase, gloves].map(entry => ({ id: entry.id, revision: entry.revision }));
  const moved = moveEntries(entries, selection, pantry.id);
  assert.equal(moved.find(entry => entry.id === gloves.id).parent_id, gloves.parent_id);
  assert.equal(moved.find(entry => entry.id === suitcase.id).description, suitcase.description);
  assert.match(answerInventory(moved, "Where are the gloves?", "2026-11-12").text, /Pantry → Blue Suitcase/);
  assert.throws(() => moveEntries(entries, selection, suitcase.id), /outside/);
  assert.throws(() => moveEntries(entries, [{ id: suitcase.id, revision: 0 }], pantry.id), /changed/);
  assert.notEqual(entries.find(entry => entry.id === suitcase.id).parent_id, pantry.id);
});
