import { test } from "node:test";
import assert from "node:assert/strict";

import { pack, columnsForWidth, PAD, CELL_W } from "../src/ui/packing";
import type { WidgetView } from "../src/core/model";

// Minimal widget views for layout tests — only the fields pack() reads matter.
function v(id: string, w: number, h: number, order: number): WidgetView {
  return { id, type: "metric", w, h, order, title: id, config: {}, createdBy: "u" };
}

// Rebuild the occupancy grid from a packing result and assert no cell is used
// twice. This is the core guarantee: cards never overlap.
function assertNoOverlap(views: WidgetView[], columns: number): void {
  const { pos } = pack(views, columns);
  const used = new Set<string>();
  for (const view of views) {
    const cell = pos.get(view.id)!;
    const w = Math.max(1, Math.min(view.w, columns));
    const h = Math.max(1, view.h);
    for (let r = cell.y; r < cell.y + h; r++) {
      for (let c = cell.x; c < cell.x + w; c++) {
        const key = `${r},${c}`;
        assert.ok(!used.has(key), `overlap at ${key} for ${view.id}`);
        used.add(key);
      }
    }
  }
}

test("places every widget and never overlaps", () => {
  const views = [v("a", 3, 2, 1), v("b", 3, 2, 2), v("c", 4, 4, 3), v("d", 2, 3, 4), v("e", 3, 2, 5)];
  const { pos } = pack(views, 6);
  for (const view of views) assert.ok(pos.has(view.id), `${view.id} was placed`);
  assertNoOverlap(views, 6);
});

test("first widget sits at the origin", () => {
  const { pos } = pack([v("a", 3, 2, 1), v("b", 3, 2, 2)], 6);
  assert.deepEqual(pos.get("a"), { x: 0, y: 0 });
});

test("two widgets that fit side by side share the top row", () => {
  // 6 columns, two width-3 widgets → columns 0–2 and 3–5, both at row 0.
  const { pos } = pack([v("a", 3, 2, 1), v("b", 3, 2, 2)], 6);
  assert.equal(pos.get("a")!.y, 0);
  assert.equal(pos.get("b")!.y, 0);
  assert.notEqual(pos.get("a")!.x, pos.get("b")!.x);
});

test("a widget wider than the grid is clamped and still placed", () => {
  const { pos, rows } = pack([v("wide", 99, 2, 1)], 4);
  assert.deepEqual(pos.get("wide"), { x: 0, y: 0 });
  assert.equal(rows, 2);
});

test("row count reflects the tallest stack", () => {
  // Three width-6 widgets in a 6-wide grid stack vertically: heights 2+2+4 = 8.
  const { rows } = pack([v("a", 6, 2, 1), v("b", 6, 2, 2), v("c", 6, 4, 3)], 6);
  assert.equal(rows, 8);
});

test("packing is deterministic for a fixed order", () => {
  const views = [v("a", 3, 2, 1), v("b", 4, 3, 2), v("c", 2, 2, 3)];
  const first = pack(views, 6).pos;
  const second = pack(views, 6).pos;
  for (const view of views) assert.deepEqual(first.get(view.id), second.get(view.id));
});

test("a denser row is reused before starting a new one", () => {
  // width-2 widgets in a 6-wide grid: three fit on row 0 before row 1 begins.
  const views = [v("a", 2, 2, 1), v("b", 2, 2, 2), v("c", 2, 2, 3), v("d", 2, 2, 4)];
  const { pos } = pack(views, 6);
  assert.equal(pos.get("a")!.y, 0);
  assert.equal(pos.get("b")!.y, 0);
  assert.equal(pos.get("c")!.y, 0);
  assert.equal(pos.get("d")!.y, 2); // next row, below a width-2 height-2 card
});

test("columnsForWidth accounts for padding", () => {
  assert.equal(columnsForWidth(PAD * 2 + CELL_W * 5), 5);
  assert.equal(columnsForWidth(PAD * 2 + CELL_W * 5 + CELL_W / 2), 5); // partial column ignored
  assert.equal(columnsForWidth(0), 1); // never fewer than one column
});
