# syntax=docker/dockerfile:1
# A single image that builds the frontend and runs the one server process which
# serves the app, the REST API, and the Yjs sync socket on one port.
FROM node:24-slim

WORKDIR /app

# Install dependencies first so Docker caches this layer across code changes.
# NODE_ENV is still unset here, so devDependencies (vite, tsc, tsx) are included
# for the build and for running the TypeScript server.
COPY package.json package-lock.json ./
RUN npm ci

# Build the production frontend bundle into dist/.
COPY . .
RUN npm run build

# Runtime configuration. The SQLite database lives on a mounted volume so it
# survives restarts and redeploys (see fly.toml).
ENV NODE_ENV=production
ENV PORT=8080
ENV DB_PATH=/data/continuum.db
ENV COOKIE_SECURE=true

EXPOSE 8080
CMD ["npm", "start"]
