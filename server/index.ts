import Fastify from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import fstatic from "@fastify/static";
import { existsSync } from "node:fs";

import { config } from "./config";
import "./db"; // open and migrate the database before anything queries it
import { registerApi } from "./api";
import { attachSync } from "./sync";

// One process serves everything on a single origin: the built frontend (in
// production), the REST API under /api, and the Yjs sync protocol under
// /sync/<workspace>. Same origin means session cookies and the sync socket need
// no cross-origin plumbing.

const app = Fastify({ logger: false, trustProxy: true });

await app.register(cors, { origin: config.corsOrigin, credentials: true });
await app.register(cookie);
registerApi(app);

// In production, serve the compiled single-page app and fall back to index.html
// for any client-side route. Skipped in dev, where Vite serves the frontend.
if (existsSync(config.serveDir)) {
  await app.register(fstatic, { root: config.serveDir });
  app.setNotFoundHandler((req, reply) => {
    if (req.method === "GET" && !req.url.startsWith("/api") && (req.headers.accept ?? "").includes("text/html")) {
      return reply.sendFile("index.html");
    }
    return reply.code(404).send({ error: "Not found" });
  });
}

// Share Fastify's underlying HTTP server with the WebSocket layer.
attachSync(app.server);

try {
  await app.listen({ port: config.port, host: "0.0.0.0" });
  console.log(`[continuum] API + sync listening on http://localhost:${config.port}`);
  console.log(`[continuum] database: ${config.dbPath}`);
} catch (err) {
  console.error("[continuum] failed to start:", err);
  process.exit(1);
}
