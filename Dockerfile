# syntax=docker/dockerfile:1
# =============================================================================
# inventory-mcp — self-host HTTP-transport image (Phase 18, D-06)
# =============================================================================
# A multi-stage Node 22 (alpine) image that builds and runs the Streamable HTTP
# transport (dist/http.js). It is OPTIONAL packaging: stdio (zero infra) remains
# the default path — this image is for sharing one MCP server across devices on a
# LAN/droplet.
#
# INVENTORY_API_URL is REQUIRED at run time and is deliberately NOT baked into the
# image (D-03 fail-fast still applies inside the container — the process exits 1
# if it is unset). Supply it at run/compose time only; never a hosted default.
#
#   Build:  docker build -t inventory-mcp .
#   Run:    docker run -e INVENTORY_API_URL=http://host.docker.internal:8088 \
#                      -p 3100:3100 inventory-mcp
#
# The HTTP transport takes the inv_ bearer per request, so no token is baked in.
# =============================================================================

# --- Stage 1: build dist/ from source ----------------------------------------
FROM node:22-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# --- Stage 2: lean runtime (no dev deps, no source) --------------------------
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json

EXPOSE 3100
CMD ["node", "dist/http.js"]
