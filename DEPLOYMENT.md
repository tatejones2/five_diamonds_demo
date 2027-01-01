# Deployment

**No production deployment yet**, only the preview below. DNS, production hosting and the payment provider all need explicit owner
approval (spec §20.8). This guide describes a portable container deployment. DigitalOcean is the leading
candidate, but nothing here depends on it.

## Preview on GitHub Pages

`.github/workflows/pages.yml` publishes a read-only preview at https://tatejones2.github.io/five_diamonds_demo/ on every
merge to `main`. Work on another branch with `npm start`, then open a pull request and merge it to publish. GitHub Pages can't run the API or database, so the workflow loads the starting data (`db:seed`), saves the
public API answers as files (`static-data`) and builds the site to read those.

- Works: every public page, tournament search and filters. Doesn't: sign-in, Admin, registration, the contact form.
- Not included, because it exists only in the local database: text edited in Admin.
- The Staff page comes from the repository secret `STAFF_JSON`, which keeps phone numbers and emails out of Git. After changing staff
  in the local Admin, run `curl -sf http://localhost:4000/api/content/staff | gh secret set STAFF_JSON`, then run the workflow again.
- The homepage photos are the files in `demo-photos`, not the ones in Admin. The repository is public, so add only photos that are fine for anyone to see.
- Dates and statuses are as of the last deploy. Re-run the workflow in the Actions tab to refresh.
- One-time setup: Settings → Pages → Source "GitHub Actions".

## Components

| Component | Image / service | Notes |
|---|---|---|
| API | `Dockerfile` target `api` (Node 22, non-root, healthcheck `/api/health`) | Stateless. Run 2+ instances for availability. Includes the email outbox worker. |
| Web + proxy | `Dockerfile` target `web` (Caddy) | Serves the SPA, proxies `/api` and `/sitemap.xml`, sets CSP/HSTS, 301 legacy redirects, automatic TLS. |
| Database | **Managed PostgreSQL 16** | Daily automated backups + point-in-time recovery. Not a container in production. |
| Mail | SMTP provider (TBD) | `MAIL_DRIVER=smtp`, `SMTP_URL`. Set up SPF/DKIM/DMARC on the sending domain. |
| Object storage | S3-compatible (e.g. DO Spaces) | **Needed for homepage photos**, see below. Roster imports are never stored. |

### Hosting candidates

- **A. DigitalOcean:** App Platform (2 API containers + 1 web) or 2 Droplets behind a load balancer,
  Managed PostgreSQL (with standby for HA), Spaces. A 1 GB droplet is **not** assumed to be enough. Size from load-test results.
- **B. Any container host** (Render, Fly.io, AWS ECS/Lightsail, Azure Container Apps): same images, managed Postgres.

## Environment (production)

Copy `.env.example` into the host's secret manager. The API **refuses to start** in production if:
`PAYMENT_PROVIDER=simulated`, `MAIL_DRIVER=dev-mailbox`, `APP_ORIGIN` isn't `https://`, `STORAGE_DRIVER=local`,
or `EMAIL_VERIFICATION_REQUIRED` isn't `true` (it's off in development, see ADR-020).
Also set `STAFF_MFA_REQUIRED=true` and a 32+ character random `AUTH_SECRET` (`openssl rand -base64 32`).
Dev-only routes (`/api/dev/*`) are not registered in production.

### Homepage photo storage: to do before launch

Hosts such as Render erase local files on every deploy, so photos need cloud storage.

1. Choose an S3-compatible provider (Amazon S3, Cloudflare R2, DO Spaces) and create one private bucket. The API serves the photos.
2. Write the `s3` driver in `apps/api/src/adapters/storage.ts` (put, get, delete by prefix). Until then, uploads are refused in production.
3. Set `STORAGE_DRIVER=s3` and the `S3_*` values in the host's secret manager.
4. Upload the real photos in Admin. Local ones don't move by themselves.
5. Turn on versioning or backups for the bucket: database backups don't include photos.

## Release procedure

```bash
docker build --target api -t registry/fd-api:$SHA .
docker build --target web -t registry/fd-web:$SHA --build-arg VITE_PRELAUNCH=false .
# 1. Back up / snapshot the database
# 2. Run migrations once (forward-only, reviewed SQL in apps/api/drizzle/)
docker run --rm --env-file .env.production registry/fd-api:$SHA node dist/migrate.js
# 3. Roll API instances (healthcheck gates traffic), then web
```

**Rollback:** redeploy the previous image tags. Migrations are additive by policy. If a migration has to
be reversed, restore from the pre-release snapshot. **Never run `db:seed` or `db:reset` against production**
(both refuse when `NODE_ENV=production`).

## Staging

A separate environment with its own database, secrets and domain (e.g. `staging.`), seeded with `DEMO` data
only. Run the E2E suite and the k6 load test (`infra/load/game-day.k6.js`) here before every launch.

## Pre-launch gates (spec §16 nonfunctional)

- [ ] Hosting selected and sized from **measured** load-test results (p95, error rate, CPU/memory)
- [ ] Managed DB backups enabled; **restore drill performed** and timed
- [ ] Error monitoring (e.g. Sentry; scrub PII) and uptime checks on `/api/health` and `/`
- [ ] TLS live; security headers verified (`curl -I`); `npm audit --omit=dev` clean
- [ ] Email deliverability test from the production sender (verification, reset, notice)
- [ ] All staff accounts have 2FA; `STAFF_MFA_REQUIRED=true`
- [ ] Privacy policy mentions the Facebook box on the homepage
- [ ] Legal pages approved and published (Privacy, Terms, Accessibility); COPPA/state-law review by counsel
- [ ] Redirect regression: every legacy URL returns 200 or a 301 (see CONTENT_INVENTORY.md)
- [ ] Rollback rehearsed
- [ ] DNS cutover approved in writing; keep the legacy site reachable until verified

## Local development

```bash
npm install
cp .env.example .env            # then set AUTH_SECRET
npm run db:up                   # Postgres on localhost:5442 (dev + test DBs)
npm run db:migrate && npm run db:seed
npm run dev                     # web http://localhost:5173, API :4000 (proxied)
```
