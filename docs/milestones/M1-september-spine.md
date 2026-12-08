# Milestone 1 — September: the delivery spine

**Feature shipped:** register, login, task CRUD, board UI
**Infrastructure unlocked:** Docker, compose, CI, EC2, Nginx, TLS
**Done when:** a one-line copy change goes from PR to live production in under five minutes, without touching the server

---

## Why this shape

This month is deliberately thin on product and heavy on infrastructure. Only auth and task CRUD ship, but they ship *all the way* — real domain, HTTPS, automated pipeline.

It is the hardest and least satisfying month. Everything afterwards is an increment on a running system, which is the only way deployment becomes muscle memory rather than something looked up each time.

---

## Increments

### 1.1 — Repo scaffold
pnpm workspaces, folder structure, `.env.example`, `.gitignore` (verify `.env` is excluded *before* the first commit), README a stranger could follow, branch protection on `main`.

*Concept focus:* why a monorepo here; what branch protection buys a solo developer.

### 1.2 — Database and Prisma
Postgres in Docker locally. Prisma schema v1 — `User`, `RefreshToken`, `Task`, two enums. First migration. Prisma Studio to inspect.

*Concept focus:* migrations as versioned, committed artifacts. `migrate dev` vs `migrate deploy`.

### 1.3 — NestJS scaffold and config
App module, config module with schema-validated env vars, global validation pipe, Pino structured logging with request IDs.

*Concept focus:* fail-fast config. A missing `DATABASE_URL` should crash at boot with a clear message, not throw a null error on the first request at 2am.

### 1.4 — Auth module
Register, login, JWT access tokens, refresh token rotation with hashed storage, guards, `/auth/me`.

*Concept focus:* why refresh tokens are stored hashed, what rotation prevents, where a guard sits in the request lifecycle.

### 1.5 — Tasks module and health endpoint
CRUD with DTOs and class-validator, ownership enforcement, filtering by status / priority / search / overdue. `/health` with a real database probe, built now rather than later.

*Concept focus:* the health endpoint is load-bearing — Docker healthchecks, Nginx, and all future monitoring hang off it.

### 1.6 — Frontend
Vite scaffold, design tokens from `docs/design/ui-spec.md`, routing, auth pages, board view, task modal, TanStack Query wiring.

*Concept focus:* where the auth token lives and why; optimistic updates and rollback on failure.

### 1.7 — Containerise
Multi-stage Dockerfile for api (build → prune → slim runtime, non-root user). Multi-stage for web (build → static, served by Nginx). `.dockerignore` for both. `docker-compose.yml` with healthchecks and `depends_on` conditions.

*Concept focus:* image layers and cache invalidation, why non-root matters, why the build stage is discarded.

### 1.8 — CI
GitHub Actions on PR: install, lint, type-check, test, build. On merge to main: build and push tagged images to GHCR. Required status checks on the protected branch.

*Concept focus:* the deploy artifact is an image, not a git pull. Tagging strategy.

### 1.9 — Server and Nginx
EC2 instance, security groups, Docker installed, Nginx reverse proxy, TLS via certbot, DNS pointed at an Elastic IP.

**The first deploy is done by hand, step by step, with every command written down.** Those notes become `docs/runbook.md`, then the deploy script.

*Concept focus:* what a reverse proxy actually does; why TLS terminates at Nginx.

### 1.10 — Automated deploy and first rollback
Deploy workflow: pull image, run `migrate deploy`, restart, verify `/health`. Deploy three more times. Then roll back on purpose and confirm it works.

*Concept focus:* a rollback tested before it's needed is the only kind that counts.

---

## UI scope this month

Login, Register, Board (three status columns), Task detail modal, empty and loading states. Design tokens established. Nothing else — see `docs/design/ui-spec.md`.


---

## Increment notes

### 1.1 — Repo scaffold *(2026-08-29)*

**What I built:** git repo on `main` with `.gitignore`, `.gitattributes` (LF
normalisation, since dev is Windows and CI/containers are Linux) and `.nvmrc`
landed in the first commit, before anything else. pnpm workspace globbing
`apps/*` with `api` and `web` as unscoped members. Node 22 and pnpm 11.24.0
pinned via `.nvmrc` and `packageManager`. README documenting only what exists.
Empty `.env.example`. Pushed to GitHub, `main` protected by a ruleset requiring
a pull request, blocking force-push and blocking deletion.

**What broke, and why:**

1. *Branch protection is not available on private repos on the free plan.* Made
   the repo private to avoid publishing an employer name, then hit a 403 from
   GitHub. Went public with the identifying line removed instead. The lesson:
   check what a platform decision costs before making it, not after.
2. *Softening a line in a new commit does not remove it from history.* The
   original wording was in all four commits and `git log -p` would have shown
   it on a public repo. Fixed with `git filter-branch --tree-filter`, which
   rewrote every SHA and required a force-push. Trivial at four commits;
   this is the same lesson as gitignoring `.env` before the first commit,
   arriving from the other direction.
3. *A GitHub ruleset silently defaulted `require_extra_approval_for_unattributed_changes`
   to `true`.* On a solo repo with an unverified commit email that would have
   made every PR unmergeable. Caught by reading back the effective rules
   instead of trusting the create call.

**What I would do differently:** Rather than setting `user.name` and `user.email`
by hand on this repo, set up a proper separation between my personal and work
GitHub identities from the start — separate SSH keys, and a git config that
selects the right identity automatically based on where the repo lives on disk.
Per-repo config works, but it depends on remembering every time, and the failure
is silent: commits land under the wrong name and I find out much later.
Everything else in this increment was new, and I learnt it by building it.


### 1.2a — Postgres in a container *(2026-09-12)*

**What I built:** `docker-compose.yml` at the repo root declaring one
`postgres:16` service. It replaces a `docker run` command that would otherwise
have existed only in my shell history, which is what makes "works on a clean
checkout" true rather than aspirational. Credentials are interpolated from
`.env` rather than hardcoded, even locally. Data lives in a **named** volume,
`task-manager-postgres-data`, not the anonymous one the Postgres image creates
on its own and orphans as soon as the container is removed. A `pg_isready`
healthcheck means `docker compose ps` reports *ready to accept connections*
rather than merely *running* — increment 1.7 will gate the API on it with
`depends_on: condition: service_healthy`. The image is pinned to the major
version: `latest` would silently roll to Postgres 17 one day and change SQL
semantics underneath me, while pinning the patch would mean never receiving
security fixes. `.env.example` gained `POSTGRES_USER`, `POSTGRES_PASSWORD`,
`POSTGRES_DB` and `DATABASE_URL`.

I proved the two commands do what I think they do rather than assuming: wrote
data, `docker compose down`, brought it back up, data still there; then
`docker compose down -v`, back up, empty database. That distinction is the
whole concept focus of this increment and it cost about four minutes to verify.

**What broke, and why:** Nothing. The increment went cleanly first time. Worth
recording as much as a failure would be — the reason it went cleanly is that
the concepts were talked through in the previous session and the file was
written once, deliberately, rather than assembled by trial and error.

**What I would do differently:** Little, on this evidence. The one thing I now
know and would otherwise have discovered at a bad moment: `POSTGRES_USER`,
`POSTGRES_PASSWORD` and `POSTGRES_DB` only take effect on the volume's *first*
start. Editing them in `.env` later changes nothing until the volume is
destroyed. That is harmless locally and would be a genuinely confusing hour on a
server, so the behaviour is commented in both `docker-compose.yml` and
`.env.example` rather than left to memory.


### 1.2b — Prisma and schema v1 *(2026-09-12)*

**What I built:** Prisma installed into `apps/api`, pinned to `^7.10.0`.
`schema.prisma` with three models — `User`, `RefreshToken`, `Task` — and two
Postgres enum types. UUID primary keys stored as native `uuid`, not text.
Refresh tokens stored as a hash with a nullable `revokedAt`, because rotation in
1.4 needs to know *when* a token was revoked, which a boolean cannot express.
`ON DELETE CASCADE` on both foreign keys, enforced by the database rather than
by application code. Tables mapped to `snake_case` while the models stay
PascalCase in TypeScript. No `workspaceId` — teams are Milestone 3.

The first migration is generated and committed at
`prisma/migrations/20260912213046_init/`, and the database now carries a
`_prisma_migrations` table with one row recording that it ran. That table is the
whole concept of this increment made concrete: the migration is a file in git,
and the database keeps its own record of which files it has already applied.

Three `db:*` scripts in `apps/api/package.json` wrap every Prisma command with
`dotenv-cli`, so the repo-root `.env` stays the single place the password lives.

**What broke, and why:**

1. *`pnpm add prisma` installed a release candidate.* Prisma publish
   `8.0.0-rc.14` under the `latest` dist-tag, and `latest` is what `pnpm add`
   asks for. I ended up with pre-release software and an unexplained 50 MB of
   Cloudflare and Rolldown packages. This is the same lesson as pinning
   `postgres:16` in 1.2a, arriving from a direction I wasn't watching — I
   pinned the database deliberately and then let the package manager choose
   for me five minutes later. ADR 0003 records the decision to stay on 7.x.
2. *Prisma 7 removed `url` from the datasource block.* The connection string now
   lives in `prisma.config.ts` and the schema describes only the shape of the
   database. A sensible change, and a reminder that a major version bump is a
   different tool wearing the same name.
3. *`pnpm approve-builds` silently declined Prisma's engine.* pnpm 10 onward
   blocks postinstall scripts by default, which is right — a postinstall is
   arbitrary code running at install time. I declined `@prisma/engines` without
   registering what it was for, so the query engine never downloaded and the
   client never generated. Migrations still worked, because Prisma 7 validates
   schemas with WebAssembly and needs no binary for that. The failure would have
   surfaced in 1.4 as a missing import, a month away from its cause. `pnpm
   install` does not re-run a script it previously skipped; `pnpm rebuild` does.

**What I would do differently:** Check what a version specifier actually
resolves to before committing it, rather than after. `npm view <pkg> dist-tags`
takes five seconds and would have caught the release candidate immediately —
the same shape as the `HypervisorPresent` check that would have saved an hour in
ADR 0002. Twice now the cost has been an avoidable detour, and both times the
missing step was one cheap command asking the system what is actually true
instead of assuming the default was sensible.

The other change: every Prisma command now goes through a named `db:*` script
rather than being typed directly. Three separate failures in this increment came
from running `prisma` bare without the environment it needs. Making the correct
form the only form removes the possibility.


### 1.3 — NestJS scaffold and config *(2026-10-05)*

Split into four slices: 1.3a scaffold and DI, 1.3b fail-fast config, 1.3c
PrismaService and connection lifecycle, 1.3d structured logging.

**What I built:** a NestJS 12 application in `apps/api`, ESM, that boots,
validates its environment before binding a port, holds exactly one Prisma
connection pool, and logs structured JSON.

*1.3a.* Nest installed and the scaffold hand-picked rather than generated in
place - `nest new` writes its own `package.json` and would have destroyed the
`db:*` scripts. Generated it into a throwaway directory instead, read it, and
copied across the four files that belonged. `AppModule` deliberately empty.

*1.3b.* One schema naming every environment variable the service needs, checked
during module initialisation. `class-validator` rather than Joi, because the
roadmap already commits to class-validator for DTOs in 1.5 and the global
`ValidationPipe` is built on it - two validation libraries doing the same job
would be a long-term tax. The presence of a default is the optionality marker:
`PORT` and `LOG_LEVEL` have one, `DATABASE_URL` does not, and `JWT_SECRET` in
1.4 must not.

*1.3c.* `PrismaService extends PrismaClient`, injected `ConfigService` so the
connection string is the validated one. Prisma 7 requires a driver adapter;
`PrismaPg` owns the pool. `$connect()` in `onModuleInit` rather than relying on
lazy connection, so a wrong password fails at boot - config validation proves
`DATABASE_URL` is well-formed, not that it works. `PrismaModule` is deliberately
not global, unlike `ConfigModule`: a module importing it is declaring that it
touches the database.

*1.3d.* pino via `nestjs-pino`, so framework logs become JSON too. A UUID
request id that adopts an upstream `X-Request-Id` if one exists - which matters
once Nginx is in front in 1.9 and a load balancer in Milestone 4 - and echoes it
back to the caller. `authorization` and `cookie` headers redacted, because
without that every authenticated request from 1.4 would write its bearer token
to disk and, in Milestone 5, to a log aggregator.

**What broke, and why:**

1. *An installer prompt nearly signed the project up to a telemetry vendor.*
   `nest new` asks "Would you like to set up @nestjs/observe?" and the answer
   defaults to yes. It wires a commercial SaaS into `AppModule` and `main.ts`,
   wanting an account key. Observability is Milestone 5 and self-hosted - the
   whole point is building it. Caught only because the scaffold was generated
   into `/tmp` to be read rather than used.
2. *`latest` disagreed with the toolchain.* npm's `latest` for TypeScript is
   7.0.2; `@nestjs/cli` depends on `~6.0.2`. Caught **before** installing this
   time, by checking rather than assuming - which is the habit ADR 0003 cost me
   a detour to learn three weeks ago.
3. *An unrelated install silently deleted the Prisma client.* The legacy
   `prisma-client-js` generator writes into `node_modules/.prisma`, so
   `pnpm add @prisma/adapter-pg` destroyed it. The error -
   `Module '"@prisma/client"' has no exported member 'PrismaClient'` - describes
   a missing export, not a deleted directory, so it reads like a version
   problem. ADR 0004 records the switch to the `prisma-client` generator with
   output inside the source tree.
4. *`prisma generate` wrote editor config I never asked for.* It fetches AI-agent
   skill files from GitHub and creates `.agents/`, `.claude/`, `.windsurf/` and
   `skills-lock.json`, unconditionally, with no opt-out in 7.10.0. A code
   generation step making a network call and writing config for editors I don't
   use. Gitignored; the unused two deleted.
5. *The shutdown log vanished in development.* After 1.3d,
   `Database connection closed` stopped appearing on Ctrl+C. Two candidate
   causes: the hook had stopped running, or the log was being lost. Tested it by
   removing the variable - ran with `NODE_ENV=production`, which disables the
   `pino-pretty` transport - and the line reappeared. `pino-pretty` runs in a
   worker thread and the main thread exits before it flushes. Dev-only and
   cosmetic; production has no transport, so 1.10 will still see the drain.
   Left as is, deliberately.

**What I would do differently:** *(Adedayo - this section is mine to rewrite)*

The thread running through four of those five is the same: **a tool made a
decision on my behalf and did not say so.** A default-yes prompt, a dist-tag
pointing at a pre-release, a generator writing into a directory that another
command owns, a build step fetching from the network. None of them were bugs.
All of them were defaults, and a default is a decision someone else made and
chose not to mention.

The habit that catches all four is the same one ADR 0002 and ADR 0003 already
pointed at from different directions: before accepting what a tool gives you,
spend five seconds asking what it actually did. `npm view <pkg> dist-tags`.
Generate into a throwaway directory and read it. `git status` after any command
that writes files.

Two process changes this increment, both mine to ask for and worth keeping:
one file at a time with an explanation before moving on, and - where a pattern
has already been taught once - instructions instead of code, so I write it
myself. The second one found a real gap immediately: I could place a module in
an `imports` array correctly but described the failure as "it won't build",
when it builds perfectly and fails at boot.


### 1.4 — Auth module *(2026-10-06)*

Split into four slices plus two additions that are not on the roadmap: httpyac
request files and OpenAPI docs.

**What I built:** register, login, a global guard, `/auth/me`, and refresh token
rotation with reuse detection.

*1.4a.* argon2id via `@node-rs/argon2` at OWASP's minimum parameters, prebuilt
rather than compiled so the Docker build in 1.7 needs no node-gyp. ADR 0005. The
first DTO, which finally made the `ValidationPipe` from 1.3b do something.
Uniqueness enforced by the Postgres index and surfaced by catching P2002, not by
a check-then-act read that would race.

*1.4b.* `JwtModule.registerAsync` taking the secret and lifetime from the
validated manifest. Verification runs unconditionally against a throwaway hash
when the email is unknown, so an absent user costs the same as a present one -
a mitigation rather than a guarantee, since registration already leaks
enumeration by design. One 401 and one message for both failure modes. The
payload carries `sub` and nothing else.

*1.4c.* The guard registered via `APP_GUARD` so every route is protected by
default, with `@Public()` as the opt-out - my choice, on the grounds that I would
rather wrongly protect a public route and hear about it than wrongly expose a
private one and not. It looks the user up rather than trusting the token's
claims, so a deleted account stops working immediately.

*1.4d.* Rotation and reuse detection. The increment this one existed for.
`refresh_tokens` finally used. SHA-256 rather than argon2, for reasons that are
the exact inverse of 1.4a's - ADR 0006. The retire step is a conditional
`updateMany` rather than a read then a write.

*Off-roadmap.* httpyac request files, committed, replacing ad-hoc curl - for the
same reason `docker-compose.yml` replaced a `docker run` command in 1.2a. And
`@nestjs/swagger` with the CLI plugin, so schemas are inferred from the DTOs
rather than restated. Both deliberate additions, neither in the plan.

**What broke, and why:**

1. *I wrote `/auth/me` so the client supplied its own id.* The handler took an
   `id` parameter and the request body carried one. It compiles, and it is a
   security bug: anyone could pass someone else's id and read their account.
   That bug class is called insecure direct object reference, and 1.5 is full of
   the same shape. The right version is shorter, because the guard had already
   done the work. I knew what the endpoint should do and could not write it -
   the gap was `createParamDecorator`, which is a convention you have to have
   seen, not derived.
2. *A parameter with no decorator is `undefined`.* Nest cannot guess where a
   handler argument comes from. That one rule would have caught the bug above
   without knowing anything about guards.
3. *I hardcoded a placeholder JWT secret while stuck on the module wiring.* It
   worked, and it would have been committed to a public repo. Worth noticing how
   it happened: not carelessness, but needing *something* in the slot to make
   progress. Which is the argument for `JWT_SECRET` having no default - the app
   cannot start on a placeholder.
4. *`inject: [AuthService]` in the JwtModule factory.* Circular:
   `AuthService` needs `JwtService`, which the factory builds. Nest would have
   reported it against `AuthModule`, where nothing looks wrong.
5. *An empty `JWT_SECRET=` in `.env` stopped the app at boot.* The first time
   fail-fast caught a real mistake rather than one I made deliberately to test
   it. `@IsNotEmpty()` is what caught it; an empty value is not a missing one.
6. *pnpm blocked installs twice over undecided build scripts.* `protobufjs` via
   httpyac's gRPC support, and `@scarf/scarf` via `@nestjs/swagger` - the latter
   being install-time analytics that reports to a third party. Both declined and
   recorded. An undecided script is not neutral: pnpm fails the install until
   you answer.

**What I would do differently:** *(Adedayo - this section is mine to rewrite)*

The thing worth keeping is the shape of the `/auth/me` mistake. Every wiring
error in this project so far has been the same: it compiles, it runs, and it is
wrong at runtime with no warning. A missing `.js`, a provider absent from
`providers`, a configured logger never passed to `useLogger`, a handler
parameter with no decorator. The habit that catches all of them is asking, of
any piece of wiring, *"what would tell me if I got this wrong?"* - and when the
answer is "nothing", testing the failing case rather than the passing one.

That is also what the two negative tests in `auth.http` are for. A passing
`/auth/me` says nothing about whether the route is protected.

Two process changes, both mine to ask for and worth keeping. Instructions
instead of code where a pattern has already been taught once - which found the
`/auth/me` gap immediately, where reading correct code would have hidden it. And
far fewer comments: explanation belongs in the conversation, not in a file I
have to read past every day afterwards.


### 1.5 — Tasks module and health endpoint *(2026-10-06)*

Four slices: 1.5a create and list, 1.5b read/update/delete, 1.5c filtering,
1.5d health.

**What I built:** task CRUD scoped to the owner, paginated and filterable, plus
split liveness and readiness endpoints.

*Ownership* is the whole point of the increment. It lives in the `where` clause,
never in an `if` after the query. A task belonging to someone else is not
rejected - it is never selected. `userId` comes from the guard and appears in no
DTO, so `whitelist: true` strips any attempt to send one, and the service
spreads it last regardless. Three independent protections, any one of which
would do.

*404, not 403*, for a task that exists but is not yours - ADR 0007. A 403 would
confirm the id is real.

*Pagination* folded into 1.5a rather than left as a gap: offset-based, with a
`Max(100)` ceiling, and the page and count in one `$transaction` so the totals
cannot disagree with the rows.

*Filtering* by status, priority, search and overdue. The `(userId, status)`
index designed in 1.2b does its intended job for the status filter. Search does
not use it at all - `contains` with `mode: "insensitive"` becomes `ILIKE
'%term%'`, and a leading wildcard makes a B-tree index useless. Invisible at
fifty rows, real at fifty thousand, and the proper fix is a GIN index, which is
Milestone 5's job.

*Health* split in two. Liveness touches nothing and answers "can this process
respond". Readiness runs `SELECT 1` and answers "can I serve a real request".
Pointing a restarter at the second one turns a database outage into a restart
loop that cannot fix itself.

**What broke, and why:** nothing, and that is worth recording rather than
glossing.

Several traps were anticipated and avoided rather than hit:

1. *Prisma makes the unsafe version the obvious one.* `findUnique`, `update` and
   `delete` accept only unique fields in `where`, so they cannot be scoped to an
   owner. `findUnique({ where: { id } })` compiles, is fast, looks right, and
   hands any task to anyone holding its id. The safe calls - `findFirst`,
   `updateMany`, `deleteMany` - are the less obvious ones.
2. *`@Type(() => Boolean)` would have inverted the `overdue` filter.* Query
   values are strings and `Boolean("false")` is `true`, so `?overdue=false`
   would have switched the filter on. Only a test that passes `false`
   explicitly would ever catch it.
3. *Route declaration order.* `@Get(":id")` now captures everything after
   `/tasks/`. A literal route added below it would be matched as an id.

**What I would do differently:** *(Adedayo - this section is mine to rewrite)*

The honest observation about this increment is how it was built. 1.3 and 1.4 I
wrote large parts of, and the mistakes I made - the `/auth/me` handler taking an
id, the module wiring, the hardcoded placeholder secret - are the things I
remember most clearly. 1.5 I asked to have built while I followed, and it went
faster and more smoothly, and I am less sure what I would be able to reproduce
from memory.

Both modes have their place. Worth being deliberate about which one I am in,
rather than drifting into the faster one because the session is already long.

The technical thing worth keeping: **Prisma ignoring `undefined` in a `where`
clause is the same rule in two places with opposite consequences.** It makes
optional filters clean (`status: undefined` simply does not narrow). It also
means an undefined `userId` returns every row in the table. One line apart in
the same function. That is why `@CurrentUser()` throws rather than returning
undefined, and it is the kind of thing that only looks obvious once someone has
pointed at both halves.

### 1.6 — Frontend *(2026-10-18)*

Seven slices: 1.6a Vite, Tailwind and build-time config; 1.6b CORS; 1.6c auth
tokens in httpOnly cookies; 1.6d the API client; 1.6e login, register and
logout; 1.6f the table view, measured; 1.6g the board, toggle, optimistic
checkbox and task modal.

**What I built:** the web app, end to end against the local API. Register, log
in, log out; tasks as a table or a board; tick a task done; create, edit and
delete in a modal. Everything below was measured on a production build
(InPrivate, cache off, CPU 4x, Fast 4G, middle of three runs) - goal 3 of the
project is frontend performance learned by measuring, not by description.

*Auth moved into httpOnly cookies* (ADR 0008): access and refresh tokens both,
`SameSite=Strict`, refresh scoped to `/auth`, 204s with no body. CSRF is covered
by SameSite, JSON-only bodies and the CORS preflight. CORS trusts exactly one
validated origin, `WEB_ORIGIN`.

*One API client* (`lib/api.ts`): credentials on every request, one error type,
and a **single-flight refresh** - concurrent 401s share one refresh, because the
1.4 reuse detection revokes every session when a rotated token is presented
twice. A backend security feature created a frontend correctness requirement.

*Server state in TanStack Query*, client state in the URL. `?view=table` uses
`replace` (switching views is not navigation); `?task=new|<id>` pushes, so Back
closes the modal. Query keys are a factory (`taskKeys.all / lists / list /
detail`); each mutation picks its level.

*The done checkbox* is optimistic: written into the cache before the PATCH,
with `cancelQueries` first, a rollback of only that task's status on failure,
and an invalidate when settled. Failures surface in a fixed toast with an
always-present live region.

*Create and edit* are not optimistic (a new task has no id; the user is in a
form). Edit sends only changed fields, compared against starting values frozen
at mount; cleared fields are sent as `null`. Delete is two-step with focus on
Cancel; a 404 on delete counts as success. The modal is a native `<dialog>`
opened with `showModal()`.

*Measurements that changed decisions:*

| What | Result | Decision |
|---|---|---|
| Dev server vs production | 40 req / 7.0 MB / LCP ~9 s vs 5 req / ~155 kB / ~1.7 s | never profile dev |
| LCP element | the "Logged in as" line, not the table | `/tasks` did not affect LCP |
| CLS with plain loading text | 0.00 - content appearing is not a shift | skeleton experiment dropped |
| Fonts: system / Inter block / Inter swap | ~1.7 / 2.00 / 1.44 s, CLS 0 | Inter, `swap` |
| Round trip vs bytes | 571 B took 274 ms, 24 kB took 195 ms | round trips are the cost |
| `groupByStatus`, 100 tasks | 0.124 ms | no `useMemo` |
| Naive checkbox | INP 56 ms, click-to-tick ~450 ms | INP is not "time to result" |
| Optimistic checkbox | INP 16-24 ms, click-to-tick < 50 ms | done |
| Re-render 100 rows on tick | ~5 ms in production (1.4 s in dev) | no `React.memo` |
| Table LCP after the top bar | median ~2.7 s, long tasks on mount | open: mount cost |

**What broke, and why:**

1. *Silent failures, twice, both from writing the API contract from memory.*
   The first `useTasks` typed statuses as `"pending" | "completed"` and
   swallowed every error, so a 401 or a dead API looked like an empty list.
   The first checkbox sent `{ done: true }`; the API has `status`, and
   `whitelist: true` stripped the unknown field, so the PATCH returned **200
   with nothing changed**. Reproduced on purpose to see it. Rule: read the DTO
   or `/docs` before writing a request. `forbidNonWhitelisted` (ADR 0009) would
   make the API say so.
2. *A rewrite instead of a move.* Extracting the due-date formatter by retyping
   it dropped `timeZone: "UTC"` - every due date a day early west of Greenwich,
   invisible from Lagos. Moving code means moving its comments.
3. *Measuring the wrong thing.* The dev server (three times), extensions in a
   normal window, warm versus cold cache, an expired token adding a refresh to a
   run, and a `vite preview` left holding port 5173 and serving an old build.
   Each produced a number that looked like a finding.
4. *My predictions were wrong as often as right* - the LCP element, when the
   font would load, whether optimistic updates would move INP. The traces
   corrected them; the habit worth keeping is predicting first anyway.
5. *An error the user could not see.* The rollback message rendered above a
   100-row table; anyone who clicked row 60 saw a tick vanish with no reason.
   Hence the toast.
6. *Process:* branches cut before the previous PR merged (twice more), and fresh
   package versions let past pnpm's release-age guard with exclusions - undone
   by moving to the previous releases with the guard fully on.

Caught before shipping: react-hook-form's `dirtyFields` only tracks when read
during render (an unsubscribed read would have made every edit send nothing),
and starting values that followed a background refetch would have reintroduced
the lost update the partial PATCH exists to prevent.

**What I'd do differently:** Agree the frontend conventions before the first
screen, not during review. I asked for logic and presentation to be separated
at 1.6e - hooks for logic, pages for markup - but small components and rules
kept landing in their parent's file (`TaskCard` inside `task-board.tsx`, the
overdue rule inside a component) and needed a refactor before the PR. A
convention stated once, written down, and applied from the first file is
cheaper than one enforced file by file.

**Open:** the table's mount cost (100 rows + layout, 300-700 ms at 4x); the
failing Lighthouse accessibility audit (95); passing the `AbortSignal` through
`api.get`; cross-tab refresh races; server-side versioning for concurrent edits
(Milestone 3); route-level code splitting.

### 1.7 — Containerise *(2026-11-16)*

Seven slices: 1.7a-d the API image (naive, layer order, multi-stage,
non-root and healthcheck), 1.7e migrations and the API in Compose, 1.7f the
same-origin API (ADR 0010) and the web image, 1.7g a clean-checkout run.

**What I built:** the whole stack in containers - Postgres, a one-off
`migrate` job, the API and an nginx web container - started in order by one
`docker compose up -d --build`, and proven from a fresh clone with nothing but a
`.env` filled in from the template. Definition-of-done item 1, "not yet
possible" since 1.1, now holds.

| Measured | Before | After |
|---|---|---|
| API image, on disk / compressed | 1.58 GB / 334 MB (naive) | 1.39 GB / 286 MB (multi-stage) |
| API rebuild after a one-line code change | 2 min 7 s | 20 s (manifests → install → source) |
| Web image | - | 82 MB (nginx + `dist/`, no Node) |
| Migrations against an empty database | never run | both applied, 1.7g |

*Decisions:* multi-stage builds with production-only installs; `USER node` with
root-owned code; a liveness `HEALTHCHECK` written in Node (no curl in the
image); migrations as their own `migrate` target and Compose job, gated by
`service_completed_successfully`; the API under `/api` on the web app's origin
(ADR 0010), with cookie paths following the prefix and the access cookie
narrowed to `/api`; unprivileged nginx with immutable caching for hashed assets,
`no-cache` for `index.html`, an SPA fallback and gzip; unknown request fields
rejected (ADR 0009).

**What broke, and why:**

1. *`--prod` wasn't lean.* `@prisma/client`'s optional peers are linked to the
   API's devDependencies in the lockfile, so ~170 MB of Prisma CLI, Studio and
   TypeScript survived the multi-stage build. Found only by `du` inside the
   image.
2. *A tool guessed silently.* Prisma couldn't detect OpenSSL on the slim image
   and guessed its migration engine; it "worked" because there was nothing to
   migrate. Fixed by installing openssl before the install.
3. *A failed `up` left a half-built container* - healthy inside, no port, no
   network name, the previous image - and the next `up` reused it. nginx looped
   on "host not found in upstream". Fixed with `--force-recreate`.
4. *Restart policies don't sequence.* After a reboot everything came back at
   once, ignoring `depends_on`; fine only because the API reconnects and there
   was nothing to migrate.
5. *The template crashed the app.* `.env.example` listed optional variables as
   `NAME=`, which sets them to empty rather than leaving them unset; an empty
   `NODE_ENV` also overrode the image's `production`. Wrong since 1.3, found by
   the first clean checkout. Fixed in the template, in Compose, and with a "set
   but empty" error.
6. *Process:* 1.7e was committed on the previous slice's branch and merged
   inside PR #25; a fix commit was typed into the test clone; the test stack's
   API crash-looped for six days unnoticed.

My own errors in teaching, corrected on the record: argon2 does have a musl
build (the alpine reasoning was overstated), and my suggested
`Object.keys(dto)` empty check would never have fired under ES2023 class fields.

**What I'd do differently:**

- Branch before the first commit, every time - `git status -sb` before each
  commit would have caught both wrong-branch mistakes.
- Test the setup instructions as a stranger earlier. The broken
  `.env.example` had been wrong since 1.3; a clean checkout at the end of each
  increment would have found it months sooner.
- Stop test stacks when done. `restart: unless-stopped` kept a broken one alive
  for six days without anyone noticing.

**Open:** the Prisma CLI is no longer needed in the runtime image now
migrations have their own target; base images not pinned by digest; a BuildKit
cache mount for the pnpm store; `X-Powered-By: Express`; CORS can go once 1.9
proves the proxied path; trusting forwarded headers deliberately.


### 1.8 — CI *(2026-12-08)*

Four slices: 1.8a the checks themselves (type-check, lint, tests), 1.8b a PR
workflow, 1.8c required status checks on `main`, 1.8d images published on
merge.

**What I built:** every pull request runs `checks` (lint, type-check, tests on
a fresh runner) and builds both images, and `main` refuses a merge until all
three are green - proven by a throwaway PR (#31) with one broken assertion.
Every merge to `main` pushes `api`, `migrate` and `web` to GHCR tagged with the
full commit SHA. The deploy artefact is now an image, not a `git pull`.

| Measured | Before | After |
|---|---|---|
| Lint problems | never run | 16 → 0 |
| Unit tests | 0 | 10 (3 api, 7 web) |
| `images (api)` on a PR, cold → warm cache | 2 min 48 s | 19 s |
| `images (web)` on a PR, cold → warm cache | 1 min 44 s | 15 s |
| `checks` job | - | 41 s |
| Publish on merge (three images) | - | 3 min 25 s |

*Decisions:* type-aware ESLint (`recommendedTypeChecked`) rather than syntax-only;
Vitest in both apps; lint, type-check and test as separate steps; images built
on the PR but pushed only from `main`, in a separate workflow that alone holds
`packages: write`; `GITHUB_TOKEN` rather than a stored token; full-SHA tags,
`:main` as a convenience nothing deploys; `migrate` published as its own image;
publish runs queue rather than cancel; checks required by name, sourced from
GitHub Actions, no bypass, branches up to date.

**What broke, and why:**

1. *A type-check that checked nothing.* The API had no `typecheck` script, so
   the root `pnpm typecheck` silently skipped it - green since 1.3.
2. *The linter found a real bug on its first run.* `req.cookies` is `any`;
   cookie-parser turns a `j:`-prefixed value into an object, and the hash
   threw - a 500 anyone could trigger. Fixed with `refreshCookie`, pinned by a
   regression test.
3. *A fresh runner has nothing the repo doesn't contain.* The Prisma client is
   generated and gitignored, so CI generates it as an explicit step.
4. *Node 20 deprecation annotations* on every action - moved each to its
   current major; a version is also a choice of runtime.
5. *Format-on-save rewrote 18 lines* of a one-line change. No formatter is
   committed, so the editor's defaults win.

**What I'd do differently:** *(drafted by Claude from four candidates,
accepted as-is - rewrite when one of them bites)*

- Prove every check can fail before trusting its green. The API's type-check
  passed from 1.3 to 1.8 because it never ran.
- Lint from the first line of code. 16 problems at 1.8, one of them a 500,
  would have been zero problems found one at a time since 1.3.
- Commit a formatter with the linter. Without one, the editor's defaults
  decide, and diffs carry noise nobody wrote on purpose.

**Open:** pin actions by commit SHA; Prettier, as one format-everything commit;
the Prisma CLI in the runtime image; base images by digest; a GHCR retention
policy - every merge now adds three images, and nothing deletes them.


---

## Reflection

*Fill in at the end of the milestone.*

**What I built:**

**What broke, and why:**

**What I'd do differently:**

**What I still don't understand:**
