import { join, resolve } from "node:path";

// All backend configuration in one place, overridable by environment.
export const config = {
  port: Number(process.env.PORT ?? process.env.API_PORT ?? 8787),
  dbPath: process.env.DB_PATH ?? join(process.cwd(), ".data", "continuum.db"),
  // Optional shared secret for the sync socket; unset = open (local demos).
  syncToken: process.env.SYNC_TOKEN ?? "",
  // In dev we reflect the request origin; set CORS_ORIGIN to lock it down.
  corsOrigin: process.env.CORS_ORIGIN ?? true,
  sessionTtlMs: 1000 * 60 * 60 * 24 * 30, // 30 days
  cookieName: "continuum_sid",
  // Mark session cookies Secure behind HTTPS (set in production/Fly).
  cookieSecure: process.env.COOKIE_SECURE === "true",
  // When this directory exists, the server also serves this built frontend, so
  // one process answers the app, the API, and the sync socket on one origin.
  // Resolved to an absolute path (@fastify/static requires one).
  serveDir: resolve(process.env.SERVE_DIR ?? join(process.cwd(), "dist")),
  // Snapshot a workspace's update log once it grows past this many rows.
  compactEvery: 200,
  version: "0.1.0",
} as const;
