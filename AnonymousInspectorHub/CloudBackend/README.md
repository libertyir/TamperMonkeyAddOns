# AIH Client-to-Server Sync

AIH keeps its primary data in Tampermonkey GM storage. This directory contains optional examples for a server you own. The client never reads records back from this API.

## Contract

Base URL example: `https://your-domain.example/api/v1`

- `GET /health` → `{ "success": true }`
- `POST /ingest` with `{ "clientId": "...", "records": [...] }`
- Successful response: `{ "success": true, "acknowledged": ["event-id", ...] }`

Each event contains `eventId`, `clientId`, `store`, `recordId`, `operation`, `createdAt`, and for upserts `data`. Store names currently synced are websites, results, and executions. Metadata is deliberately excluded because it may contain temporary resource cache. Settings, module enablement, credentials, temporary data and the pending queue remain local.

The server must:
1. Treat `eventId` as a unique idempotency key.
2. Persist events durably before acknowledging them.
3. Return acknowledgements per item; do not acknowledge failed items.
4. Keep each event associated with its `clientId`. Multiple clients may share one endpoint without overwriting each other's records.
5. Preserve delete events as tombstones/events. Do not silently erase their history.

Authentication is optional and user-owned. If enabled, AIH sends an optional Bearer token. Use HTTPS in production and configure CORS if required by your hosting environment. GM XHR is used by the userscript client.

## Examples

- `Cloudflare/worker.js` + `Cloudflare/schema.sql`: Cloudflare Worker with D1.
- `Cloudflare/README.md`: step-by-step Cloudflare setup for both D1 and MongoDB Atlas, including Worker deployment and AIH connection.
- `PHP/index.php`: PHP 8+ with PDO; adapt the insert statement to your database's SQL dialect.
- `ASP.NET/Program.cs`: minimal API skeleton; connect its repository TODO to SQL Server, MySQL, PostgreSQL, MongoDB, or another database.

These are server-side examples only. AIH has no database driver, language, or vendor dependency.
