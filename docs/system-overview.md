# System overview

> **Living document.** This describes the target architecture. Most of it doesn't exist yet — each piece is built at a specific milestone and this document is updated as things become real.

## Target architecture

```
Local machine (React + NestJS)
        │  git push
        ▼
      GitHub
        │  triggers
        ▼
CI/CD pipeline (lint, test, build)
        │  produces
        ▼
   Docker images (GHCR)
        │  deployed to
        ▼
  AWS / EC2
        │
        ▼
      Nginx (reverse proxy, TLS)
      ┌─┴─┐
      ▼   ▼
 Frontend  API ──► Redis ──► Worker
             │
             ▼
        PostgreSQL ──► S3
             │
             ▼
   Logs / metrics / health checks
```

## Layers

| Layer | Role | Built at | Status |
|---|---|---|---|
| Repository | pnpm workspace monorepo, protected `main` | M1 | **Real** |
| Frontend | React + Vite UI | M1 | **Real (local)** |
| API | NestJS — auth, tasks, validation | M1 | **Real (local)** |
| Database | PostgreSQL | M1 | **Real (local)** |
| Docker | Packaging for api, web, worker | M1 | **Real (local)** - api, web, migrate |
| CI/CD | GitHub Actions | M1 | **Real (CI + publish)** - checks and image builds required on every PR; api, migrate, web pushed to GHCR by commit SHA on merge. Deploy is 1.10 |
| EC2 | Production server | M1 | Planned |
| Nginx | Reverse proxy, TLS termination | M1 | Partial - serves the web app and proxies `/api` in its container; TLS is 1.9 |
| Object storage | S3 for attachments | M2 | Planned |
| Queue | Redis + BullMQ | M2 | Planned |
| Worker | Second deployable service | M2 | Planned |
| Staging | Second environment | M3 | Planned |
| Terraform | Infrastructure as code | M3 | Planned |
| Backups | Scheduled pg_dump to S3 | M3 | Planned |
| Load balancing | Multiple API instances | M4 | Planned |
| Observability | Metrics, dashboards, alerting | M5 | Planned |

## Status log

- **2026-08-29** — Document created. Nothing deployed. Architecture is the reference shape.
- **2026-08-29** — Increment 1.1. Repository is real: pnpm workspace with `apps/api` and `apps/web` as members, pinned Node 22 and pnpm 11.24.0, pushed to GitHub with a ruleset on `main` requiring a pull request and blocking force-push and deletion. No application code, nothing deployed.
- **2026-09-12** — Increment 1.2a. Postgres is real locally: a `postgres:16` service declared in `docker-compose.yml`, credentials interpolated from `.env`, data in the named volume `task-manager-postgres-data`, and a `pg_isready` healthcheck so Compose reports ready-for-connections rather than merely running. Reachable on `localhost:5432` from inside the VM and from Windows via the Vagrant port forward. Nothing deployed — there is no production database, and no application code talks to this one yet.
- **2026-09-12** — Increment 1.2b. Schema v1 exists and is applied: `users`, `refresh_tokens` and `tasks`, two Postgres enum types, UUID primary keys and `ON DELETE CASCADE` on both foreign keys. The first migration is a committed artifact in `apps/api/prisma/migrations/`, and the database now carries a `_prisma_migrations` table recording that it ran. Prisma pinned to 7.x — see ADR 0003. Still no application code: nothing reads or writes these tables yet.
- **2026-10-05** — Increment 1.3 (a-d). The API is a running NestJS application: it boots, validates its environment before binding a port, holds one Prisma connection pool opened at startup and closed on SIGTERM, and logs structured JSON with a request id threaded through every line. It serves **no routes** - a request to `/` returns a 404 from Nest's exception layer. The `API` row below stays *Planned* deliberately: what that row describes is auth, tasks and validation, and none of those exist yet. What exists is the skeleton they will hang from.
- **2026-10-06** — Increment 1.4 (a-d). Auth works end to end: register with argon2id, login returning a 15-minute access token and a 7-day refresh token, a globally registered guard that protects every route unless it opts out with `@Public()`, and `GET /auth/me`. Refresh tokens rotate on every use and are stored SHA-256 hashed; presenting a retired one revokes the whole chain. `users` and `refresh_tokens`, designed on 12 September, now hold real rows. OpenAPI docs are generated from the DTOs and served at `/docs` outside production. The `API` row below still reads *Planned*: it describes auth **and tasks**, and tasks are 1.5.
- **2026-10-06** — Increment 1.5 (a-d). Tasks exist: create, list with pagination and filtering by status, priority, search and overdue, read, partial update and delete. Every query is scoped to the owner inside the `where` clause rather than by a check afterwards, so a task belonging to someone else is never selected - and the API returns 404 rather than 403, see ADR 0007. `/health` and `/health/ready` are split: liveness touches nothing, readiness proves Postgres is reachable. The `API` row below finally moves to **Real (local)** - auth, tasks and validation all exist. Still nothing deployed.
- **2026-10-18** — Increment 1.6 (a-g). The frontend is real locally: React 19 + Vite + Tailwind 4 in `apps/web`, talking to the API across origins (`localhost:5173` → `localhost:3000`) with CORS trusting exactly one validated origin. Auth tokens moved from response bodies into httpOnly, `SameSite=Strict` cookies (ADR 0008), with a single-flight refresh in the one API client. Server state lives in TanStack Query; view and modal state live in the URL. Users can register, log in and out, see tasks as a table or a board, tick them done optimistically, and create, edit and delete them in a native `<dialog>`. Measured on a production build: LCP ~1.2 s on the board, CLS 0, INP 16-24 ms. The `Frontend` row moves to **Real (local)**. Not containerised (1.7), no CI (1.8), not deployed (1.9).
- **2026-11-16** — Increment 1.7 (a-g). Everything runs in containers locally: Postgres, a one-off `migrate` job (`prisma migrate deploy` from a dedicated build target), the API (multi-stage, production dependencies only, non-root, liveness healthcheck) and the web app (Vite build served by unprivileged nginx, 82 MB). Compose starts them in order - Postgres healthy, migrations exited 0, API healthy - and nginx serves the app and proxies `/api` to the API on the same origin (ADR 0010), so one web image runs in every environment and the browser makes no cross-origin requests. Proven from a fresh clone with only a `.env` from the template: both migrations applied to an empty database and the app worked end to end. The `Docker` row moves to **Real (local)**; `Nginx` is partial - no TLS until 1.9. Nothing deployed.
- **2026-12-08** — Increment 1.8 (a-d). CI is real. Every pull request runs `checks` (type-aware lint, type-check, Vitest - 10 tests) on a fresh runner and builds both images with a GitHub Actions layer cache; a ruleset on `main` requires all three checks, with no bypass and branches up to date, proven by a deliberately failing PR whose merge was refused. Every merge to `main` builds `api`, `migrate` and `web` and pushes them to GHCR as `ghcr.io/pleasantvik/fullstack-<image>:<full commit SHA>` (plus a moving `:main`), using the run's own `GITHUB_TOKEN`. The packages are public, so a server can pull without credentials. The deploy artefact is now an image; nothing is deployed yet - that is 1.9 by hand, 1.10 automated.
