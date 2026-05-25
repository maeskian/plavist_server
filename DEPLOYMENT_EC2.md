# EC2 production deployment — safe workflow

This guide matches your repo: **GitHub Actions** → **AWS EC2** → **Docker Compose**.

---

## Goal

| Branch | Role | Deploys to EC2? |
|--------|------|-----------------|
| `main` | **Production only** — merged when code is reviewed and CI passes | **Yes** |
| `develop` (or feature branches) | Day-to-day development and experiments | **No** |
| Pull requests → `main` | CI runs tests; **no deploy** | **No** |

You never push broken code straight to `main`. You work on a branch, open a PR, CI must pass, then merge. Only then does production update.

---

## Why the server went down before

The old deploy script ran:

```bash
docker compose down   # ← stops API immediately
docker compose up -d --build   # if build fails, nothing is running
```

So any failed build or bad commit took **server.plavist.com** offline.

The new flow (`scripts/deploy-ec2.sh`):

1. **Does not** run `docker compose down` first.
2. **`docker compose build`** while the old container still serves traffic.
3. **`docker compose up -d`** swaps to the new image only after a successful build.
4. **Health check** on `http://127.0.0.1:8001/`.
5. If health fails → **git rollback** to previous commit and redeploy.

---

## GitHub: protect `main`

In GitHub → **Settings → Branches → Add rule** for `main`:

1. **Require a pull request before merging** (no direct pushes).
2. **Require status checks to pass** — enable `Run Tests` (job name from `deploy.yml`).
3. **Require branches to be up to date** (optional but recommended).
4. **Do not allow bypassing** (including admins, if you want strict prod).

Workflow behavior (already in `.github/workflows/deploy.yml`):

| Event | Tests | Deploy |
|-------|-------|--------|
| PR to `main` | ✅ | ❌ |
| Push to `main` (after merge) | ✅ | ✅ only if tests pass |

---

## Recommended daily workflow

```text
feature/my-change  →  PR to main  →  CI green  →  merge  →  auto deploy EC2
```

1. `git checkout -b feature/my-change`
2. Code + test locally (`npm run dev`, `npm run test:ci`).
3. Push branch, open PR to `main`.
4. Fix until CI is green.
5. Merge PR → GitHub runs tests again, then deploy.

For risky changes, add a **`develop`** branch and point CI deploy **only** at `main` (already the case). Merge `develop` → `main` when ready for production.

---

## Razorpay: test vs live

| Environment | `NODE_ENV` | Keys in `.env` |
|-------------|------------|----------------|
| Local / your laptop | `development` | `rzp_test_...` |
| EC2 Docker (production) | `production` (set in Dockerfile) | `rzp_live_...` |

**Important**

- Live secrets live **only** on the EC2 host file `~/plavist_server/.env` — not in git.
- Local `plavist_sever/.env` uses **test** keys (see `.env.example`).
- At server startup, `assertRazorpayEnvironment()` **blocks** test keys when `NODE_ENV=production`.

### One-time EC2 Razorpay setup (SSH)

```bash
ssh ubuntu@<your-ec2-host>
cd ~/plavist_server
nano .env   # or vim
```

Set (from Razorpay Dashboard → **Live mode**):

```env
RAZORPAY_KEY_ID=rzp_live_xxxx
RAZORPAY_KEY_SECRET=xxxx
RAZORPAY_WEBHOOK_SECRET=whsec_xxxx
RAZORPAY_PLAN_RECRUITER_PRO=plan_xxxx   # live plan id
NODE_ENV=production
```

Restart without redeploying code:

```bash
docker compose up -d --build
```

Deploy workflow **does not overwrite** `.env` on the server — only pulls code and rebuilds containers.

---

## GitHub secrets (Actions)

| Secret | Purpose |
|--------|---------|
| `EC2_HOST` | EC2 public IP or DNS |
| `EC2_USER` | e.g. `ubuntu` |
| `EC2_SSH_KEY` | Private SSH key |
| `GCP_SERVICE_ACCOUNT_JSON` | Vertex key file on deploy |
| `MAIL_USERNAME`, `MAIL_PASSWORD`, `NOTIFY_EMAIL` | Failure emails |

Optional: set repository variable `HEALTH_CHECK_URL` if the public URL differs (workflow can curl after deploy).

---

## Manual smoke test after deploy

```bash
curl -s https://server.plavist.com/
# → Hello from plavist server

curl -s https://server.plavist.com/api/subscriptions/plans
```

In Razorpay Dashboard (Live): webhook URL  
`https://server.plavist.com/api/payments/webhook/razorpay`

---

## What still cannot be 100% guaranteed

- A **runtime bug** in merged code can still crash the new container (health check + rollback mitigates many cases).
- **Database migrations** need their own safe process (backup, run migration, then deploy).
- **Zero-downtime** with a single container is “minimal downtime” (seconds during `up -d`), not blue/green with two machines.

For stricter uptime later: second EC2 + load balancer, or move API to Render/Fly with health-checked rollouts.

---

## Fix 502 Bad Gateway (API down, nginx still up)

Nginx shows **502** when nothing is listening on port **8001** — almost always the Docker container **crashed on startup** after a bad `.env` + `docker compose up`.

### Recover now (SSH into EC2)

```bash
ssh ubuntu@<EC2_HOST>
cd ~/plavist_server

# 1) See why it crashed
docker compose ps
docker compose logs --tail=100 plavist-server
```

**Common cause:** local `.env` uses `rzp_test_*` but Docker sets `NODE_ENV=production` → server refuses to start.

**Fix `.env` on EC2** (live keys only — from Razorpay Dashboard **Live mode**):

```env
PORT=8001
RAZORPAY_KEY_ID=rzp_live_xxxx
RAZORPAY_KEY_SECRET=xxxx
# no quotes around webhook secret:
RAZORPAY_WEBHOOK_SECRET=whsec_xxxx
```

Then restart **with validation** (after you pull latest scripts):

```bash
bash scripts/restart-safe.sh
```

Or manually after fix:

```bash
node scripts/validate-env.mjs --docker   # must print OK
docker compose up -d
curl -s http://127.0.0.1:8001/
```

Browser: `https://server.plavist.com/` → should return `Hello from plavist server`.

### Never copy local `.env` to EC2

| File | Razorpay |
|------|----------|
| Laptop `plavist_sever/.env` | `rzp_test_*` |
| EC2 `~/plavist_server/.env` | `rzp_live_*` |

Use `.env.production.example` as a checklist for EC2 only.

### Safe env changes on EC2 (from now on)

```bash
cd ~/plavist_server
nano .env

# After .env change — pick one:
bash scripts/restart-safe.sh              # reload .env (recreates container)
bash scripts/restart-safe.sh --full       # stop completely, then start (brief downtime)
bash scripts/restart-safe.sh --full --build   # full stop + rebuild image
```

Do **not** run bare `docker compose up -d --build` after editing `.env` until validation passes.

**Note:** Logs may show `Could not load /app/.env` — that is normal. Docker injects vars from the host `~/plavist_server/.env` via `env_file`; the file is not copied into the image.

---

## Security

If live Razorpay keys were ever pasted in chat, logs, or committed files: **rotate them** in Razorpay Dashboard and update EC2 `.env` only.
