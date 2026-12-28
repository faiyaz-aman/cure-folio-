# Carefolio Local Development & Startup Guide

> **Synthetic demo data only.** Never place real patient data in fixtures, logs, analytics, or service-worker caches.

## Prerequisites

- **Node.js 20+** and `npm`
- **Python 3.11+** (Docker provides Python 3.11 + PaddleOCR PP-OCRv5 on Linux; on Windows without Docker, use Python 3.11/3.12 for live PaddleOCR or Python 3.14 for unit tests & eval harness)
- **Docker Desktop** & **Supabase CLI** (needed only when running local Postgres/Storage/Auth + the containerized OCR worker)

---

## 1. Environment Setup

Copy `.env.example` to `apps/web/.env.local` and `.env` (for Docker Compose / worker):

```powershell
Copy-Item .env.example .env
Copy-Item .env.example apps\web\.env.local
```

Keep `INTERACTION_WARNINGS_ENABLED=false` and `INTERACTION_DEMO_MODE=false` unless testing demo-mode interaction rules.

---

## 2. Option A — Full Local Stack (Supabase CLI + Docker Worker + `next dev`)

1. **Start local Supabase (Postgres, Auth, private Storage) & apply migrations + seed:**
   ```powershell
   supabase start
   supabase db reset
   ```
   Run direct database RLS & constraint tests:
   ```powershell
   supabase test db
   ```

2. **Start the CPU-only Python worker (Docker):**
   ```powershell
   docker compose up --build -d
   ```
   Verify worker health (`http://localhost:8081/health`):
   ```powershell
   Invoke-RestMethod http://localhost:8081/health
   ```

3. **Start the Next.js app:**
   ```powershell
   Set-Location apps\web
   npm.cmd install
   npm.cmd run dev
   ```
   Open `http://localhost:3000`.

---

## 3. Option B — Running the Python Worker Locally Beside `next dev` (No Docker)

If targeting a cloud Supabase project (or running unit tests without Docker):

```powershell
Set-Location services\worker
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
.\.venv\Scripts\python.exe -m app.main
```

In a second terminal:

```powershell
Set-Location apps\web
npm.cmd run dev
```

---

## 4. Running All Automated Checks

### Frontend (`apps/web`)
```powershell
Set-Location apps\web
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```

### Python Worker (`services/worker`)
```powershell
Set-Location services\worker
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe -m eval.evaluate
```
