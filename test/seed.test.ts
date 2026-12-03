import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";

import { seedDemoDoc } from "../server/seed";

test("seeds the five sample widgets into a fresh doc", () => {
  const doc = new Y.Doc();
  seedDemoDoc(doc);
  const widgets = doc.getMap("widgets");
  assert.equal(widgets.size, 5);
  assert.ok(widgets.has("seed-transactions"));
  assert.ok(widgets.has("seed-incident-notes"));
  assert.equal(doc.getMap("meta").get("seeded"), true);
});

test("is idempotent — seeding twice does not duplicate", () => {
  const doc = new Y.Doc();
  seedDemoDoc(doc);
  seedDemoDoc(doc);
  assert.equal(doc.getMap("widgets").size, 5);
});

test("two servers seeding the same fresh doc converge to five widgets", () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  seedDemoDoc(a);
  seedDemoDoc(b);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  assert.equal(a.getMap("widgets").size, 5);
  assert.equal(b.getMap("widgets").size, 5);
});

test("does not reseed a doc that already has widgets", () => {
  const doc = new Y.Doc();
  const widgets = doc.getMap<Y.Map<unknown>>("widgets");
  const existing = new Y.Map<unknown>();
  existing.set("id", "custom");
  widgets.set("custom", existing);
  seedDemoDoc(doc);
  assert.equal(widgets.size, 1); // left untouched
});
