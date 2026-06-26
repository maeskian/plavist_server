# ── Stage 1: Dependencies ─────────────────────────────────────────────
FROM node:22-alpine AS deps

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

# ── Stage 2: Production Runner ───────────────────────────────────────
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

# Create non-root user
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 plavist

COPY --from=deps /app/node_modules ./node_modules
COPY . .

EXPOSE 8001

USER plavist

CMD ["node", "Server.js"]