import { defineConfig } from "vite";

// In development the API/sync server runs as a separate process on its own port,
// so the browser must be told that port to reach it. In a production build the
// same server serves this bundle, so the client talks to its own origin and the
// port is left empty (see src/core/api.ts and src/main.ts).
export default defineConfig(({ command }) => ({
  server: {
    host: true, // listen on the LAN so a second physical device can connect
    port: 5173,
  },
  define: {
    __API_PORT__: JSON.stringify(
      command === "serve" ? (process.env.PORT ?? process.env.API_PORT ?? "8787") : "",
    ),
  },
}));
