import "./styles.css";
import { Awareness } from "y-protocols/awareness";

import { createShared, type WidgetType, type WorkflowStep } from "./core/doc";
import { resolveIdentity, workspaceId, accountIdentity } from "./core/identity";
import { api } from "./core/api";
import { openAuthModal } from "./ui/auth";
import { attachLocalStore } from "./core/persistence";
import { SyncProvider } from "./core/provider";
import { SessionController } from "./core/session";
import { ConflictWatcher } from "./core/conflicts";
import {
  addWidget,
  setOrder,
  resizeWidget,
  removeWidget,
  commitDraft,
  discardDraft,
  setDraftField,
  userDraftCount,
  pushLog,
} from "./core/model";
import { toast } from "./ui/dom";

import type { AppContext, UIState } from "./ui/context";
import { renderPalette } from "./ui/palette";
import { renderCanvas } from "./ui/canvas";
import { renderInspector } from "./ui/inspector";
import { renderTopbar, renderStatusbar, renderActivity, showResumeBanner } from "./ui/chrome";
import { trackCursor, renderPresence } from "./ui/presence";

async function boot(): Promise<void> {
  const workspace = workspaceId();
  const account = await api.me().then((r) => r.user).catch(() => null);
  const identity = account ? accountIdentity(account) : resolveIdentity();
  // What may this caller do here? The server is the real gate; this just lets
  // the UI reflect it (disable editing for viewers) ahead of the socket.
  const access = await api.workspace(workspace).catch(() => null);
  const role = access?.role ?? null;
  const readOnly = role === "viewer";
  const shared = createShared();

  // Wait for local state before deciding what to do — the whole point is that a
  // cold start with no network still knows where you were.
  const local = attachLocalStore(shared, workspace);
  await local.whenReady;

  const session = new SessionController(shared, identity);
  const snapshot = session.read();
  const arrivingElsewhere = session.isForeignSession();
  const hadUnsaved = userDraftCount(shared, identity.userId) > 0;

  const awareness = new Awareness(shared.doc);
  awareness.setLocalStateField("user", {
    name: identity.name,
    color: identity.color,
    deviceLabel: identity.deviceLabel,
    userId: identity.userId,
  });

  const proto = location.protocol === "https:" ? "wss" : "ws";
  const params = new URL(location.href).searchParams;
  // Dev: a separate sync port on the same hostname. Production: same origin.
  const host = __API_PORT__ ? `${location.hostname}:${__API_PORT__}` : location.host;
  const base = `${proto}://${host}/sync/${encodeURIComponent(workspace)}`;
  const query = new URLSearchParams();
  if (params.get("token")) query.set("token", params.get("token")!);
  if (params.get("invite")) query.set("invite", params.get("invite")!);
  const qs = query.toString();
  const provider = new SyncProvider(qs ? `${base}?${qs}` : base, shared.doc, awareness);
  const conflicts = new ConflictWatcher(shared, identity.userId);

  const ui: UIState = {
    selectedId: snapshot.selectedWidgetId,
    workflowStep: snapshot.workflowStep,
    inspectorTab: snapshot.inspectorTab === "data" ? "data" : "edit",
    composer: null,
    showActivity: false,
    draggingId: null,
  };

  const renderAll = (): void => {
    renderTopbar(app);
    renderPalette(app);
    renderCanvas(app);
    renderInspector(app);
    renderStatusbar(app);
    renderActivity(app);
    renderPresence(app);
  };

  // Viewers (and anyone the socket refuses) can look but not touch. Each mutating
  // action bails early through this; the server enforces the same rule so a
  // tampered client gains nothing.
  const denyIfReadOnly = (): boolean => {
    if (!readOnly) return false;
    toast("This workspace is view-only for you.");
    return true;
  };

  const copyToClipboard = (text: string, ok: string): void => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(ok), () => toast(text));
    } else {
      toast(text);
    }
  };

  // Share links carry a capability token, not the room name alone, so a room can
  // no longer be joined by guessing its id. The token is fetched fresh so it also
  // works the first time a just-created workspace is shared.
  const roomLink = (): string => `${location.origin}/?room=${encodeURIComponent(workspace)}`;
  const shareLink = async (which: "editToken" | "viewToken", ok: string): Promise<void> => {
    const fresh = await api.workspace(workspace).catch(() => null);
    const tok = fresh?.share?.[which];
    if (tok) {
      copyToClipboard(`${roomLink()}&invite=${encodeURIComponent(tok)}`, ok);
    } else if (which === "editToken") {
      // Public or ownerless rooms need no capability token to open.
      copyToClipboard(roomLink(), "Link copied");
    } else {
      toast("Only the workspace owner can create a view-only link.");
    }
  };

  const app: AppContext = {
    shared,
    identity,
    provider,
    session,
    conflicts,
    account,
    role,
    readOnly,
    ui,

    select(id) {
      ui.selectedId = id;
      session.patch({ selectedWidgetId: id });
      // On small screens, a user-driven selection raises the inspector sheet;
      // the initial render restores selection without opening it.
      document.body.classList.toggle("inspector-open", !!(id && shared.widgets.has(id)));
      renderCanvas(app);
      renderInspector(app);
    },
    setWorkflow(step: WorkflowStep) {
      ui.workflowStep = step;
      session.patch({ workflowStep: step });
      renderTopbar(app);
    },
    setInspectorTab(tab) {
      ui.inspectorTab = tab;
      session.patch({ inspectorTab: tab });
      renderInspector(app);
    },

    openComposer(type: WidgetType) {
      if (denyIfReadOnly()) return;
      ui.composer = { type, title: "" };
      session.patch({ composer: ui.composer });
      renderPalette(app);
    },
    updateComposer(part) {
      if (!ui.composer) return;
      ui.composer = { ...ui.composer, ...part };
      session.patch({ composer: ui.composer });
    },
    commitComposer() {
      if (!ui.composer || denyIfReadOnly()) return;
      const { type, title } = ui.composer;
      const id = addWidget(shared, type, identity.userId);
      if (title.trim()) {
        shared.doc.transact(() => shared.widgets.get(id)?.set("title", title.trim()), identity.userId);
      }
      ui.composer = null;
      session.patch({ composer: null });
      document.body.classList.remove("palette-open"); // close the mobile sheet
      app.select(id);
      renderPalette(app);
    },
    cancelComposer() {
      ui.composer = null;
      session.patch({ composer: null });
      document.body.classList.remove("palette-open"); // close the mobile sheet
      renderPalette(app);
    },

    editDraft(widgetId, field, value) {
      if (denyIfReadOnly()) return;
      setDraftField(shared, identity.userId, widgetId, field, value);
      conflicts.noteLocalEdit(widgetId, field === "title" ? "title" : "config");
      renderCanvas(app);
      renderStatusbar(app);
    },
    saveWidget(widgetId) {
      if (denyIfReadOnly()) return;
      commitDraft(shared, identity.userId, widgetId);
      renderCanvas(app);
      renderInspector(app);
      renderStatusbar(app);
    },
    discardWidget(widgetId) {
      if (denyIfReadOnly()) return;
      discardDraft(shared, identity.userId, widgetId);
      renderCanvas(app);
      renderInspector(app);
      renderStatusbar(app);
    },
    deleteWidget(widgetId) {
      if (denyIfReadOnly()) return;
      removeWidget(shared, widgetId, identity.userId);
      if (ui.selectedId === widgetId) ui.selectedId = null;
      renderCanvas(app);
      renderInspector(app);
    },
    setWidgetOrder(widgetId, order) {
      if (denyIfReadOnly()) return;
      setOrder(shared, widgetId, order, identity.userId);
    },
    resizeWidgetTo(widgetId, w, h) {
      if (denyIfReadOnly()) return;
      resizeWidget(shared, widgetId, w, h, identity.userId);
    },
    renameWorkspace(name) {
      if (denyIfReadOnly()) return;
      const clean = name.trim().slice(0, 80) || "Untitled dashboard";
      shared.doc.transact(() => shared.meta.set("name", clean), identity.userId);
    },
    copyShareLink() {
      void shareLink("editToken", "Edit link copied — share it to collaborate here");
    },
    copyViewLink() {
      void shareLink("viewToken", "View-only link copied");
    },

    toggleOffline() {
      if (provider.status === "offline") {
        provider.connect();
        pushLog(shared, { kind: "online", actor: identity.userId, message: `${identity.deviceLabel} is back online` });
      } else {
        provider.goOffline();
        pushLog(shared, { kind: "offline", actor: identity.userId, message: `${identity.deviceLabel} went offline — edits are kept locally` });
      }
      renderStatusbar(app);
    },
    toggleActivity() {
      ui.showActivity = !ui.showActivity;
      renderActivity(app);
      renderStatusbar(app);
    },

    openAuth() {
      openAuthModal();
    },
    signOut() {
      api.logout().catch(() => {}).then(() => location.reload());
    },

    renderAll,
  };

  wireObservers(app, awareness);
  trackCursor(app);
  wireMobileSheets(app);
  document.body.classList.toggle("read-only", readOnly);
  renderAll();
  requestAnimationFrame(() => document.body.classList.add("loaded"));
  if (new URL(location.href).searchParams.get("signin")) openAuthModal();

  // If the socket refuses access, say so once. When the link carried an invite
  // but the visitor is not signed in, the token can only bind to an account —
  // so offer sign-in rather than leaving them staring at "No access".
  let announcedDenied = false;
  provider.onStatus((status) => {
    if (status !== "denied" || announcedDenied) return;
    announcedDenied = true;
    if (params.get("invite") && !account) {
      toast("Sign in to open this shared workspace.");
      openAuthModal();
    } else {
      toast("You don't have access to this workspace.");
    }
  });

  // Persist scroll position so "UI position" is reconstructed exactly.
  document.getElementById("canvas-wrap")?.addEventListener("scroll", (e) => {
    const t = e.target as HTMLElement;
    session.patch({ scrollX: t.scrollLeft, scrollY: t.scrollTop });
  });

  // Re-pack the masonry when the available width changes.
  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => renderCanvas(app));
  });

  keyboardShortcuts(app);

  // Decide whether to offer a resume, or just take over the session silently.
  if (snapshot.updatedAt > 0 && (arrivingElsewhere || hadUnsaved)) {
    showResumeBanner(app, snapshot);
  } else {
    session.claim();
  }

  pushLog(shared, { kind: "join", actor: identity.userId, message: `${identity.name} joined on ${identity.deviceLabel}` });

  // Seed a starter dashboard the first time this workspace is ever opened.
  setTimeout(() => seedIfEmpty(app), 700);
}

// On small screens the palette and inspector collapse into bottom sheets. The
// floating Add button raises the palette; selecting a widget raises the
// inspector (handled in renderInspector); the backdrop dismisses whichever is up.
function wireMobileSheets(app: AppContext): void {
  const add = document.getElementById("m-add");
  const scrim = document.getElementById("m-scrim");
  add?.removeAttribute("hidden");
  scrim?.removeAttribute("hidden");

  add?.addEventListener("click", () => {
    if (app.readOnly) return;
    document.body.classList.remove("inspector-open");
    app.select(null);
    document.body.classList.toggle("palette-open");
  });

  scrim?.addEventListener("click", () => {
    if (app.ui.composer) app.cancelComposer();
    document.body.classList.remove("palette-open");
    if (app.ui.selectedId) app.select(null); // also drops inspector-open
    document.body.classList.remove("inspector-open");
  });
}

function wireObservers(app: AppContext, awareness: Awareness): void {
  const { shared, identity } = app;

  shared.widgets.observeDeep((events) => {
    renderCanvas(app);
    if (events.some((e) => e.transaction.origin !== identity.userId)) renderInspector(app);
  });
  shared.drafts.observeDeep((events) => {
    renderCanvas(app);
    renderStatusbar(app);
    if (events.some((e) => e.transaction.origin !== identity.userId)) renderInspector(app);
  });
  shared.log.observe(() => renderActivity(app));
  shared.meta.observe(() => renderTopbar(app));

  app.provider.onStatus(() => renderStatusbar(app));
  awareness.on("change", () => {
    renderPresence(app);
    renderTopbar(app);
  });
}

function keyboardShortcuts(app: AppContext): void {
  window.addEventListener("keydown", (e) => {
    const typing = (e.target as HTMLElement)?.closest("input,textarea,select");
    if (typing) {
      if (e.key === "Escape") (e.target as HTMLElement).blur();
      return;
    }
    if (e.key === "Escape") {
      if (app.ui.composer) app.cancelComposer();
      else app.select(null);
    }
    if ((e.key === "Delete" || e.key === "Backspace") && app.ui.selectedId) {
      app.deleteWidget(app.ui.selectedId);
    }
  });
}

function seedIfEmpty(app: AppContext): void {
  const { shared, identity } = app;
  // Only the default workspace shows the sample dashboard; workspaces people
  // create start empty.
  if (workspaceId() !== "main") return;
  if (shared.widgets.size > 0 || shared.meta.get("seeded")) return;
  shared.doc.transact(() => {
    shared.meta.set("name", "Payments — Live operations");
    shared.meta.set("seeded", true);
  }, identity.userId);

  const place = (id: string, patch: Record<string, unknown>, title: string): void => {
    const w = shared.widgets.get(id);
    if (!w) return;
    shared.doc.transact(() => {
      w.set("title", title);
      const cfg = { ...((w.get("config") as Record<string, unknown>) ?? {}), ...patch };
      w.set("config", cfg);
    }, identity.userId);
  };

  // Stable ids so a concurrent seed from another fresh client converges here
  // rather than creating a second copy of every card.
  const add = (type: Parameters<typeof addWidget>[1], id: string): string =>
    addWidget(shared, type, identity.userId, `seed-${id}`);
  place(add("metric", "transactions"), { value: "1,284", unit: "/min", trend: 4 }, "Transactions / min");
  place(add("metric", "failed"), { value: "37", unit: "", trend: -12 }, "Failed (last hour)");
  place(add("status", "gateway"), { state: "warn", label: "Gateway degraded" }, "Payment gateway");
  place(add("chart", "failure-rate"), { series: [9, 11, 8, 14, 10, 18, 22, 16], kind: "line" }, "Failure rate — 24h");
  place(add("note", "incident-notes"), {}, "Incident notes");
  app.renderAll();
}

// Route: the marketing landing lives at "/"; the app runs once a workspace is
// named (?room=). The landing is loaded on its own so its animation libraries
// never weigh down the dashboard.
if (new URL(location.href).searchParams.has("room")) {
  boot().catch((err) => {
    console.error("[continuum] failed to start:", err);
    document.body.append(
      Object.assign(document.createElement("pre"), {
        textContent: `Continuum failed to start: ${String(err)}`,
        style: "color:#fca5a5;padding:24px;font-family:monospace",
      }),
    );
  });
} else if (new URL(location.href).searchParams.get("view") === "signin") {
  import("./landing/signin")
    .then((m) => m.renderSignIn())
    .catch((err) => console.error("[continuum] sign-in failed:", err));
} else {
  import("./landing/landing")
    .then((m) => m.renderLanding())
    .catch((err) => console.error("[continuum] landing failed:", err));
}
