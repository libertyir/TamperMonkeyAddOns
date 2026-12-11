# Anonymous Inspector Hub Local Agent

The Local Agent exposes the AIH WebAPI for operational data. AIH base settings, module settings, connection settings and AssetManager cache remain in Tampermonkey GM storage regardless of the selected operational-data adapter.

## Features

- Local-first HTTP API and persistent WebSocket API with token authentication.
- WebSocket multiplexing, heartbeat, bounded batch operations and reconnect handling.
- SQLite by default; optional MySQL and Microsoft SQL Server drivers.
- Shared SQLAlchemy storage implementation and schema.
- Collections: `websites`, `results`, `metadata`, `executions`, `sites`, `resources`, `scans`, `findings`, `moduleData`, `sensitiveData`, `sensitiveDataSources`. SensitiveData records contain only `Id`, `Key`, and `Value`; source records contain `Id`, `SensitiveDataId`, `Site`, `Url`, `SourceType`, `DetectorId`, and `FoundAt`. Full page/resource content is never stored by the Sensitive Data Inspector.
- No synchronization, replication, or automatic data migration.

## Requirements

- Python 3.10+
- SQLite: included with Python; no database server required.
- MySQL: install a MySQL server and the optional PyMySQL driver.
- SQL Server: install SQL Server and the Microsoft ODBC Driver, then the optional pyodbc driver.

## Quick start (SQLite)

From this directory:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
python run.py
```

On Linux/macOS:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
python run.py
```

The Agent binds to `127.0.0.1:8787` by default. On first run it generates a random Bearer token, stores it in `.agent-token`, and prints it once. Keep this file private. Enter the token and endpoint `http://127.0.0.1:8787/api/v1` in AIH Data Provider settings. Select WebAPI for HTTP or WebSocket for a persistent connection; the WebSocket adapter derives `ws://` or `wss://` and connects to `/ws`.

The Agent loads the `.env` file automatically from its working directory using `python-dotenv`. Copy `.env.example` to `.env` and edit the required settings before starting.

## Database selection

Set `AIH_DATABASE_URL` before starting the Agent.

SQLite:

```text
sqlite:///./aih-agent.db
```

MySQL:

```text
mysql+pymysql://aih_user:URL_ENCODED_PASSWORD@127.0.0.1:3306/aih
```

Install its driver with `python -m pip install -r requirements-mysql.txt`.

SQL Server:

```text
mssql+pyodbc://aih_user:URL_ENCODED_PASSWORD@localhost/aih?driver=ODBC+Driver+18+for+SQL+Server&TrustServerCertificate=yes
```

Install the Python driver with `python -m pip install -r requirements-sqlserver.txt` and install Microsoft ODBC Driver 18 (recommended) or 17 for SQL Server separately. If the URL omits the `driver` query parameter, the Agent automatically selects an installed SQL Server ODBC driver. If no suitable driver is registered, startup stops with an actionable error; it never silently switches to SQLite. For production, configure certificate validation instead of trusting the server certificate.

The Agent creates one versioned SQL table per collection: `aih_websites`, `aih_results`, `aih_executions`, `aih_sites`, `aih_resources`, `aih_scans`, `aih_findings`, `aih_moduleData`, and `aih_metadata`. Commonly queried identity, domain, module, status, timestamp and relationship fields are promoted to typed SQL columns with indexes. Remaining module-specific fields are retained in a JSON attributes column. Record keys are stored in full text form and indexed through a SHA-256 key, so long resource URLs are not constrained by SQL Server's index-key size. The old experimental `aih_records` table is dropped once during initialization; no legacy data migration is performed. Database credentials belong in environment variables, not in source control.

## Configuration

| Variable | Default | Description |
|---|---|---|
| `AIH_AGENT_HOST` | `127.0.0.1` | Bind address; keep loopback for local use |
| `AIH_AGENT_PORT` | `8787` | HTTP port |
| `AIH_AGENT_TOKEN` | generated | Optional fixed Bearer token |
| `AIH_AGENT_TOKEN_FILE` | `.agent-token` | Generated token file |
| `AIH_AGENT_ALLOWED_ORIGINS` | empty | Comma-separated exact Origin allowlist |
| `AIH_DATABASE_URL` | SQLite | SQLAlchemy connection URL |

Requests without an Origin header are accepted after Bearer authentication. Requests with an Origin header are rejected unless it exactly matches the configured allowlist. Add the exact browser extension origin only if the browser sends one. Do not use wildcard origins with credentials.

## API

All endpoints require `Authorization: Bearer <token>`.

Base URL: `http://127.0.0.1:8787/api/v1`

- WebSocket: `/api/v1/ws` (send an initial JSON `{\"type\":\"auth\",\"token\":\"...\"}` frame, then use request frames with an ID, operation and payload).
- Supported WebSocket operations: `health`, `database.info`, `store.get`, `store.put`, `store.delete`, `store.getAll`, `store.clear`, and batches of up to 100 operations.
- `GET /health`
- `GET /database/info`
- `GET /stores/{store}` → `{ "items": [{ "key": "...", "value": {} }] }`
- `GET /stores/{store}/{key}` → `{ "key": "...", "value": ... }`
- `PUT /stores/{store}/{key}` with JSON body `{ "value": ... }`
- `DELETE /stores/{store}/{key}`
- `DELETE /stores/{store}`

The collection endpoint returns all records because the current AIH adapter contract expects an unpaginated `items` array. Use this Agent with appropriately sized collections until pagination is added to both sides of the WebAPI contract.

## Security notes

- The default bind address is loopback only.
- Bearer comparisons use constant-time comparison.
- Tokens are never written to request logs.
- Origins are checked against an exact allowlist.
- Do not expose this development HTTP listener to a LAN or the public Internet. Remote deployment requires HTTPS, firewall restrictions, a reverse proxy, and a deliberate authentication/Origin policy.
- Protect `.agent-token`, `.env`, database files and database credentials.
- Back up the database file before upgrades or manual edits.

## Current scope

This release implements the Agent API and database adapters. It does not implement synchronization, replication, GM-to-database migration, automatic schema conversion, or a graphical setup wizard.
