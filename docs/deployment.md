# TypeFlow Deployment Guide (Neon + Vercel)

This guide documents the end-to-end production deployment workflow for TypeFlow using **Neon** (managed PostgreSQL) and **Vercel** (separate **API** and **Client** projects).

> [!IMPORTANT]
> Never commit real `.env` files, `.env.production` files, Neon connection strings, API keys, or admin credentials. Only `.env.example` and `.env.production.example` belong in Git.

---

## 1. Architecture Overview

| Component | Host | Root Directory | Build Command | Runtime Entry |
| --- | --- | --- | --- | --- |
| **Database** | Neon PostgreSQL | — | — | Pooled (`-pooler`) for runtime; Direct for CLI migrations/seeds |
| **Backend API** | Vercel (Node `24.x`) | `server` | `npm run build` | `server/src/app.js` lazy handler → `server/index.js` (`trust proxy = 1`) |
| **Frontend Client** | Vercel (Vite) | `client` | `npm run build` | Static `dist/` + `client/vercel.json` SPA rewrite |

---

## 2. Database Setup (Neon PostgreSQL)

### 2.1 Copy the Production Environment Template (Local CLI Only)
Vercel does **not** read `server/.env.production`; this file is only for running migrations, seeding, and one-off provisioning commands from your machine.

```powershell
Copy-Item server/.env.production.example server/.env.production
```

Fill in `server/.env.production`:
- `NODE_ENV=production`
- `DATABASE_URL`: Neon **pooled** connection string (hostname contains `-pooler`)
- `DIRECT_DATABASE_URL`: Neon **direct** connection string (no `-pooler`, used by Prisma CLI & admin/content scripts)
- `JWT_SECRET`: random 64-char hex (`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`)

### 2.2 Apply Committed Migrations
Never run `migrate dev`, `migrate reset`, `db push`, or `npm run db:seed` against Neon.

```powershell
cd server
$env:NODE_ENV = 'production'
npx prisma migrate status --config prisma.config.mjs
npx prisma migrate deploy --config prisma.config.mjs
Remove-Item Env:NODE_ENV
```

### 2.3 Seed Starter Content & Reviewed Courses
From the repository root, run the production-safe content seed (creates starter key groups, immutable policy settings, and reviewed courses without creating user accounts):

```powershell
$env:NODE_ENV = 'production'
npm run content:seed
Remove-Item Env:NODE_ENV
```

---

## 3. Deploy the Backend API on Vercel

1. **Vercel Dashboard → Add New… → Project** → select the repository.
2. **Project Settings:**
   - **Root Directory:** `server`
   - **Include source files outside the Root Directory:** **Enabled** (required so `@typeflow/shared` in `packages/shared` resolves)
   - **Build Command:** `npm run build` (runs `prisma generate --config prisma.config.mjs`)
   - **Node.js Version:** `24.x` (Settings → Build and Deployment)
3. **Environment Variables (Production):**

   | Variable | Required | Value / Notes |
   | --- | --- | --- |
   | `NODE_ENV` | Yes | `production` |
   | `DATABASE_URL` | Yes | Neon **pooled** connection string |
   | `JWT_SECRET` | Yes | 32+ chars random hex secret |
   | `CLIENT_URL` | Yes | Exact client origin (e.g. `https://your-client.vercel.app`, **no trailing `/`**) |
   | `COOKIE_SAME_SITE` | Yes | `none` (required for cross-origin client → API cookies) |
   | `COOKIE_SECURE` | Yes | `true` |
   | `MAIL_FROM` | Optional | Verified sender (e.g. `TypeFlow <verified@domain.com>`); blank values fall back to default |
   | `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASSWORD` | Optional | SMTP provider credentials (e.g. `smtp.gmail.com`, port `465`, `SMTP_SECURE=true`) |
   | `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_MODEL` / `LLM_BASE_URL` | Optional | `none` (default fallback), `openai` (OpenAI/Groq/OpenRouter), or `gemini` |
   | `LLM_TIMEOUT_MS` / `LLM_TOTAL_BUDGET_MS` | Optional | Defaults `4000` / `7000` (recommended `8000` / `12000` for live LLM) |
   | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_CALLBACK_URL` | Optional | `https://<api-domain>/api/v1/auth/google/callback` |
   | `CRON_SECRET` | Optional | 16+ chars random secret for `/api/v1/internal/cron` |
   | `ARTIFACT_DIR` | Leave unset | Serverless disks are ephemeral |

4. **Verify API Health:**
   - `https://<api-domain>/health/live` → `{"status":"ok"}`
   - `https://<api-domain>/health/ready` → `{"status":"ready"}`
   - `https://<api-domain>/api/v1/courses` → `200 OK` (`{"courses":[...]}`)
   - *(Note: `GET /` intentionally returns `404 {"error":{"code":"NOT_FOUND"}}`.)*

---

## 4. Deploy the Frontend Client on Vercel

1. **Vercel Dashboard → Add New… → Project** → select the repository.
2. **Project Settings:**
   - **Framework Preset:** `Vite`
   - **Root Directory:** `client`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **Node.js Version:** `24.x`
   - [`client/vercel.json`](../client/vercel.json) handles React Router SPA rewrites (`/(.*) -> /index.html`) so refreshing sub-routes never returns `404`.
3. **Environment Variables (Production):**

   | Variable | Required | Value |
   | --- | --- | --- |
   | `VITE_API_URL` | Yes | `https://<api-domain>/api/v1` |

4. **Sync CORS on the API Project:**
   - Copy the deployed client origin (no trailing `/`), set `CLIENT_URL` on the Vercel **API** project to that exact origin, and **Redeploy** the API project.

---

## 5. Provision Accounts (Admin & Optional Test Student)

### 5.1 Production Admin Account
Run once from the repository root (`ADMIN_PASSWORD` must be 12–72 bytes with at least one letter and one number):

```powershell
$env:NODE_ENV = 'production'
$env:ADMIN_EMAIL = 'admin@yourdomain.com'
$env:ADMIN_PASSWORD = Read-Host 'Admin password' -MaskInput
node server/src/scripts/create-admin.js
Remove-Item Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD, Env:NODE_ENV
```

### 5.2 Verified Student Account (Without SMTP)
If email verification SMTP is not configured yet and you want a verified Student account for smoke testing:

```powershell
$env:NODE_ENV = 'production'
$env:STUDENT_EMAIL = 'demo@typeflow.app'
$env:STUDENT_PASSWORD = Read-Host 'Student password' -MaskInput
$env:SEED_SAMPLE_DATA = 'true'
node server/src/scripts/create-student.js
Remove-Item Env:STUDENT_EMAIL, Env:STUDENT_PASSWORD, Env:SEED_SAMPLE_DATA, Env:NODE_ENV
```

---

## 6. Scheduled Maintenance Cron

[`server/vercel.json`](../server/vercel.json) schedules `GET /api/v1/internal/cron` daily at `00:00 UTC` (`0 0 * * *`). When `CRON_SECRET` is configured on Vercel, Vercel sends `Authorization: Bearer <CRON_SECRET>` and runs due `purge-keystroke-logs`, `privacy-artifact-cleanup`, and `pregenerate-texts` jobs via `JobRun` leases.

---

## 7. Smoke Test Checklist

1. **Public & SPA Refresh:** Open Landing, About, Games, and Courses; refresh `/courses` and `/practice`.
2. **Guest Mode:** Complete a guest Practice run and a Game without signing in.
3. **Auth & Cross-Origin Cookies:** Sign in on the client, confirm `POST /api/v1/auth/login` returns `200`, and refresh the page to confirm `/api/v1/auth/me` stays authenticated.
4. **Courses & Progress:** Enroll in a course, complete a deterministic lesson, and verify Unified Progress (`/progress`).
5. **Admin:** Sign in with your provisioned Admin account and verify `/admin` tabs load live Neon data.

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Invalid export found in module "/var/task/server/src/app.js"` | Vercel Express detector requires a default export in `src/app.js` | Ensure commit `26e9ed5`+ is deployed (`server/src/app.js` exports default lazy handler) |
| `Error: Invalid environment: CLIENT_URL` | Missing `https://`, trailing space/newline, or placeholder value in Vercel `CLIENT_URL` | Set `CLIENT_URL` to exact `https://<client-domain>` (no trailing `/`), save, redeploy |
| `Error: Invalid environment: MAIL_FROM` | Blank `MAIL_FROM=""` on builds before `abf2209` | Set a valid `MAIL_FROM` or deploy `abf2209`+ (`emptyToUndefined` fallback) |
| `500` on `OPTIONS` preflight / CORS error | API deployment crashed on startup before reaching Express CORS | Check Vercel API Logs for `Invalid environment` or `DATABASE_URL` errors |
| `401` after page reload across Vercel domains | `COOKIE_SAME_SITE` or `COOKIE_SECURE` misconfigured | Set `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true` on the API project |
