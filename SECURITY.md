# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| `main` | ✅ |

## Reporting a vulnerability

Email **hello@plavist.com** — do **not** open a public issue.

Include impact, reproduction steps, and a safe PoC if available. We aim to acknowledge within 72 hours.

## Secrets

Never commit:

- `.env` / `.env.ec2`
- `*key.json` service accounts
- JWT secrets, Razorpay/AWS/GCP credentials

Rotate immediately if leaked, then notify maintainers.

## Deploy notes

Production deploy uses GitHub Secrets (`EC2_*`, `GCP_SERVICE_ACCOUNT_JSON`, mail notify). Contributors do not need these for local OSS development.

## Bounties

Validated high-impact reports may receive cloud-funded bounties when labeled `bounty`.
