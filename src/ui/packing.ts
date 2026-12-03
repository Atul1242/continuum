import type { WidgetView } from "../core/model";

// Pure masonry geometry — no DOM. The dashboard surface flows widgets into a
// responsive number of columns by their order, first-fit, never overlapping.
// Keeping this separate from canvas.ts means the packing can be reasoned about
// and unit-tested on its own.

export const CELL_W = 92;
export const CELL_H = 62;
export const GAP = 18;
export const PAD = 20;
export const MIN_W = 2;
export const MAX_W = 12;
export const MIN_H = 2;
export const MAX_H = 10;

export interface Cell {
  x: number;
  y: number;
}

/** How many columns fit in a surface of the given pixel width. */
export function columnsForWidth(width: number): number {
  return Math.max(1, Math.floor((width - PAD * 2) / CELL_W));
}

// First-fit packing of ordered widgets into `columns`; returns a cell position
// per widget and the total row count. A widget wider than the grid is clamped to
// the column count so it always lands somewhere.
export function pack(views: WidgetView[], columns: number): { pos: Map<string, Cell>; rows: number } {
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
