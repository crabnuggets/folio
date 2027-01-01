# Go backend

The monthly sheet API serves React and Kotlin clients. See [MCP setup](../../docs/mcp.md) for authenticated proposal tools.
The [shared contract](../../api/README.md) and [OpenAPI](../../api/openapi.yaml)
cover the implemented monthly workflow. [ADR 0005](../../docs/adr/0005-backend-owner-aggregate.md)
explains the PostgreSQL owner aggregate and its scaling tradeoff.

The [monthly sheet contract](../../api/monthly-sheet-contract.md) defines the
current section/item workflow, effective monthly recurrence, history lookup and
safe Undo. It persists in the transactional owner aggregate. Retired fields stay
opaque in existing documents; no data conversion or deletion is performed.

## Local setup

Requirements: Go **1.26.10**, Docker with Compose, Node **22.22.2** for the web
client, and Python **3.12+** for contract validation. PostgreSQL is pinned to
**17.6**. No hosted account or API key is needed.
From the repository root:

```sh
docker compose -f infra/compose.yaml up -d --wait
cd services/api
export APP_ENV=development AUTH_MODE=dev
export OWNER_ID=11111111-1111-4111-8111-111111111111
export DEV_AUTH_TOKEN="$(openssl rand -hex 32)"
export DATABASE_URL='postgres://folio:folio-local-only@localhost:5432/folio?sslmode=disable'
go run ./cmd/folio
```

Keep the dev token private and use that shell value from another terminal or your
API client. `.env.example` documents configuration; `.env` is not loaded
automatically. PostgreSQL is required; the running server never selects an
in-memory fallback. Migrations apply under a startup transaction lock. The local
Compose volume is durable; `docker compose down -v` deletes local data.

### Local web development

The React client opens the monthly sheet. Keep the Go API running
in one terminal and run Vite from another terminal at the repository root:

```sh
cd apps/web
npm ci
npm run dev
```

Vite proxies `/api` requests to `http://localhost:8080`; override the target with
`FOLIO_API_PROXY_TARGET`. Use `npm.cmd` and `npx.cmd` in PowerShell. Sign in with
the configured owner bearer token; the client keeps it only in tab memory. Leave `WEB_DIST_DIR`
unset in this workflow: Go then serves only API and health routes, and Vite serves
the development client. The explicit `AUTH_MODE=dev` token from the API setup is
accepted for local API calls; production refuses this mode.

### Assistant proposals

Claude proposes monthly amounts over MCP; see [MCP setup](../../docs/mcp.md).
Proposals wait under Pending proposals until the owner accepts, edits or rejects
them. The in-app ChatGPT composer and its `CHATGPT_*` settings have been removed.

### Import with the owner's Claude API key

Set `CLAUDE_KEY_SECRET` to 32 random bytes in base64 (`openssl rand -base64 32`) to
turn on the in-app import ([ADR 0012](../../docs/adr/0012-import-with-the-owners-claude-key.md)).
The owner then saves their own Claude API key in the web app. Folio seals the key
with this secret and never returns it. `POST /api/v1/monthly-sheets/{month}/import`
sends the owner's files, the monthly sheet and an optional note to Claude in one
request, and stages each answer as a pending proposal. Without the secret the
import routes report `IMPORT_UNAVAILABLE` and the web app hides the import.
`POST /api/v1/monthly-sheets/{month}/proposals/reply` sends the owner's message about
the pending proposals, with the conversation and files the browser still has, and
applies Claude's changes to those proposals, all or none
([ADR 0016](../../docs/adr/0016-reply-to-claude-about-proposals.md)). Folio stores
neither the files nor the conversation.
Changing the secret makes a saved key unreadable; the owner pastes the key again.
Tests use a stand-in Claude API and never call the real one.

### Built frontend and static hosting

Set `WEB_DIST_DIR` to a built Vite `dist` directory to enable Go's optional SPA
hosting. The directory must contain `index.html`. `GET` and `HEAD` requests for
existing files are served from that directory; extensionless browser navigations
accepting `text/html` fall back to the app entry point. Missing assets, API paths,
and health paths return JSON errors or their normal JSON health responses. The
default when `WEB_DIST_DIR` is unset remains API-only.

The combined production image builds the frontend with Node **22.22.2** and the
Go API, then serves the bundle from `/app/web/dist` as the non-root Go process.
From the repository root:

```sh
docker build -f services/api/Dockerfile -t folio:local .
docker run --rm --name folio -p 8080:8080 \
  -e APP_ENV=production \
  -e AUTH_MODE=jwt \
  -e OWNER_ID=11111111-1111-4111-8111-111111111111 \
  -e DATABASE_URL='postgres://folio:<database-password>@db.<project-ref>.supabase.co:5432/postgres?sslmode=verify-full' \
  -e JWT_ISSUER='https://<project-ref>.supabase.co/auth/v1' \
  -e JWT_AUDIENCE=authenticated \
  -e WEB_DIST_DIR=/app/web/dist \
  folio:local
```

Replace the database password and project reference before starting the
production image. The browser signs in with Google through Supabase, and the API
verifies the JWT bearer token it gets; [`.env.example`](.env.example) lists the
Supabase settings. `AUTH_MODE=dev` is for local development only.

```sh
curl -H "Authorization: Bearer $DEV_AUTH_TOKEN" http://localhost:8080/api/v1/settings
curl -X POST http://localhost:8080/api/v1/monthly-sheets/2026-11/open \
  -H 'Authorization: Bearer <local development token>' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: <new UUID>' \
  -d '{}'
```

Use UUID retry keys once per user action; preserve the key and exact body on
network retries. Fetch the resource's ETag before versioned writes and send it in
`If-Match`. Entries carry explicit source/destination account references. Both
clients display Go summaries; neither recomputes financial totals.

## Verification

Create a dedicated test database once from the repository root:

```sh
docker compose -f infra/compose.yaml exec postgres createdb -U folio folio_test
```

Then, from `services/api`:

```sh
export TEST_DATABASE_URL='postgres://folio:folio-local-only@localhost:5432/folio_test?sslmode=disable'
go test -race -count=1 ./...
go vet ./...
go build -o /tmp/folio ./cmd/folio
```

Without `TEST_DATABASE_URL`, real database tests explicitly skip. CI supplies
PostgreSQL and runs them. Database tests commit synthetic owner UUIDs and retry
records without deleting them; always use a dedicated test database such as
`folio_test`, separate from the application's `folio` database. They test parallel
idempotency, rollback, durability, owner isolation and RLS. HTTP contract tests
validate real responses against OpenAPI and exercise monthly behavior.

From the repository root, in a Python virtual environment:

```sh
python -m pip install -r api/requirements-contract.txt
python scripts/validate_contract.py
```

## Runtime boundaries

`APP_ENV=production` refuses development auth and requires PostgreSQL
`sslmode=verify-full`. Configure `AUTH_MODE=jwt`, `OWNER_ID`, `JWT_ISSUER` as the
Supabase Auth issuer, and `JWT_AUDIENCE=authenticated`. The server verifies
RS256/ES256 signatures with issuer-pinned HTTPS JWKS, audience, issuer, expiration,
the configured owner, and that the session signed in with Google
([ADR 0018](../../docs/adr/0018-google-is-the-only-way-in.md)). Supabase projects
using legacy HS256 keys must move to asymmetric signing keys before using this
verifier. Turn off sign-ups and every provider except Google.

The startup DB role needs DDL privileges for migrations. The private `folio`
schema revokes PUBLIC and Supabase Data API role access and enables forced RLS;
the backend still checks owner identity itself. A privileged database role is not
made safe by RLS alone. The container runs as a non-root user. `/healthz` checks
process health and `/readyz` checks DB connectivity. SIGTERM drains requests.

This slice implements bearer authentication, manual structured draft review,
rule-based insights and JSON export. The React client covers the P2 manual monthly
review and displays server-derived financial summaries. Android, restore/CSV, bank parsers,
Gmail, and natural-language capture remain subsequent planned work. Their
integration routes return a structured 501 until implemented. No hosting or paid
provider has been provisioned.
