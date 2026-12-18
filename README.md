# TypeFlow

An adaptive typing tutor built by a five-person university team. JavaScript, React, Tailwind CSS, Express and PostgreSQL/Prisma. Student and Admin roles; English typing on physical QWERTY keyboards, with English/Arabic interface and Light/Dark appearance.

**Project status (v2 Production Baseline — 18 December 2026):** Full-stack React 19 + Tailwind CSS SPA wired to the Express/Prisma PostgreSQL API (`server/src/`) and shared Zod/metric contracts (`packages/shared/`), supporting local auth with SMTP verification, Google OAuth 2.0 + OIDC PKCE, Guest Practice, versioned Courses, adaptive Practice & Spaced Review, unified `/progress`, gamification, and Admin Users/Courses/Audit tools. Verified with **293 unit tests**, PostgreSQL integration tests, Playwright E2E specs, and GitHub Actions CI. See the [Software Design Document (SDD)](docs/sdd.md) ([PDF](docs/TypeFlow-SDD-v2.pdf)) and [System Diagrams](docs/diagrams.md).

## Quick start

Run commands from the repository root unless stated otherwise. The npm commands work in PowerShell and macOS/Linux shells.

### 1. Prerequisites and clone

Install Git, Node.js 24.14.0 (pinned in `.nvmrc`), npm 11, and Docker Desktop with its Linux engine running. PostgreSQL runs in Docker; you do not need a separate database installation. A native PostgreSQL alternative is in the development guide.

**New to Docker?** Follow the [Windows Docker setup and daily workflow](docs/development.md#docker-setup-for-teammates-windows) first, then continue below.

```powershell
git clone https://github.com/shahd-w21/adaptive-typing-platform.git
cd adaptive-typing-platform
npm install
```

The root package uses npm workspaces for `client`, `server` and `packages/shared`. One root install supplies all three. Use `npm ci` for clean reproducible installs from the root lockfile. The old client lockfile is temporarily preserved for the teammate's handoff; do not run separate installs inside client/server.

### 2. Configure your local environment

Create local environment files and a random signing secret; this helper preserves existing files:

```powershell
npm run setup:env
npm run db:generate
```

Edit `server/.env` so it points to your local database:

```dotenv
DATABASE_URL=postgresql://typeflow:typeflow_local_only@localhost:5432/typeflow_dev?schema=public
TEST_DATABASE_URL=postgresql://typeflow:typeflow_local_only@localhost:5432/typeflow_test?schema=public
PORT=5000
CLIENT_URL=http://localhost:5173
```

Use `VITE_API_URL=http://localhost:5000/api/v1` in `client/.env`. Existing environment files may need the values from the [environment example](docs/development.md#environment-variables); the helper never replaces them. JWT_SECRET must be a generated secret of at least 32 characters. Local email uses Mailpit on SMTP port 1025. Never commit actual `.env` files or put server secrets in `VITE_` values.

Local development reads `server/.env` (`NODE_ENV=development`) against Docker PostgreSQL. An optional gitignored `server/.env.<NODE_ENV>` (for example `.env.production`) takes precedence over it, while real shell or Vercel environment variables take precedence over both. Production teammates use the tracked placeholder template `server/.env.production.example`; do not put Neon credentials in `server/.env`.

### 3. Start PostgreSQL and initialise the database

```powershell
npm run db:up
docker compose exec db pg_isready -U typeflow -d typeflow_dev
npm run db:migrate
npm run db:seed
```

`db:up` starts PostgreSQL and Mailpit and waits for readiness. `db:migrate` applies committed migrations to local `typeflow_dev`. `db:seed` adds missing starter key groups, themes/words/badges, published starter courses, an immutable development policy, and verified local development accounts without replacing existing content or accounts:

- **Local Admin:** `admin@typeflow.local` / `TypeFlow!` ([details](docs/development.md#local-development-admin))
- **Demo Student:** `student@typeflow.local` / `TypeFlow!` (pre-seeded with starter key progress, sample sessions, badges, course enrollments, and forum thread)

Fresh Docker volumes also create `typeflow_test`. Prisma migrations are the only schema setup path; existing data is preserved.

To open a database terminal:

```powershell
docker compose exec db psql -U typeflow -d typeflow_dev
```

At the `typeflow_dev=#` prompt, use `\conninfo` to inspect the connection, `\dt` to list tables, and `\q` to return to PowerShell. SQL statements need a semicolon, for example `SELECT current_database();`. `database` and port numbers are not standalone SQL commands. If the prompt changes to `typeflow_dev-#`, press `Ctrl+C` to cancel the unfinished statement. The Docker command already selects your database; the host port belongs in connection settings.

For pgAdmin/DBeaver: **host** `localhost`, **port** `5432`, **database** `typeflow_dev`, **user** `typeflow`, **password** `typeflow_local_only`. If port 5432 is unavailable, follow the [port override instructions](docs/development.md#troubleshooting) and use the override in both database URLs and your database tool. Detailed connection, test-database and native PostgreSQL instructions are in the [development guide](docs/development.md#connect-to-postgresql).

### 4. Start development

```powershell
npm run dev
```

The root script checks client port 5173 and the configured server port (5000 by default), then starts the client and server together. Keep that terminal open; use another terminal for checks. `Ctrl+C` stops the applications. Run one copy at a time. If a port is occupied, the check reports it before starting either app; see [port troubleshooting](docs/development.md#development-ports).

| Service | Documented local address |
| --- | --- |
| Website | http://localhost:5173 |
| API base | http://localhost:5000/api/v1 |
| Process health | http://localhost:5000/health/live |
| Database readiness | http://localhost:5000/health/ready |
| Email inbox | http://localhost:8025 |

Verify the existing client page loads and `/health/ready` reports database access. Account and practice APIs run under `/api/v1`; the base URL itself has no index page. Verification/reset links appear in Mailpit. Login uses an httpOnly cookie and returns a CSRF token required on authenticated writes. Use the [implemented contract](docs/api-contract.md#teammate-backend-migration) when connecting the pending Figma frontend.

## Every day

Pull the latest changes, run `npm install` if dependency manifests changed, apply new committed migrations with `npm run db:migrate`, then start development. Preserve your local environment overrides.

| From repository root | Purpose |
| --- | --- |
| `npm run db:up` | Start local PostgreSQL and Mailpit |
| `npm run dev` | Run both applications |
| `npm run dev:client` / `npm run dev:server` | Run one application separately |
| `npm run lint` | Check JavaScript/React code style and common errors |
| `npm test` | Run unit tests |
| `npm run test:integration` | Run database/API checks against the separate test database |
| `npm run test:ui --workspace=client` | Run FE-03 browser/accessibility checks with installed Chrome; see [browser evidence](docs/testing.md#fe-03-shared-interface-browser-checks) |
| `npm run content:validate` | Validate reviewed content and fallback coverage for every key group |
| `npm run simulate` | Run reproducible adaptive-vs-fixed evaluation (`be23-sim-v1`); see [evaluation](docs/evaluation.md) and [BE-25 handoff](docs/acceptance-handoff.md) |
| `npm run build` | Generate Prisma client, build frontend, check server entry syntax |
| `npm run db:migrate` | Apply committed development migrations |
| `npm run db:generate` | Generate the Prisma JavaScript client after install/schema changes |
| `npm run db:seed` | Add missing starter curriculum/policy and local Admin; preserve existing accounts/content |
| `npm run db:studio` | Inspect development data in Prisma Studio |
| `npm run db:stop` | Stop supporting services while keeping stored data |

Before a PR, run lint, relevant tests, `npm run content:validate` when content changes, and build; report failures or missing checks. Create migrations only when intentionally changing the schema: see [database workflow](docs/development.md#database-workflow). Do not delete database volumes as an everyday cleanup step. Current checks cover the migrated backend and existing client, not the pending Figma frontend or all future product features.

## Production: shared Neon and Vercel

Local development stays on Docker PostgreSQL. Production uses a shared Neon project and two Vercel projects (API and client); full variable and project instructions are in [production deployment](docs/development.md#production-deployment-neon--vercel).

### Join the shared environment

Ask a project owner to invite you to the Neon project; never share Neon passwords or connection strings through git, chat, or docs. Copy the tracked placeholder template to your own gitignored file and fill in the shared values locally:

```powershell
Copy-Item server/.env.production.example server/.env.production
```

`server/.env.production` uses `NODE_ENV=production`, the Neon **pooled** connection string for `DATABASE_URL` (used by the deployed API), and the Neon **direct** connection string for `DIRECT_DATABASE_URL` (preferred by Prisma migrations and the content seed). Keep `server/.env` local. Generate random values for missing secrets with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Vercel projects do not read `.env.production`; configure the same production variables in each Vercel project's settings. For the API project use root directory `server`, include source files outside the root directory so `packages/shared` resolves, and build with `npm run build`. For the client project use root directory `client`, build with `npm run build`, and set `VITE_API_URL=https://<api-domain>/api/v1`; then set the API project's `CLIENT_URL` to the final client origin. Verify `/health/live` and `/health/ready` after deploy.

### Shared database commands

Run production-mode commands only with `NODE_ENV=production` so the gitignored `.env.production` is loaded; remove the shell setting afterwards. Shared Neon accepts `prisma migrate deploy` only — never run `migrate dev`, `migrate reset`, or `db push` against it. Develop and test schema migrations locally, then deploy them:

```powershell
cd server
$env:NODE_ENV = 'production'
npx prisma migrate deploy --config prisma.config.mjs
Remove-Item Env:NODE_ENV

cd ..
$env:NODE_ENV = 'production'
npm run content:seed
Remove-Item Env:NODE_ENV
```

`npm run content:seed` validates and idempotently imports starter content and reviewed courses without creating accounts; provision production Admin accounts separately using the one-off CLI script (`ADMIN_EMAIL` and `ADMIN_PASSWORD` are passed only in the shell and never stored in `.env` files):

```powershell
$env:NODE_ENV = 'production'
$env:ADMIN_EMAIL = 'you@example.com'
$env:ADMIN_PASSWORD = Read-Host 'Admin password' -MaskInput
node server/src/scripts/create-admin.js
Remove-Item Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD, Env:NODE_ENV
```

Do not point `TEST_DATABASE_URL` or integration tests at Neon. Each teammate gets their own copy of `.env.production`; the template is tracked, real env files stay gitignored. Use Neon branches when you need isolated schema or data work.

### Changing the database schema

Never apply a local-only schema edit directly to Neon. Create and test migrations against local Docker PostgreSQL, commit them, then apply the committed migration to Neon:

1. **Create and test locally** (never against Neon): start Docker with `npm run db:up`, edit `server/prisma/schema.prisma`, then from the repository root run:

   ```powershell
   npm run db:migration:create -- --name descriptive_name
   npm run db:generate
   ```

   `db:migration:create` creates and applies a migration only to local `typeflow_dev`; it refuses production mode, remote hosts and other databases. Review the generated `server/prisma/migrations/<timestamp>_<name>/migration.sql` for dropped data, backfills, defaults and indexes, test locally (including `npm run test:integration` against local `typeflow_test`), and commit `schema.prisma` with the whole new migration folder and any dependent code changes.
2. **Apply to Neon before deploying dependent API code:** from `server/` with your gitignored `server/.env.production` containing the Neon direct and pooled URLs:

   ```powershell
   cd server
   $env:NODE_ENV = 'production'
   npx prisma migrate status --config prisma.config.mjs
   npx prisma migrate deploy --config prisma.config.mjs
   Remove-Item Env:NODE_ENV
   ```

   `migrate deploy` applies committed migrations that Neon has not recorded yet and uses `DIRECT_DATABASE_URL` first. Make sure no shell `DATABASE_URL` or `DIRECT_DATABASE_URL` overrides the file. If status or deploy reports an unexpected migration or error, stop and investigate before deploying. Never run `npm run db:migration:create` (`migrate dev`), `migrate reset`, `db push`, `npm run db:seed`, or integration tests against Neon, and never edit a migration already applied to shared Neon — create a new corrective migration instead.
3. **Deploy and verify:** redeploy the API on Vercel; its build runs `prisma generate` and the app uses the pooled `DATABASE_URL` from Vercel settings. Vercel does **not** run migrations automatically. Confirm `prisma migrate status` is up to date and `/health/ready` succeeds after deploy. Re-run `npm run content:seed` only if starter content or reviewed courses changed.

For isolated schema work, use a Neon branch and point your personal `.env.production` at that branch's pooled/direct strings; do not apply experimental migrations to the shared production branch. See the full [schema change workflow](docs/development.md#schema-change-workflow-local-to-neon) for review and team coordination rules.

Vercel Hobby runs the daily `CRON_SECRET`-protected cron job in `server/vercel.json`. Leave `ARTIFACT_DIR` unset on Vercel; local disk artifacts are ephemeral.

## Where to work

```text
client/             React/JSX screens, components, hooks and request functions
server/             Express services, scoring, adaptation, integrations and Prisma
packages/shared/    Shared Zod runtime schemas and pure metric functions
docs/               Developer/reference guides
```

The full target structure and module boundaries are in [architecture](docs/architecture.md). Assign work by feature and agree contracts before parallel implementation; read [contributing](docs/contributing.md) before your first change.

Frontend styling uses Tailwind CSS through the Vite plugin. Put component styles and responsive/state variants in JSX utility classes. `client/src/index.css` is the single CSS entry point for Tailwind, shared light/dark theme tokens, document defaults and the typing caret animation. See [styling conventions](docs/development.md#frontend-styling).

## Read only what you need

| Need | Document |
| --- | --- |
| First clone and everyday commands | This README |
| Software Design Document (plan, design patterns, diagrams, data design, UI, unit tests) | [SDD](docs/sdd.md) · [SDD PDF](docs/TypeFlow-SDD-v2.pdf) |
| UML Activity, Sequence, Class and ERD diagrams | [System diagrams](docs/diagrams.md) |
| PostgreSQL, environment, migrations or troubleshooting | [Development](docs/development.md) |
| Team workflow, AI task prompts and Figma handoff | [Contributing](docs/contributing.md) |
| Five-developer frontend sprint, backend roadmap and schema-change tasks | [Project plan](docs/project-plan.md) |
| Requirements and learning rules | [SRS](docs/srs.md) |
| Modules and data flow | [Architecture](docs/architecture.md) |
| Routes, JSON and phase agreements | [API contract](docs/api-contract.md) |
| Account permissions, security and privacy | [Security](docs/security.md) |
| Test cases, acceptance and evaluation | [Testing](docs/testing.md) |
| Add words, themes or key groups | [Content guide](docs/content-guide.md) |
| Accepted choices and unresolved questions | [Decisions](docs/decisions.md) |
| Current task/phase handoff | [Current state](docs/context/current-state.md) |
| Figma implementation reference, ten screen links and semantic palette | [DESIGN.md](DESIGN.md) |

AI agents start with [AGENTS.md](AGENTS.md). Teammates do not need to read every document before contributing. Setup belongs here; numerical learning rules belong in the SRS; design proposals and draft API fields retain their own review status.

## Current design handoff

Use [DESIGN.md](DESIGN.md) for the Figma screen flows, shared components, light/dark palette and responsive behavior. Guest practice and the first-visit placement journey are approved product targets. Consult the [implemented API contract](docs/api-contract.md#teammate-backend-migration) for current service coverage.
