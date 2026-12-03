import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";

import { createShared } from "../src/core/doc";
import {
  addWidget,
  setOrder,
  resizeWidget,
  removeWidget,
  readWidget,
  setDraftField,
  getDraft,
  userDraftCount,
  commitDraft,
  discardDraft,
} from "../src/core/model";

const USER = "user-1";

test("addWidget creates a widget with sane defaults", () => {
  const s = createShared();
  const id = addWidget(s, "metric", USER);
  const view = readWidget(s.widgets.get(id)!);
  assert.equal(view.type, "metric");
  assert.equal(view.createdBy, USER);
  assert.equal(view.w, 3);
  assert.equal(view.h, 2);
  assert.equal(view.order, 1);
  assert.equal(view.title, "New metric");
});

test("order increments so new widgets append after existing ones", () => {
  const s = createShared();
  const a = addWidget(s, "metric", USER);
  const b = addWidget(s, "chart", USER);
  const c = addWidget(s, "note", USER);
  assert.equal(readWidget(s.widgets.get(a)!).order, 1);
  assert.equal(readWidget(s.widgets.get(b)!).order, 2);
  assert.equal(readWidget(s.widgets.get(c)!).order, 3);
});

test("each widget type has its own default size", () => {
  const s = createShared();
  const sizeOf = (t: Parameters<typeof addWidget>[1]) => {
    const v = readWidget(s.widgets.get(addWidget(s, t, USER))!);
    return `${v.w}x${v.h}`;
  };
  assert.equal(sizeOf("metric"), "3x2");
  assert.equal(sizeOf("chart"), "4x4");
  assert.equal(sizeOf("table"), "4x4");
  assert.equal(sizeOf("note"), "3x3");
  assert.equal(sizeOf("status"), "3x2");
});

test("setOrder updates a widget's order", () => {
  const s = createShared();
  const id = addWidget(s, "metric", USER);
  setOrder(s, id, 42, USER);
  assert.equal(readWidget(s.widgets.get(id)!).order, 42);
});

test("resizeWidget clamps to the allowed bounds and rounds", () => {
  const s = createShared();
  const id = addWidget(s, "chart", USER);
  resizeWidget(s, id, 999, 999, USER);
  let v = readWidget(s.widgets.get(id)!);
  assert.equal(v.w, 16);
  assert.equal(v.h, 12);
  resizeWidget(s, id, 1, 1, USER);
  v = readWidget(s.widgets.get(id)!);
  assert.equal(v.w, 2);
  assert.equal(v.h, 2);
  resizeWidget(s, id, 4.6, 3.4, USER);
  v = readWidget(s.widgets.get(id)!);
  assert.equal(v.w, 5);
  assert.equal(v.h, 3);
});

test("removeWidget deletes the widget and its drafts", () => {
  const s = createShared();
  const id = addWidget(s, "metric", USER);
  setDraftField(s, USER, id, "title", "WIP");
  assert.equal(userDraftCount(s, USER), 1);
  removeWidget(s, id, USER);
  assert.equal(s.widgets.has(id), false);
  assert.equal(userDraftCount(s, USER), 0);
});

test("readWidget derives an order for legacy x/y widgets", () => {
  const s = createShared();
  s.doc.transact(() => {
    const w = new Y.Map<unknown>();
    w.set("id", "w_legacy");
    w.set("type", "metric");
    w.set("w", 3);
    w.set("h", 2);
    w.set("x", 2);
    w.set("y", 1);
    w.set("title", "Legacy");
    w.set("createdBy", USER);
    s.widgets.set("w_legacy", w);
  }, USER);
  // order = y*100 + x = 1*100 + 2
  assert.equal(readWidget(s.widgets.get("w_legacy")!).order, 102);
});

test("drafts stage edits and commit folds them into config/title", () => {
  const s = createShared();
  const id = addWidget(s, "metric", USER);
  setDraftField(s, USER, id, "title", "Live metric");
  setDraftField(s, USER, id, "value", "1,284");
  const draft = getDraft(s, USER, id)!;
  assert.equal(draft.title, "Live metric");
  assert.equal(draft.value, "1,284");

  commitDraft(s, USER, id);
  const v = readWidget(s.widgets.get(id)!);
  assert.equal(v.title, "Live metric");
  assert.equal(v.config.value, "1,284");
  assert.equal(getDraft(s, USER, id), null); // draft cleared after commit
});

test("discardDraft drops staged edits without touching the widget", () => {
  const s = createShared();
  const id = addWidget(s, "metric", USER);
  setDraftField(s, USER, id, "title", "Nope");
  discardDraft(s, USER, id);
  assert.equal(getDraft(s, USER, id), null);
  assert.equal(readWidget(s.widgets.get(id)!).title, "New metric");
});

test("draft counts are tracked per user", () => {
  const s = createShared();
  const id = addWidget(s, "metric", USER);
  const other = "user-2";
  setDraftField(s, USER, id, "title", "Mine");
  setDraftField(s, other, id, "title", "Theirs");
  assert.equal(userDraftCount(s, USER), 1);
  assert.equal(userDraftCount(s, other), 1);
});

// Simulate two fresh clients seeding the shared room before either has synced.
function merge(a: ReturnType<typeof createShared>, b: ReturnType<typeof createShared>): void {
  Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc));
  Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
}

test("concurrent seeds with a shared id converge to one widget", () => {
  const a = createShared();
  const b = createShared();
  // Both clients add "the same" seed widget independently.
  addWidget(a, "metric", "client-a", "seed-transactions");
  addWidget(b, "metric", "client-b", "seed-transactions");
  merge(a, b);
  assert.equal(a.widgets.size, 1);
  assert.equal(b.widgets.size, 1);
});

test("concurrent seeds with random ids would duplicate (why stable ids matter)", () => {
  const a = createShared();
  const b = createShared();
  addWidget(a, "metric", "client-a"); // random id
  addWidget(b, "metric", "client-b"); // different random id
  merge(a, b);
  assert.equal(a.widgets.size, 2); // the bug the stable ids avoid
});
