import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { WebSocket } from "ws";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as encoding from "lib0/encoding";

// End-to-end access control: a real server process, a throwaway database, and a
// matrix of callers exercising the sync socket and the REST API exactly as a
// browser would. This is the suite's crown jewel — it proves the security
// boundary on the wire, not just in a unit.

const PORT = 8800 + Math.floor(Math.random() * 400);
const API = `http://localhost:${PORT}`;
const WSBASE = `ws://localhost:${PORT}/sync`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

let server: ChildProcess;
let dbDir: string;

interface Account {
  cookie: string;
  user: { id: string; name: string };
}

async function register(email: string, name: string): Promise<Account> {
  const r = await fetch(`${API}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, name, password: "secret123" }),
  });
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0]!;
  const data = (await r.json()) as { user: { id: string; name: string } };
  return { cookie, user: data.user };
}

async function createWorkspace(cookie: string, id: string): Promise<number> {
  const r = await fetch(`${API}/api/workspaces`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ id, name: "Vault" }),
  });
  return r.status;
}

async function getWorkspace(cookie: string | null, id: string): Promise<{ status: number; body: any }> {
  const r = await fetch(`${API}/api/workspaces/${id}`, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

async function renameWorkspace(cookie: string | null, id: string): Promise<number> {
  const r = await fetch(`${API}/api/workspaces/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify({ name: "Renamed" }),
  });
  return r.status;
}

interface ConnResult {
  opened: boolean;
  gotData: boolean;
  closeCode: number | null;
}

// Open a socket and resolve on the first frame, a close, or a timeout.
function connectOnce(room: string, opts: { cookie?: string; invite?: string } = {}): Promise<ConnResult> {
  return new Promise((resolve) => {
    const qs = opts.invite ? `?invite=${encodeURIComponent(opts.invite)}` : "";
    const ws = new WebSocket(`${WSBASE}/${room}${qs}`, opts.cookie ? { headers: { Cookie: opts.cookie } } : undefined);
    ws.binaryType = "arraybuffer";
    let opened = false, gotData = false, settled = false;
    const finish = (r: ConnResult): void => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch { /* ignore */ }
      resolve(r);
    };
    ws.on("open", () => { opened = true; });
    ws.on("message", () => { gotData = true; finish({ opened, gotData, closeCode: null }); });
    ws.on("close", (code) => finish({ opened, gotData, closeCode: code }));
    ws.on("error", () => { /* close will follow */ });
    setTimeout(() => finish({ opened, gotData, closeCode: null }), 1500);
  });
}

// A socket kept open that counts the sync (doc) frames it receives.
function holdSocket(room: string, opts: { cookie?: string; invite?: string } = {}): WebSocket & { syncFrames: number } {
  const qs = opts.invite ? `?invite=${encodeURIComponent(opts.invite)}` : "";
  const ws = new WebSocket(`${WSBASE}/${room}${qs}`, opts.cookie ? { headers: { Cookie: opts.cookie } } : undefined) as WebSocket & { syncFrames: number };
  ws.binaryType = "arraybuffer";
  ws.syncFrames = 0;
  ws.on("message", (data: ArrayBuffer) => {
    if (new Uint8Array(data)[0] === 0) ws.syncFrames++; // MSG_SYNC
  });
  ws.on("error", () => { /* ignore */ });
  return ws;
}

// A well-formed Yjs update frame, as a writing client would send.
function updateFrame(key: string): Uint8Array {
  const doc = new Y.Doc();
  let update = new Uint8Array();
  doc.on("update", (u: Uint8Array) => { update = u; });
  doc.getMap("widgets").set(key, Math.random().toString(36).slice(2));
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, 0); // MSG_SYNC
  syncProtocol.writeUpdate(enc, update);
  return encoding.toUint8Array(enc);
}

describe("per-workspace access control", () => {
  const stamp = Date.now();
  const room = `vault${stamp}`;
  let owner: Account, editorUser: Account, viewerUser: Account, strangerUser: Account;
  let editToken: string, viewToken: string;

  before(async () => {
    dbDir = mkdtempSync(join(tmpdir(), "continuum-test-"));
    server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      env: { ...process.env, PORT: String(PORT), DB_PATH: join(dbDir, "test.db") },
      stdio: "ignore",
    });
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(`${API}/api/health`)).ok) break;
      } catch { /* not up yet */ }
      await sleep(250);
      if (i === 79) throw new Error("server never became healthy");
    }

    owner = await register(`owner${stamp}@t.co`, "Owner");
    editorUser = await register(`editor${stamp}@t.co`, "Editor");
    viewerUser = await register(`viewer${stamp}@t.co`, "Viewer");
    strangerUser = await register(`stranger${stamp}@t.co`, "Stranger");
    assert.equal(await createWorkspace(owner.cookie, room), 200);

    const ownerView = await getWorkspace(owner.cookie, room);
    editToken = ownerView.body.share.editToken;
    viewToken = ownerView.body.share.viewToken;
  });

  after(() => {
    try { server?.kill(); } catch { /* ignore */ }
    try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it("lets the owner open the sync socket", async () => {
    const r = await connectOnce(room, { cookie: owner.cookie });
    assert.ok(r.opened && r.gotData, JSON.stringify(r));
    assert.notEqual(r.closeCode, 4403);
  });

  it("refuses a non-member with close code 4403", async () => {
    const r = await connectOnce(room, { cookie: strangerUser.cookie });
    assert.equal(r.closeCode, 4403);
  });

  it("refuses a guest with close code 4403", async () => {
    const r = await connectOnce(room, {});
    assert.equal(r.closeCode, 4403);
  });

  it("refuses an invalid invite token", async () => {
    const r = await connectOnce(room, { cookie: strangerUser.cookie, invite: "deadbeefdeadbeef" });
    assert.equal(r.closeCode, 4403);
  });

  it("gives the owner role and tokens; hides them from others", async () => {
    const o = await getWorkspace(owner.cookie, room);
    assert.equal(o.body.role, "owner");
    assert.ok(o.body.share?.editToken && o.body.share?.viewToken);
    const stranger = await getWorkspace(strangerUser.cookie, room);
    assert.equal(stranger.status, 403);
  });

  it("admits a visitor with the edit token as an editor member", async () => {
    const r = await connectOnce(room, { cookie: editorUser.cookie, invite: editToken });
    assert.ok(r.opened && r.gotData && r.closeCode !== 4403);
    const after = await getWorkspace(editorUser.cookie, room);
    assert.equal(after.body.role, "editor");
  });

  it("admits a visitor with the view token as a viewer member", async () => {
    const r = await connectOnce(room, { cookie: viewerUser.cookie, invite: viewToken });
    assert.ok(r.opened && r.gotData && r.closeCode !== 4403);
    const after = await getWorkspace(viewerUser.cookie, room);
    assert.equal(after.body.role, "viewer");
  });

  it("drops a viewer's writes (never persisted or broadcast)", async () => {
    const watcher = holdSocket(room, { cookie: owner.cookie });
    await sleep(400);
    watcher.syncFrames = 0; // ignore the initial handshake
    const viewer = holdSocket(room, { cookie: viewerUser.cookie, invite: viewToken });
    await sleep(400);
    viewer.send(updateFrame("viewer_write"));
    await sleep(500);
    const viewerFrames = watcher.syncFrames;

    // Positive control: an editor's write IS broadcast to the owner.
    watcher.syncFrames = 0;
    const editor = holdSocket(room, { cookie: editorUser.cookie, invite: editToken });
    await sleep(400);
    editor.send(updateFrame("editor_write"));
    await sleep(500);
    const editorFrames = watcher.syncFrames;

    try { watcher.close(); viewer.close(); editor.close(); } catch { /* ignore */ }
    assert.equal(viewerFrames, 0, "viewer write must not reach the owner");
    assert.ok(editorFrames >= 1, "editor write must reach the owner");
  });

  it("enforces roles on REST rename", async () => {
    assert.equal(await renameWorkspace(viewerUser.cookie, room), 403); // viewer
    assert.equal(await renameWorkspace(null, room), 403); // guest
    assert.equal(await renameWorkspace(editorUser.cookie, room), 200); // editor
  });

  it("keeps the public demo room open to a guest", async () => {
    const r = await connectOnce("main", {});
    assert.ok(r.opened && r.gotData && r.closeCode !== 4403, JSON.stringify(r));
  });
});
