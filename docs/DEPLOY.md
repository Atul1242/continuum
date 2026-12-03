# Deploying Continuum

Continuum runs as **one Node process** that serves the built frontend, the REST
API, and the Yjs sync socket on a single port and origin. That keeps session
cookies and the WebSocket trivially same-origin, and it only needs a host that
can run a long-lived Node server with WebSockets and a little persistent disk.

The repo ships a `Dockerfile` (so it runs on any container host) and a `fly.toml`
for [Fly.io](https://fly.io), whose free allowance covers a WebSocket server and
a persistent volume for the SQLite database.

## What the server expects

| Variable | Purpose | Set in |
|----------|---------|--------|
| `PORT` | Port to listen on | `fly.toml` / `Dockerfile` (`8080`) |
| `DB_PATH` | SQLite file path — point it at the mounted volume | `fly.toml` (`/data/continuum.db`) |
| `COOKIE_SECURE` | `true` marks session cookies `Secure` (required behind HTTPS) | `fly.toml` |
| `SERVE_DIR` | Frontend build dir to serve (defaults to `dist`) | defaults are fine |
| `SYNC_TOKEN` | Optional shared secret for the sync socket | `fly secrets set` (optional) |
| `CORS_ORIGIN` | Lock CORS to one origin (optional; same-origin needs none) | — |

## Deploy to Fly.io

Prerequisites: a Fly account and [`flyctl`](https://fly.io/docs/flyctl/install/)
installed, then `fly auth login`.

From the repo root:

```bash
# 1. Register the app and pick a region. --no-deploy because the volume must
#    exist first. flyctl may rename the app to a globally-unique name and update
#    fly.toml; keep its region in mind for the next step.
fly launch --no-deploy

# 2. Create the persistent volume the database lives on, in the SAME region.
fly volumes create continuum_data --region <your-region> --size 1

# 3. (Optional) require a shared secret on the sync socket.
fly secrets set SYNC_TOKEN=$(openssl rand -hex 16)

# 4. Build the image and deploy.
fly deploy

# 5. Open it.
fly open
```

That's it — the app is live at `https://<your-app>.fly.dev`.

### Notes

- **Persistence.** Accounts, workspaces, and documents live in SQLite on the
  `continuum_data` volume, so they survive restarts and redeploys. The volume
  and the app must be in the same region.
- **Cold starts.** `fly.toml` sets `min_machines_running = 0`, so an idle machine
  stops and the next visitor triggers a quick cold start. Set it to `1` to keep a
  machine always warm.
- **HTTPS.** `force_https = true` and `COOKIE_SECURE = true` go together — the
  cookie is only sent over the TLS connection Fly terminates for you.
- **Health check.** Fly polls `/api/health`; the deploy only goes live once it
  passes.

## Any other host (Docker)

The image is self-contained, so any container platform works:

```bash
docker build -t continuum .
docker run -p 8080:8080 \
  -e COOKIE_SECURE=false \
  -v "$(pwd)/data:/data" \
  continuum
# open http://localhost:8080
```

Use `COOKIE_SECURE=false` when serving over plain HTTP (e.g. local Docker);
set it back to `true` behind an HTTPS proxy. Mount a volume at `/data` to keep
the database.

## Building without Docker

```bash
npm ci
npm run build          # produces dist/
DB_PATH=./data/continuum.db PORT=8080 npm start
```

`npm start` runs the same server that serves `dist/`, the API, and the sync
socket together.
