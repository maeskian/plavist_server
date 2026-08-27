# Plavist Server

Express API for **Plavist** — open-source AI hiring backend (interviews, applications, jobs, waitlist, payments).

[![Node.js](https://img.shields.io/badge/Node.js-20+-green?logo=node.js)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

> Pair with [`plavist_client`](https://github.com/whoshriyansh/plavist_client).

## Why Plavist

Resume filters and ATS tricks don’t scale fair hiring. Plavist turns interviews into structured outcomes: plans for candidates, consistent signal for recruiters. This repo is the open API; the managed cloud funds ops and contributor bounties.

## Tech stack

- Node.js (ESM) + Express 5
- MongoDB (Mongoose) + Redis (BullMQ)
- AWS S3/SES, Razorpay, GCP Vertex AI (optional for full features)

## Prerequisites

- Node.js 20+
- MongoDB
- Redis
- (Optional) AWS, Razorpay, GCP credentials for production-parity features

## Local setup

```bash
git clone https://github.com/whoshriyansh/plavist_server.git
cd plavist_server
cp env.example .env
npm install
npm run dev
```

API defaults to [http://localhost:8001](http://localhost:8001).

### Docker (API + Redis)

```bash
docker compose up --build
```

See `docker-compose.yml` and `Dockerfile`.

### Environment

Copy `env.example` → `.env`. Critical keys:

| Variable | Notes |
| --- | --- |
| `MONGODB_URI` | Required |
| `JWT_SECRET` | Required — strong random string |
| `FRONTEND_URL` | CORS / links (e.g. `http://localhost:3000`) |
| `REDIS_HOST` / `REDIS_PORT` | Queue workers |
| `WAITLIST_ACTIVE` | Soft launch. **`true` for cloud**; set **`false` locally** so registration works |
| AWS / Razorpay / GCP | Optional locally; required for those features |

**Never commit `.env`, `.env.ec2`, or `*-key.json` service accounts.**

GCP credentials belong in `gcp/` locally (gitignored) or GitHub Actions secrets for deploy.

## Scripts

```bash
npm run dev       # nodemon
npm start         # production entry
npm run test:ci   # syntax smoke checks used in CI
```

## Soft launch / waitlist

When waitlist mode is on (`WAITLIST_ACTIVE=true` or DB config `waitlist_active`, default **true** if unset):

- `POST /auth/register` returns 403
- Public waitlist lives under `/waitlist/*`
- Existing users can still log in (super-admin always)

Turn off for local development:

```env
WAITLIST_ACTIVE=false
```

Seed early-access price / cal URL via super-admin waitlist config endpoints or Mongo `configs` collection (`early_access_price` in paise, `cal_booking_url`).

## Project map

```
src/
├── modules/          # feature routers + controllers
├── models/           # mongoose schemas
├── services/         # AI, mail, payments, processors
├── middlewares/      # auth, roles, gates
└── routes/index.js   # mounts all modules
Server.js             # process entry
```

## Contributing

See **[CONTRIBUTING.md](./CONTRIBUTING.md)** — branch naming, PR flow, issue triage.

## Security

See **[SECURITY.md](./SECURITY.md)**. Report vulnerabilities privately.

## License

[MIT](./LICENSE)

## Cloud

Production API powers [plavist.com](https://plavist.com). Early access: `/early-access` on the client.
