import * as Y from "yjs";

// The sample dashboard for the public demo room, seeded on the server so it is
// authoritative: every visitor syncs the same cards down from here, instead of
// each client seeding its own copy and racing. Ids are stable, so this is also
// idempotent — running it twice can never duplicate a card.

interface SeedWidget {
  id: string;
  type: string;
  w: number;
  h: number;
  title: string;
  config: Record<string, unknown>;
  note?: string;
}

const SEED: SeedWidget[] = [
  { id: "seed-transactions", type: "metric", w: 3, h: 2, title: "Transactions / min", config: { value: "1,284", unit: "/min", trend: 4 } },
  { id: "seed-failed", type: "metric", w: 3, h: 2, title: "Failed (last hour)", config: { value: "37", unit: "", trend: -12 } },
  { id: "seed-gateway", type: "status", w: 3, h: 2, title: "Payment gateway", config: { state: "warn", label: "Gateway degraded" } },
  { id: "seed-failure-rate", type: "chart", w: 4, h: 4, title: "Failure rate — 24h", config: { series: [9, 11, 8, 14, 10, 18, 22, 16], kind: "line" } },
  { id: "seed-incident-notes", type: "note", w: 3, h: 3, title: "Incident notes", config: {}, note: "Type here — this note merges live across every device." },
];

/** Seed the sample dashboard into a document if it has no widgets yet. */
export function seedDemoDoc(doc: Y.Doc): void {
  const widgets = doc.getMap("widgets");
  if (widgets.size > 0) return;
  const meta = doc.getMap("meta");
  doc.transact(() => {
    meta.set("name", "Payments — Live operations");
    meta.set("seeded", true);
    SEED.forEach((s, i) => {
      const w = new Y.Map<unknown>();
      w.set("id", s.id);
      w.set("type", s.type);
      w.set("w", s.w);
      w.set("h", s.h);
      w.set("order", i + 1);
      w.set("title", s.title);
      w.set("config", s.config);
      w.set("createdBy", "system");
      if (s.note) {
        const body = new Y.Text();
        body.insert(0, s.note);
        w.set("body", body);
      }
      widgets.set(s.id, w);
    });
  }, "system");
}
