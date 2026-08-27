# Contributing to Plavist Server

## Code of conduct

See [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## Branch naming

```
feat/<short-kebab-description>
fix/<short-kebab-description>
docs/<short-kebab-description>
chore/<short-kebab-description>
refactor/<short-kebab-description>
```

Branch from `main`. Keep PRs small and reviewable.

## Local development

```bash
cp env.example .env
# WAITLIST_ACTIVE=false for unrestricted local auth
npm install
npm run dev
```

MongoDB + Redis must be reachable. Do not commit real credentials.

## Commits

```
feat: restore waitlist platform config
fix: allow login during waitlist mode
docs: document WAITLIST_ACTIVE
```

## Pull requests

1. Fork → feature branch → PR into `whoshriyansh/plavist_server:main`
2. Fill the PR template; link issues (`Closes #…`)
3. Ensure `npm run test:ci` passes
4. Secret scan / CI must be green
5. Maintainers squash-merge

### Do not include

- `.env`, `.env.ec2`
- GCP/AWS key JSON files
- Production hostnames with embedded credentials
- Unrelated refactors

## Issues

Use bug / feature templates. Redact secrets from logs. Comment to claim work.

## Security

Private reports only — [SECURITY.md](./SECURITY.md).
