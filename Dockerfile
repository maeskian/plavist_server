# ── Stage 1: install dependencies ──────────────────────────────────────────
# node:22 = Node 22 LTS. Use the same major version as your EC2 Node install.
FROM node:22-alpine AS deps

WORKDIR /app

# Copy only package files first (Docker layer cache: rebuild is fast if code changes but deps don't)
COPY package.json package-lock.json ./

# npm ci = clean install from lockfile (reproducible, good for CI/production)
# --omit=dev = skip nodemon etc.
RUN npm ci --omit=dev

# ── Stage 2: production image ──────────────────────────────────────────────
FROM node:22-alpine AS runner

WORKDIR /app

# NODE_ENV=production: Express and libraries may optimize behavior
ENV NODE_ENV=production

# Run as non-root user (security best practice on EC2)
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 plavist

# Copy node_modules from deps stage (no devDependencies)
COPY --from=deps /app/node_modules ./node_modules

# Copy application source ( .dockerignore keeps .env out )
COPY . .

# App listens on PORT from .env (you use 8001)
EXPOSE 8001

USER plavist

# Start the server (same as your manual: node Server.js)
CMD ["node", "Server.js"]