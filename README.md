# WellConnect

WellConnect is a web application for **analyzing Texas oil & gas production**. It ingests data from **public sources** (starting with the Texas RRC PDQ production dump), transforms it into a **PostgreSQL** analytics database, and provides a **rich UI** for exploring trends by **county, district, lease, field, operator, and time**. Data refresh runs **weekly** (and safely reprocesses/patches when new monthly PDQ releases appear).

---

## What you can do with WellConnect

Using the PDQ production foundation (county/district/field/lease/operator cycles), you can answer questions like:

### Production performance & trends
- Which **counties / districts / fields** are growing or declining (MoM, YoY)?
- What are the **top producing leases** this month, and how have they shifted over time?
- Where is production **concentrating or dispersing** geographically (county / district breakdowns)?
- What’s the **mix** of oil vs gas vs condensate/casinghead gas across regions?

### Operators & assets
- Which **operators** are gaining/losing share by basin proxy (district/field/county)?
- How do operator portfolios compare (top leases/fields, volatility, trend stability)?

### Data governance & completeness
- What’s the available historical range (min/max cycle month) and where are gaps?
- What changed since last refresh (new cycles, revised values, new entities)?

---

## Architecture at a glance

### Services (Docker Compose)
- **nginx**: reverse proxy (single entrypoint on `:3535`)
- **api**: NestJS backend (Fastify adapter) on `:3000`
- **web**: React frontend on `:5173`
- **db**: PostgreSQL on `:5432`

### Optional Observability
- **OpenTelemetry Collector**
- **Uptrace** (UI on `:14318`)
- **ClickHouse** (Uptrace storage)

Service URLs (dev):
- App: `http://localhost:3535`
- API: `http://localhost:3535/api`
- Swagger: `http://localhost:3535/api/docs`
- Uptrace: `http://localhost:14318`

---

## Security model (production-grade baseline)

WellConnect uses defense-in-depth:
- **Google OAuth (OIDC)** for authentication
- **JWT access tokens** (short-lived) + **HttpOnly refresh token cookie** with **rotation**
- **Email allowlist** to restrict access to pre-authorized users
- **RBAC** (Admin / Contributor / Viewer)
- **Audit logging** for security-relevant actions
- **Nginx security headers**

---

## Tech stack

Backend
- NestJS **with Fastify (not Express)**
- Prisma ORM + PostgreSQL
- Zod validation (nestjs-zod), Swagger/OpenAPI

Frontend
- React SPA (served behind Nginx reverse proxy)

Observability
- OpenTelemetry + Uptrace + ClickHouse

---

## Data sources (initial foundation)

### Texas RRC PDQ dump (starting point)
The PDQ dump is delivered as a **delimited text export** (delimiter is `}`) with a set of production and reference tables such as:
- `OG_COUNTY_CYCLE`, `OG_COUNTY_LEASE_CYCLE`, `OG_DISTRICT_CYCLE`, `OG_FIELD_CYCLE`,
  `OG_LEASE_CYCLE`, `OG_OPERATOR_CYCLE`, plus reference tables (counties, districts, etc.)

Delivery/update cadence depends on the PDQ export process (commonly monthly), but WellConnect’s ingestion runs **weekly**, detects new releases, and applies incremental updates.

---

## Getting started (local development)

### Prereqs
- Node.js 18+
- Docker Desktop
- Google OAuth credentials (Google Cloud Console)

### 1) Install dependencies
```bash
npm install
```

### 2) Configure environment
```bash
cd infra/compose
cp .env.example .env
# Fill in Google OAuth + JWT + app settings
```

Key environment variables include:
- `APP_URL=http://localhost:3535`
- `POSTGRES_*` connection settings
- `JWT_SECRET` (min 32 chars), access/refresh TTLs
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`
- `INITIAL_ADMIN_EMAIL` bootstrap
- OTEL exporter endpoint (optional)

### 3) Start the stack
```bash
cd infra/compose
docker compose -f base.compose.yml -f dev.compose.yml up
```

(With observability)
```bash
docker compose -f base.compose.yml -f dev.compose.yml -f otel.compose.yml up
```

### 4) Seed RBAC roles/permissions (required before first login)
```bash
docker compose exec api sh
cd /app/apps/api
npx tsx prisma/seed.ts
exit
```

### 5) First login behavior
The first user whose email matches `INITIAL_ADMIN_EMAIL` becomes **Admin**; subsequent users default to **Viewer**.

---

## Development notes (important)

### Fastify vs Express
This project uses NestJS with the **Fastify adapter**, so response APIs differ (e.g., `res.code().send()` instead of `res.status().json()`).

### Prisma migrations / client generation
```bash
cd apps/api
npm run prisma:migrate:dev -- --name descriptive_name
npm run prisma:generate
```

---

## Testing

```bash
# Backend
cd apps/api
npm test

# Frontend
cd apps/web
npm test
```

---

## Repo structure (high level)

- `apps/api/` — NestJS API (auth, RBAC, allowlist, health, prisma)
- `apps/web/` — React UI
- `infra/nginx/` — reverse proxy config
- `infra/compose/` — docker compose stacks and env templates

---

## Roadmap (suggested next steps)

1. **PDQ ingestion module**
   - Download/unpack → parse delimiter `}` files → stage tables → upsert into normalized schema.
2. **Analytics views**
   - Materialized views for top counties/fields/operators by month, trend deltas, and rolling averages.
3. **Weekly refresh job**
   - Detect new PDQ release(s) and apply incremental updates; track ingestion runs and row counts.
4. **User experience**
   - Saved views, comparison dashboards, anomaly flags, and exportable charts.
5. **Hardening**
   - Add Nginx/API rate limiting, backup policy, and alerting for token reuse detection logs.

---

## References
- `docs/ARCHITECTURE.md`
- `docs/SECURITY-ARCHITECTURE.md`
- `docs/DEVELOPMENT.md`
