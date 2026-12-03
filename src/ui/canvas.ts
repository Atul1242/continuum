import type { AppContext } from "./context";
import { readWidget, type WidgetView } from "../core/model";
import { renderWidgetBody } from "./widget";
import { typeIcon } from "./icons";
import { el } from "./dom";

// The dashboard surface is an auto-packing masonry grid (think Google Keep):
// widgets flow into a responsive number of columns by their order, never
// overlapping. Adding, deleting, resizing or reordering recomputes the packing
// and the cards glide to their new slots. Positions are derived, not stored —
// the document only keeps each widget's size and order.

export const CELL_W = 92;
export const CELL_H = 62;
export const GAP = 18;
const PAD = 20;
const MIN_W = 2;
const MAX_W = 12;
const MIN_H = 2;
const MAX_H = 10;

interface Cell {
  x: number;
  y: number;
}

const nodes = new Map<string, HTMLElement>();

function columnsFor(wrap: HTMLElement): number {
  return Math.max(1, Math.floor((wrap.clientWidth - PAD * 2) / CELL_W));
}

// First-fit packing of ordered widgets into `columns`; returns a cell position
// per widget and the total row count.
function pack(views: WidgetView[], columns: number): { pos: Map<string, Cell>; rows: number } {
  const occ: boolean[][] = [];
  const ensure = (r: number): void => {
    while (occ.length <= r) occ.push(new Array<boolean>(columns).fill(false));
  };
  const free = (x: number, y: number, w: number, h: number): boolean => {
    for (let r = y; r < y + h; r++) {
      ensure(r);
      for (let c = x; c < x + w; c++) if (occ[r]![c]) return false;
    }
    return true;
  };
  const fill = (x: number, y: number, w: number, h: number): void => {
    for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) occ[r]![c] = true;
  };

  const pos = new Map<string, Cell>();
  for (const v of views) {
    const w = Math.max(1, Math.min(v.w, columns));
    const h = Math.max(1, v.h);
    let done = false;
    for (let y = 0; !done; y++) {
      for (let x = 0; x <= columns - w; x++) {
        if (free(x, y, w, h)) {
          fill(x, y, w, h);
          pos.set(v.id, { x, y });
          done = true;
          break;
        }
      }
    }
  }
  return { pos, rows: occ.length };
}

function orderedViews(app: AppContext): WidgetView[] {
  return Array.from(app.shared.widgets.values()).map(readWidget).sort((a, b) => a.order - b.order);
}

function translate(node: HTMLElement, cell: Cell): void {
  node.style.transform = `translate(${PAD + cell.x * CELL_W}px, ${PAD + cell.y * CELL_H}px)`;
}

function sizeNode(node: HTMLElement, w: number, h: number): void {
  node.style.width = `${w * CELL_W - GAP}px`;
  node.style.height = `${h * CELL_H - GAP}px`;
}

export function renderCanvas(app: AppContext): void {
  const canvas = document.getElementById("canvas");
  const wrap = document.getElementById("canvas-wrap");
  if (!canvas || !wrap) return;
  if (app.ui.draggingId) return; // an interaction owns the layout right now

  const views = orderedViews(app);

  if (views.length === 0) {
    nodes.forEach((n) => n.remove());
    nodes.clear();
    canvas.style.height = "100%";
    if (!canvas.querySelector(".empty")) {
      canvas.append(
        el("div", { class: "empty" }, [
          el("div", { class: "empty-title" }, ["Nothing here yet"]),
          el("div", { class: "empty-sub" }, [
            "Add a widget from the left. Cards arrange themselves — and rearrange when you resize or reorder.",
          ]),
        ]),
      );
    }
    return;
  }
  canvas.querySelector(".empty")?.remove();

  const columns = columnsFor(wrap);
  const { pos, rows } = pack(views, columns);
  canvas.style.height = `${rows * CELL_H + PAD * 2}px`;

  const seen = new Set<string>();
  for (const v of views) {
    seen.add(v.id);
    const node = ensureNode(app, v);
    paintNode(app, node, v);
    sizeNode(node, Math.min(v.w, columns), v.h);
    translate(node, pos.get(v.id)!);
    if (node.style.opacity === "0") {
      requestAnimationFrame(() => {
        node.style.opacity = "1";
      });
    }
  }
  for (const [id, node] of nodes) {
    if (!seen.has(id)) {
      node.remove();
      nodes.delete(id);
    }
  }
}

function ensureNode(app: AppContext, view: WidgetView): HTMLElement {
  const existing = nodes.get(view.id);
  if (existing) return existing;

  const node = el("div", { class: "widget", "data-id": view.id });
  node.style.opacity = "0"; // new cards fade in once positioned
  const handle = el("div", { class: "resize", title: "Drag to resize" });
  node.append(handle);
  attachDrag(app, node);
  attachResize(app, node, handle);
  document.getElementById("canvas")?.append(node);
  nodes.set(view.id, node);
  return node;
}

function paintNode(app: AppContext, node: HTMLElement, view: WidgetView): void {
  const hasDraft = app.shared.drafts.has(`${app.identity.userId}::${view.id}`);
  const selected = app.ui.selectedId === view.id;
  node.className = `widget${selected ? " selected" : ""}${hasDraft ? " dirty" : ""}`;

  const head = el("div", { class: "widget-head" }, [
    el("div", { class: "widget-head-l" }, [typeIcon(view.type, 15), el("span", { class: "widget-title" }, [view.title])]),
    hasDraft ? el("span", { class: "badge" }, ["unsaved"]) : el("span", {}),
  ]);
  const body = el("div", { class: "widget-body" }, [renderWidgetBody(view, app.shared)]);
  const handle = node.querySelector(".resize") ?? el("div", { class: "resize", title: "Drag to resize" });
  node.replaceChildren(head, body, handle);
}

// ---- Drag to reorder -----------------------------------------------------

function attachDrag(app: AppContext, node: HTMLElement): void {
  node.addEventListener("pointerdown", (ev) => {
    const target = ev.target as HTMLElement;
    if (target.closest("input,textarea,button,select,.resize")) return;
    const id = node.dataset.id!;
    app.select(id);
    if (app.readOnly) return;

    const wrap = document.getElementById("canvas-wrap")!;
    const columns = columnsFor(wrap);
    let order = orderedViews(app);
    const dragging = order.find((v) => v.id === id);
    if (!dragging) return;

    const startRect = node.getBoundingClientRect();
    const grabX = ev.clientX - startRect.left;
    const grabY = ev.clientY - startRect.top;
    let moved = false;

    app.ui.draggingId = id;
    node.classList.add("dragging");
    node.style.transition = "none";
    try {
      node.setPointerCapture(ev.pointerId);
    } catch {
      /* best effort */
    }

    const onMove = (e: PointerEvent): void => {
      if (Math.abs(e.clientX - ev.clientX) + Math.abs(e.clientY - ev.clientY) > 3) moved = true;
      const canvasRect = document.getElementById("canvas")!.getBoundingClientRect();
      const px = e.clientX - canvasRect.left - grabX;
      const py = e.clientY - canvasRect.top - grabY;
      node.style.transform = `translate(${px}px, ${py}px) scale(1.03)`;

      // Where should the dragged card sit? Insert before the first other card
      // whose slot is past the pointer in reading order.
      const others = order.filter((v) => v.id !== id);
      const { pos } = pack(order, columns);
      const pr = (e.clientY - canvasRect.top - PAD) / CELL_H;
      const pc = (e.clientX - canvasRect.left - PAD) / CELL_W;
      let index = others.length;
      for (let i = 0; i < others.length; i++) {
        const c = pos.get(others[i]!.id)!;
        const cRow = c.y + others[i]!.h / 2;
        const cCol = c.x + others[i]!.w / 2;
        if (cRow > pr || (Math.abs(cRow - pr) < 1 && cCol > pc)) {
          index = i;
          break;
        }
      }
      const reordered = [...others];
      reordered.splice(index, 0, dragging);
      order = reordered;

      const layout = pack(order, columns);
      for (const v of order) {
        if (v.id === id) continue;
        const n = nodes.get(v.id);
        if (n) translate(n, layout.pos.get(v.id)!);
      }
    };

    const onUp = (): void => {
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerup", onUp);
      node.classList.remove("dragging");
      node.style.transition = "";
      app.ui.draggingId = null;
      if (moved) {
        // Commit the new order with evenly spaced values.
        order.forEach((v, i) => {
          if (v.order !== i + 1) app.setWidgetOrder(v.id, i + 1);
        });
      }
      renderCanvas(app);
    };

    node.addEventListener("pointermove", onMove);
    node.addEventListener("pointerup", onUp);
  });
}

// ---- Resize --------------------------------------------------------------

function attachResize(app: AppContext, node: HTMLElement, handle: HTMLElement): void {
  handle.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
    if (app.readOnly) return;
    const id = node.dataset.id!;
    app.select(id);

    const wrap = document.getElementById("canvas-wrap")!;
    const columns = columnsFor(wrap);
    const order = orderedViews(app);
    const me = order.find((v) => v.id === id);
    if (!me) return;

    const originX = ev.clientX;
    const originY = ev.clientY;
    let w = me.w;
    let h = me.h;

    app.ui.draggingId = id;
    try {
      handle.setPointerCapture(ev.pointerId);
    } catch {
      /* best effort */
    }

    const reflow = (): void => {
      const working = order.map((v) => (v.id === id ? { ...v, w, h } : v));
      const { pos } = pack(working, columns);
      for (const v of working) {
        const n = nodes.get(v.id);
        if (!n) continue;
        translate(n, pos.get(v.id)!);
        if (v.id !== id) sizeNode(n, Math.min(v.w, columns), v.h);
      }
    };

    const onMove = (e: PointerEvent): void => {
      const pxW = Math.max(CELL_W * MIN_W, me.w * CELL_W + (e.clientX - originX));
      const pxH = Math.max(CELL_H * MIN_H, me.h * CELL_H + (e.clientY - originY));
      node.style.width = `${pxW - GAP}px`;
      node.style.height = `${pxH - GAP}px`;
      const nw = Math.max(MIN_W, Math.min(MAX_W, columns, Math.round(pxW / CELL_W)));
      const nh = Math.max(MIN_H, Math.min(MAX_H, Math.round(pxH / CELL_H)));
      if (nw !== w || nh !== h) {
        w = nw;
        h = nh;
        reflow();
      }
    };

    const onUp = (): void => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      app.ui.draggingId = null;
      app.resizeWidgetTo(id, w, h);
      renderCanvas(app);
    };

    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
  });
}
